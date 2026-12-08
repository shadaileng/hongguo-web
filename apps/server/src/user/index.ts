import type { Router } from 'express';
import { createSecretCipher } from './crypto.js';
import { createUserRoutes } from './routes.js';
import { attachUser } from './session.js';
import { createUserStore, type UserStore } from './store.js';

export interface UserModuleOptions {
  dbFile: string;
  authSecret?: string;
  enabled?: boolean;
  allowRegistration?: boolean;
}

export interface UserModule {
  store: UserStore;
  authRouter: Router;
  meRouter: Router;
  adminRouter: Router;
  attachUser: ReturnType<typeof attachUser>;
  totpAvailable: boolean;
  close(): void;
}

export async function createUserModule(options: UserModuleOptions): Promise<UserModule | null> {
  if (options.enabled === false) return null;
  const store = await createUserStore(options.dbFile);
  const cipher = createSecretCipher(options.authSecret);
  const routes = createUserRoutes({ store, cipher, allowRegistration: options.allowRegistration });
  return {
    store,
    ...routes,
    attachUser: attachUser(store),
    totpAvailable: cipher.enabled,
    close: () => store.close(),
  };
}

export { AuthError } from './types.js';
export type { LibraryKind, LibrarySyncInput, PublicUser } from './types.js';
