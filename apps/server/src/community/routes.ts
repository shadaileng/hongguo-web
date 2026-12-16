import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { COMMUNITY_SWARM } from './announce.js';
import type {
  CommunityIdentityPort,
  CommunityPrincipal,
  CommunityService,
  CommunityWriteGuardPort,
} from './ports.js';
import { requireDataset } from './records.js';
import { CommunityError, type CommunityDataset, type CommunityScope } from './types.js';

function asyncHandler(
  handler: (req: Request, res: Response) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    handler(req, res).catch(next);
  };
}

function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (error instanceof CommunityError) {
    res.status(error.status).json({ error: { message: error.message, kind: error.code } });
    return;
  }
  if (error && typeof error === 'object' && 'status' in error && 'code' in error) {
    const shaped = error as { status: unknown; code: unknown; message?: unknown };
    if (typeof shaped.status === 'number' && typeof shaped.code === 'string') {
      res.status(shaped.status).json({
        error: { message: String(shaped.message ?? '请求失败'), kind: shaped.code },
      });
      return;
    }
  }
  res.status(500).json({ error: { message: '社区服务异常', kind: 'internal' } });
}

function stringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function parseScope(value: unknown, fallback: CommunityScope): CommunityScope {
  return value === 'all' || value === 'selected' || value === 'off' ? value : fallback;
}

export function createCommunityRoutes(
  service: CommunityService,
  identity: CommunityIdentityPort,
  writeGuard: CommunityWriteGuardPort,
  adminGuard: RequestHandler,
): { router: Router; meRouter: Router; adminRouter: Router; wellKnownRouter: Router } {
  const router = Router();
  const meRouter = Router();
  const adminRouter = Router();
  const wellKnownRouter = Router();

  function privateRoute(
    handler: (req: Request, res: Response, principal: CommunityPrincipal) => Promise<void> | void,
  ): RequestHandler {
    return asyncHandler(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      await writeGuard.verify(req);
      const principal = identity.fromRequest(req);
      if (!principal?.id) throw new CommunityError('请先登录', 401, 'unauthorized');
      await handler(req, res, principal);
    });
  }

  wellKnownRouter.get('/.well-known/hongguo-node', (_req, res) => {
    const info = service.info();
    res.json({
      links: [
        {
          rel: 'https://nodeinfo.diaspora.software/ns/schema/2.1',
          href: `${info.publicBaseUrl || ''}/api/community/nodeinfo`,
        },
      ],
    });
  });

  router.get('/nodeinfo', (_req, res) => {
    res.json(service.info());
  });

  router.get('/instances', (_req, res) => {
    res.json({ self: service.info(), items: service.listPeers() });
  });

  router.get('/peers', (_req, res) => {
    const self = service.info();
    const peers = service.listPeers().filter((peer) => peer.instanceId !== self.instanceId);
    res.json({ self, peers });
  });

  router.post('/peers', asyncHandler(async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    const candidates: string[] = [];
    const self = body?.self;
    if (self && typeof self === 'object') {
      const url = String((self as Record<string, unknown>).baseUrl ?? '');
      if (url) candidates.push(url);
    }
    const peers = Array.isArray(body?.peers) ? body!.peers : [];
    for (const peer of peers.slice(0, 20)) {
      if (peer && typeof peer === 'object') {
        const url = String((peer as Record<string, unknown>).baseUrl ?? '');
        if (url) candidates.push(url);
      }
    }
    let added = 0;
    for (const url of Array.from(new Set(candidates)).slice(0, 20)) {
      try {
        await service.announcePeer(url);
        added += 1;
      } catch {
        /* ignore unreachable or unsafe peer announcements */
      }
    }
    res.json({ ok: true, added });
  }));

  router.post('/tracker/announce', asyncHandler(async (req, res) => {
    const announce = req.body?.announce ?? req.body;
    res.json(await service.receiveAnnounce(announce));
  }));

  router.get('/tracker/peers', (req, res) => {
    const swarm = String(req.query.swarm ?? '');
    if (swarm && swarm !== COMMUNITY_SWARM) {
      res.json({ swarm, records: [] });
      return;
    }
    res.json({ swarm: COMMUNITY_SWARM, records: service.listAnnouncements() });
  });

  router.post('/ingest', (req, res) => {
    const records = Array.isArray(req.body?.records) ? req.body.records : [];
    if (records.length > 50) {
      res.status(400).json({ error: { message: '单次提交记录过多', kind: 'input' } });
      return;
    }
    res.json(service.ingest(records));
  });

  router.get('/feed', (req, res) => {
    const raw = stringValue(req.query.dataset);
    const dataset: CommunityDataset | undefined = raw ? requireDataset(raw) : undefined;
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 50), 100);
    res.json({ items: service.feed(dataset, limit) });
  });

  meRouter.get('/community-share', privateRoute((_req, res, principal) => {
    res.json(service.getShareSettings(principal));
  }));

  meRouter.post('/community-share/consent', privateRoute(async (req, res, principal) => {
    const dataset = requireDataset(req.body?.dataset);
    const enabled = req.body?.enabled === true;
    const scope = parseScope(req.body?.scope, 'all');
    const alias = stringValue(req.body?.alias);
    await service.updateConsent(principal, dataset, enabled, scope, alias);
    res.json(service.getShareSettings(principal));
  }));

  meRouter.post('/community-share/alias', privateRoute((req, res, principal) => {
    service.setAlias(principal, stringValue(req.body?.alias));
    res.json({ ok: true });
  }));

  meRouter.post('/community-share/selection', privateRoute((req, res, principal) => {
    const dataset = requireDataset(req.body?.dataset);
    const values = Array.isArray(req.body?.seriesIds) ? req.body.seriesIds : [];
    service.setSelection(principal, dataset, values.map((value: unknown) => String(value ?? '')));
    res.json({ ok: true, count: values.length });
  }));

  meRouter.post('/community-share/revoke', privateRoute(async (req, res, principal) => {
    const dataset = requireDataset(req.body?.dataset);
    await service.revoke(principal, dataset);
    res.json(service.getShareSettings(principal));
  }));

  adminRouter.get('/community-config', adminGuard, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(service.config());
  });

  adminRouter.post('/community-config', adminGuard, asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    await writeGuard.verify(req);
    res.json(service.updateConfig(req.body as Record<string, unknown>));
  }));

  router.use(errorHandler);
  meRouter.use(errorHandler);
  adminRouter.use(errorHandler);

  return { router, meRouter, adminRouter, wellKnownRouter };
}
