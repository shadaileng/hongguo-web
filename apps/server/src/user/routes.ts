import { createHash } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  createSecretCipher,
  generateTotpSecret,
  hashPassword,
  otpauthUri,
  verifyPassword,
  verifyTotp,
  type SecretCipher,
} from './crypto.js';
import {
  clearSessionCookie,
  csrfToken,
  errorHandler,
  noStore,
  requireAdmin,
  requireAuth,
  requireCsrf,
  setSessionCookie,
} from './session.js';
import type { UserStore } from './store.js';
import { AuthError, type LibraryEventInput, type LibraryKind, type LibrarySyncInput, type PublicUser } from './types.js';

export interface UserRoutesOptions {
  store: UserStore;
  cipher: SecretCipher;
  allowRegistration?: boolean;
}

function wrap(handler: (req: Request, res: Response) => void | Promise<void>): RequestHandler {
  return (req, res, next) => {
    Promise.resolve()
      .then(() => handler(req, res))
      .catch(next);
  };
}

function usernameOf(value: unknown): string {
  const username = String(value ?? '').trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
    throw new AuthError('用户名需为 3–32 位字母、数字、下划线、点或连字符', 400, 'input');
  }
  return username;
}

function passwordOf(value: unknown): string {
  const password = typeof value === 'string' ? value : '';
  if (password.length < 8 || password.length > 128) {
    throw new AuthError('密码长度需为 8–128 位', 400, 'input');
  }
  return password;
}

function totpCodeOf(value: unknown): string {
  const code = String(value ?? '').trim();
  if (!/^\d{6}$/.test(code)) throw new AuthError('请输入 6 位动态码', 400, 'input');
  return code;
}

function kindOf(value: unknown): LibraryKind {
  const kind = String(value ?? '');
  if (kind !== 'favorite' && kind !== 'history') throw new AuthError('收藏类型无效', 400, 'input');
  return kind;
}

function seriesIdOf(value: unknown): string {
  const seriesId = String(value ?? '').trim();
  // External sources use composite ids such as `dramabox:123` or
  // `reelshort:<token>:<slug>`; a colon is part of the id, not a path separator.
  if (!/^[A-Za-z0-9_:-]{1,128}$/.test(seriesId)) throw new AuthError('剧集 ID 无效', 400, 'input');
  return seriesId;
}

function payloadOf(value: unknown): string {
  if (value === undefined || value === null) return '{}';
  const payload = typeof value === 'string' ? value : JSON.stringify(value);
  if (payload.length > 4096) throw new AuthError('单条记录过大', 400, 'input');
  try {
    JSON.parse(payload);
  } catch {
    throw new AuthError('记录内容不是合法 JSON', 400, 'input');
  }
  return payload;
}

function seqOf(value: unknown): number {
  const seq = Math.trunc(Number(value));
  if (!Number.isSafeInteger(seq) || seq <= 0) throw new AuthError('事件序号无效', 400, 'input');
  return seq;
}

