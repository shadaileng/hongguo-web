import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import type {
  CommunityIdentityPort,
  CommunityLibraryPort,
  CommunityWriteGuardPort,
} from './community/index.js';
import { CommunityError } from './community/index.js';
import { csrfToken, requireAdmin } from './user/session.js';
import type { UserModule } from './user/index.js';

export interface CommunityBridge {
  identity: CommunityIdentityPort;
  library?: CommunityLibraryPort;
  writeGuard: CommunityWriteGuardPort;
  adminGuard: import('express').RequestHandler;
}

function parsePayload(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

export function createCommunityBridge(user: UserModule | null): CommunityBridge {
  const identity: CommunityIdentityPort = {
    fromRequest(req) {
      const auth = req as Request;
      return auth.authUser ? { id: auth.authUser.id } : undefined;
    },
  };

  const writeGuard: CommunityWriteGuardPort = {
    async verify(req) {
      const auth = req as Request;
      if (!user || !auth.authUser || !auth.authSession) {
        throw new CommunityError('请先登录', 401, 'unauthorized');
      }
      const supplied = Buffer.from(String(auth.headers['x-csrf-token'] ?? ''));
      const expected = Buffer.from(csrfToken(auth.authSession));
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        throw new CommunityError('CSRF 校验失败', 403, 'csrf');
      }
    },
  };

  if (!user) return { identity, writeGuard, adminGuard: requireAdmin };

  const library: CommunityLibraryPort = {
    async readChanges(principal, kinds, afterCursor, limit) {
      return user.store
        .listLibraryEventsSince(principal.id, afterCursor)
        .filter((event) => kinds.includes(event.kind as 'favorite' | 'history'))
        .filter((event) => event.serverSeq > afterCursor)
        .slice(0, Math.max(1, limit))
        .map((event) => ({
          kind: event.kind as 'favorite' | 'history',
          seriesId: event.seriesId,
          op: event.op === 'delete' ? 'delete' as const : 'upsert' as const,
          payload: parsePayload(event.payload),
          cursor: event.serverSeq,
          serverTime: event.serverTime || event.clientTime || Date.now(),
        }));
    },
  };

  return { identity, library, writeGuard, adminGuard: requireAdmin };
}
