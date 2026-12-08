import { createHmac, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { publicUser, type UserStore } from './store.js';
import { AuthError, type SessionRow } from './types.js';

export const SESSION_COOKIE = 'hg_session';
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function parseCookies(header: string | undefined): Record<string, string> {
  const output: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) output[key] = decodeURIComponent(value);
  }
  return output;
}

function isSecure(req: Request): boolean {
  return req.secure || String(req.headers['x-forwarded-proto'] ?? '').toLowerCase() === 'https';
}

export function csrfToken(session: SessionRow): string {
  return createHmac('sha256', session.csrf_secret).update(session.id).digest('hex');
}

export function setSessionCookie(req: Request, res: Response, id: string): void {
  res.cookie(SESSION_COOKIE, id, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure(req),
    maxAge: SESSION_MAX_AGE_MS,
    path: '/',
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure(req),
    path: '/',
  });
}

export function attachUser(store: UserStore): RequestHandler {
  return (req, _res, next) => {
    const id = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (!id) {
      next();
      return;
    }
    const session = store.getSession(id);
    if (!session) {
      clearSessionCookie(req, _res);
      next();
      return;
    }
    const user = store.findUserById(session.user_id);
    if (!user) {
      store.deleteSession(session.id);
      clearSessionCookie(req, _res);
      next();
      return;
    }
    req.authSession = session;
    req.authUser = publicUser(user);
    next();
  };
}

function authenticated(req: Request): { user: NonNullable<Request['authUser']>; session: SessionRow } {
  if (!req.authUser || !req.authSession) throw new AuthError('请先登录', 401, 'unauthorized');
  return { user: req.authUser, session: req.authSession };
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  try {
    authenticated(req);
    next();
  } catch (error) {
    next(error);
  }
};

export const requireAdmin: RequestHandler = (req, _res, next) => {
  try {
    const { user } = authenticated(req);
    if (user.role !== 'admin') throw new AuthError('需要管理员权限', 403, 'forbidden');
    next();
  } catch (error) {
    next(error);
  }
};

export const requireCsrf: RequestHandler = (req, _res, next) => {
  try {
    const { session } = authenticated(req);
    const supplied = String(req.headers['x-csrf-token'] ?? '');
    const expected = csrfToken(session);
    const left = Buffer.from(supplied);
    const right = Buffer.from(expected);
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      throw new AuthError('CSRF 校验失败', 403, 'csrf');
    }
    next();
  } catch (error) {
    next(error);
  }
};

export const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
};

export function errorHandler(error: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (error instanceof AuthError) {
    res.status(error.status).json({ error: { message: error.message, kind: error.code } });
    return;
  }
  next(error);
}