function timeOf(value: unknown, fallback: number): number | null {
  if (value === undefined || value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function loginLimiter(kind: string): {
  guard: RequestHandler;
  fail: RequestHandler;
  clear: RequestHandler;
} {
  const attempts = new Map<string, { failures: number; lockUntil: number }>();
  const keyOf = (req: Request) =>
    `${req.ip ?? 'unknown'}|${kind}|${String(req.body?.username ?? '').trim().toLowerCase()}`;
  return {
    guard(req, _res, next) {
      const entry = attempts.get(keyOf(req));
      if (entry && entry.lockUntil > Date.now()) {
        next(new AuthError('登录失败次数过多，请稍后重试', 429, 'rate-limited'));
        return;
      }
      next();
    },
    fail(req, _res, next) {
      const key = keyOf(req);
      const entry = attempts.get(key) ?? { failures: 0, lockUntil: 0 };
      entry.failures += 1;
      if (entry.failures >= 5) entry.lockUntil = Date.now() + 60_000;
      attempts.set(key, entry);
      next();
    },
    clear(req, _res, next) {
      attempts.delete(keyOf(req));
      next();
    },
  };
}

export function createUserRoutes(options: UserRoutesOptions): {
  authRouter: Router;
  meRouter: Router;
  adminRouter: Router;
} {
  const { store, cipher } = options;
  const passwordLimit = loginLimiter('password');
  const totpLimit = loginLimiter('totp');

  function sessionResponse(req: Request, res: Response, user: PublicUser): void {
    const session = store.createSession(user.id);
    setSessionCookie(req, res, session.id);
    res.json({
      user,
      csrfToken: csrfToken(session),
      totp: { enabled: user.totpEnabled, available: cipher.enabled },
    });
  }

  const authRouter = Router();
  authRouter.use(noStore);

  authRouter.post(
    '/register',
    wrap((req, res) => {
      if (options.allowRegistration === false) throw new AuthError('注册已关闭', 403, 'forbidden');
      const username = usernameOf(req.body?.username);
      const { hash, salt } = hashPassword(passwordOf(req.body?.password));
      const user = store.createUser(username, hash, salt);
      sessionResponse(req, res, user);
    }),
  );

  authRouter.post(
    '/login/password',
    passwordLimit.guard,
    wrap((req, res) => {
      const username = usernameOf(req.body?.username);
      const password = passwordOf(req.body?.password);
      const row = store.findUserByUsername(username);
      if (!row || !verifyPassword(password, row.salt, row.password_hash)) {
        passwordLimit.fail(req, res, () => undefined);
        throw new AuthError('账号或密码错误', 401, 'unauthorized');
      }
      passwordLimit.clear(req, res, () => undefined);
      sessionResponse(req, res, {
        id: row.id,
        username: row.username,
        role: row.role,
        totpEnabled: row.totp_enabled === 1,
      });
    }),
  );

  authRouter.post(
    '/login/totp',
    totpLimit.guard,
    wrap((req, res) => {
      if (!cipher.enabled) throw new AuthError('未配置 AUTH_SECRET，无法使用 TOTP', 503, 'config');
      const username = usernameOf(req.body?.username);
      const code = totpCodeOf(req.body?.code);
      const row = store.findUserByUsername(username);
      if (!row || !row.totp_enabled || !row.totp_secret_enc) {
        totpLimit.fail(req, res, () => undefined);
        throw new AuthError('该账号未开启 TOTP 登录', 401, 'unauthorized');
      }
      const step = verifyTotp(cipher.decrypt(row.totp_secret_enc), code);
      if (step === null) {
        totpLimit.fail(req, res, () => undefined);
        throw new AuthError('动态码错误', 401, 'unauthorized');
      }
      const codeHash = createHash('sha256').update(`${row.id}:${code}`).digest('hex');
      if (!store.consumeTotpCode(row.id, codeHash, step, Date.now() + 90_000)) {
        throw new AuthError('动态码已使用，请等待下一组', 401, 'unauthorized');
      }
      totpLimit.clear(req, res, () => undefined);
      sessionResponse(req, res, {
        id: row.id,
        username: row.username,
        role: row.role,
        totpEnabled: true,
      });
    }),
  );

  authRouter.post(
    '/logout',
    requireAuth,
    wrap((req, res) => {
      if (req.authSession) store.deleteSession(req.authSession.id);
      clearSessionCookie(req, res);
      res.json({ ok: true });
    }),
  );

  authRouter.get(
    '/me',
    requireAuth,
    wrap((req, res) => {
      const user = req.authUser!;
      const session = req.authSession!;
      res.json({
        user,
        csrfToken: csrfToken(session),
        totp: { enabled: user.totpEnabled, available: cipher.enabled },
      });
    }),
  );

  authRouter.post(
    '/totp/setup',
    requireAuth,
    requireCsrf,
    wrap((req, res) => {
      if (!cipher.enabled) throw new AuthError('未配置 AUTH_SECRET，无法使用 TOTP', 503, 'config');
      const secret = generateTotpSecret();
      store.setTotpSecret(req.authUser!.id, cipher.encrypt(secret));
      res.json({ secret, uri: otpauthUri(req.authUser!.username, secret) });
    }),
  );

  authRouter.post(
    '/totp/enable',
    requireAuth,
    requireCsrf,
    wrap((req, res) => {
      if (!cipher.enabled) throw new AuthError('未配置 AUTH_SECRET，无法使用 TOTP', 503, 'config');
      const code = totpCodeOf(req.body?.code);
      const row = store.findUserById(req.authUser!.id);
      if (!row?.totp_secret_enc) throw new AuthError('请先获取 TOTP 密钥', 400, 'input');
      const step = verifyTotp(cipher.decrypt(row.totp_secret_enc), code);
      if (step === null) throw new AuthError('动态码错误', 400, 'input');
      const codeHash = createHash('sha256').update(`${row.id}:${code}`).digest('hex');
      if (!store.consumeTotpCode(row.id, codeHash, step, Date.now() + 90_000)) {
        throw new AuthError('动态码已使用，请等待下一组', 400, 'input');
      }
      store.setTotpEnabled(row.id, true);
      res.json({ ok: true });
    }),
  );

  authRouter.post(
    '/totp/disable',
    requireAuth,
    requireCsrf,
    wrap((req, res) => {
      store.setTotpEnabled(req.authUser!.id, false);
      store.setTotpSecret(req.authUser!.id, null);
      res.json({ ok: true });
    }),
  );

  authRouter.use(errorHandler);

  const meRouter = Router();
  meRouter.use(noStore);

  meRouter.get(
    '/library',
    requireAuth,
    wrap((req, res) => {
      const userId = req.authUser!.id;
      const since = Math.max(0, Number(req.query.since) || 0);
      const deviceId = String(req.query.deviceId ?? 'web').slice(0, 64) || 'web';
      const rawHash = req.query.hash;
      const hasHash = typeof rawHash === 'string' && /^[a-f0-9]{32}$/i.test(rawHash);
      if (rawHash !== undefined && !hasHash) throw new AuthError('hash 无效', 400, 'input');
      const rawLocalHash = req.query.localHash;
      const hasLocalHash = typeof rawLocalHash === 'string' && /^[a-f0-9]{32}$/i.test(rawLocalHash);
      if (rawLocalHash !== undefined && !hasLocalHash) throw new AuthError('本地 hash 无效', 400, 'input');
      const rawServerSeq = req.query.serverSeq;
      let serverSeqCursor = -1;
      if (rawServerSeq !== undefined && String(rawServerSeq) !== '') {
        serverSeqCursor = Math.trunc(Number(rawServerSeq));
        if (!Number.isSafeInteger(serverSeqCursor) || serverSeqCursor < 0) {
          throw new AuthError('事件序号无效', 400, 'input');
        }
      }
      const rawVersion = req.query.version;
      const hasVersion = rawVersion !== undefined && String(rawVersion) !== '';
      const requestedVersion = hasVersion ? Math.trunc(Number(rawVersion)) : -1;
      if (hasVersion && (!Number.isSafeInteger(requestedVersion) || requestedVersion < 0)) {
        throw new AuthError('版本号无效', 400, 'input');
      }
      const state = store.getLibrarySyncState(userId);
      const currentHash = store.getLibraryHash(userId);
      const localMatches = !hasLocalHash || String(rawLocalHash).toLowerCase() === currentHash;
      if (
        hasHash
        && String(rawHash).toLowerCase() === currentHash
        && localMatches
      ) {
        res.json({
          unchanged: true,
          hash: currentHash,
          serverSeq: state.serverSeq,
          version: state.version,
          items: [],
          events: [],
          serverTime: Date.now(),
        });
        return;
      }
      if (!hasHash && hasVersion && requestedVersion === state.version && localMatches) {
        res.json({
          unchanged: true,
          hash: currentHash,
          serverSeq: state.serverSeq,
          version: state.version,
          items: [],
          events: [],
          serverTime: Date.now(),
        });
        return;
      }
      const items = hasHash || hasVersion || !localMatches
        ? store.listLibrary(userId, 0)
        : store.listLibrary(userId, since);
      const events = hasHash && serverSeqCursor >= 0
        ? store.listLibraryEventsSince(userId, serverSeqCursor)
        : !hasHash && !hasVersion && String(req.query.events ?? '') === '1'
          ? store.listLibraryEvents(userId, since)
          : [];
      store.upsertLibrary(userId, [], deviceId);
      res.json({
        unchanged: false,
        hash: currentHash,
        serverSeq: state.serverSeq,
        version: state.version,
        items,
        events,
        serverTime: Date.now(),
      });
    }),
  );

  meRouter.post(
    '/library',
    requireAuth,
    requireCsrf,
    wrap((req, res) => {
      const raw = req.body?.items;
      if (!Array.isArray(raw) || raw.length > 200) throw new AuthError('同步条目过多', 400, 'input');
      const rawEvents = req.body?.events;
      if (rawEvents !== undefined && !Array.isArray(rawEvents)) throw new AuthError('事件列表无效', 400, 'input');
      if (Array.isArray(rawEvents) && rawEvents.length > 200) throw new AuthError('同步事件过多', 400, 'input');
      if (req.body?.baseVersion !== undefined) {
        const baseVersion = Math.trunc(Number(req.body.baseVersion));
        if (!Number.isSafeInteger(baseVersion) || baseVersion < 0) {
          throw new AuthError('基础版本号无效', 400, 'input');
        }
      }
      if (req.body?.baseHash !== undefined && !/^[a-f0-9]{32}$/i.test(String(req.body.baseHash))) {
        throw new AuthError('基础 hash 无效', 400, 'input');
      }
      const deviceId = String(req.body?.deviceId ?? 'web').slice(0, 64) || 'web';
      const items: LibrarySyncInput[] = raw.map((entry: Record<string, unknown>) => ({
        kind: kindOf(entry?.kind),
        seriesId: seriesIdOf(entry?.seriesId),
        payload: payloadOf(entry?.payload),
        deletedAt: timeOf(entry?.deletedAt, Date.now()),
        updatedAt: timeOf(entry?.updatedAt, Date.now()) ?? Date.now(),
      }));
      const events: LibraryEventInput[] = (rawEvents ?? []).map((entry: Record<string, unknown>) => ({
        seq: seqOf(entry?.seq),
        kind: kindOf(entry?.kind),
        seriesId: seriesIdOf(entry?.seriesId),
        payload: payloadOf(entry?.payload),
        deletedAt: timeOf(entry?.deletedAt, Date.now()),
        clientUpdatedAt: timeOf(entry?.clientUpdatedAt, Date.now()),
      }));
      const userId = req.authUser!.id;
      const result = store.upsertLibrary(userId, items, deviceId, events);
      res.json({
        ok: true,
        count: items.length,
        events: events.length,
        deviceSeq: result.deviceSeq,
        serverSeq: result.serverSeq,
        version: result.version,
        hash: store.getLibraryHash(userId),
        serverTime: result.serverTime,
      });
    }),
  );

  meRouter.use(errorHandler);

  const adminRouter = Router();
  adminRouter.use(noStore, requireAdmin);

  adminRouter.get(
    '/users',
    wrap((_req, res) => {
      res.json({ items: store.listUsers() });
    }),
  );

  adminRouter.get(
    '/migrations',
    wrap(async (_req, res) => {
      res.json(await store.migrationStatus());
    }),
  );

  adminRouter.post(
    '/migrations/run',
    requireCsrf,
    wrap(async (_req, res) => {
      res.json(await store.applyPendingMigrations());
    }),
  );

  adminRouter.delete(
    '/users/:id',
    requireCsrf,
    wrap((req, res) => {
      const id = String(req.params.id ?? '');
      if (id === req.authUser!.id) throw new AuthError('不能删除当前登录账号', 400, 'input');
      const target = store.findUserById(id);
      if (!target) throw new AuthError('用户不存在', 404, 'not-found');
      if (target.role === 'admin' && store.countAdmins() <= 1) {
        throw new AuthError('不能删除最后一个管理员', 400, 'input');
      }
      store.adminDeleteUser(id);
      res.json({ ok: true });
    }),
  );

  adminRouter.get(
    '/users/:id/library',
    wrap((req, res) => {
      const id = String(req.params.id ?? '');
      if (!store.findUserById(id)) throw new AuthError('用户不存在', 404, 'not-found');
      res.json({ items: store.listUserLibrary(id) });
    }),
  );

  adminRouter.delete(
    '/users/:id/library/:kind/:seriesId',
    requireCsrf,
    wrap((req, res) => {
      const id = String(req.params.id ?? '');
      if (!store.findUserById(id)) throw new AuthError('用户不存在', 404, 'not-found');
      store.adminDeleteLibraryItem(id, kindOf(req.params.kind), seriesIdOf(req.params.seriesId));
      res.json({ ok: true });
    }),
  );

  adminRouter.use(errorHandler);

  return { authRouter, meRouter, adminRouter };
}
