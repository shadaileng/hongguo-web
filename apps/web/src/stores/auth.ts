import { defineStore } from 'pinia';
import { authApi, type AuthUser } from '../services/auth-api';
import { useLibraryStore } from './library';
import { useLoadingStore } from './loading';
import { pinia } from './pinia';

export type AuthStatus = 'idle' | 'loading' | 'authenticated' | 'guest';
export type LoginMethod = 'password' | 'totp';

export interface AuthFormState {
  username: string;
  password: string;
  confirm: string;
  code: string;
}

export interface AuthState {
  status: AuthStatus;
  pending: boolean;
  user: AuthUser | null;
  csrfToken: string;
  totpAvailable: boolean;
  error: string;
  form: AuthFormState;
  setup: { secret: string; uri: string };
}

function emptyForm(): AuthFormState {
  return { username: '', password: '', confirm: '', code: '' };
}

async function syncCloudLibrary(): Promise<void> {
  try {
    await useLibraryStore(pinia).syncFromCloud(true);
  } catch {
    // Cloud sync is best-effort: a failed pull must not turn an already
    // authenticated user back into a guest. Queued changes retry on next sync.
  }
}

export const useAuthStore = defineStore('auth', {
  state: (): AuthState => ({
    status: 'idle',
    pending: false,
    user: null,
    csrfToken: '',
    totpAvailable: false,
    error: '',
    form: emptyForm(),
    setup: { secret: '', uri: '' },
  }),
  getters: {
    isAuthenticated: (state) => state.status === 'authenticated' && Boolean(state.user),
    isAdmin: (state) => state.status === 'authenticated' && state.user?.role === 'admin',
  },
  actions: {
    async track<T>(task: () => Promise<T>): Promise<T> {
      const loading = useLoadingStore(pinia);
      this.pending = true;
      loading.begin();
      try {
        return await task();
      } finally {
        this.pending = false;
        loading.end();
      }
    },
    setField(key: string, value: unknown): void {
      if (key === 'username' || key === 'password' || key === 'confirm' || key === 'code') {
        this.form[key] = String(value ?? '');
      }
    },
    async bootstrap(): Promise<void> {
      if (this.status === 'loading' || this.status === 'authenticated') return;
      this.status = 'loading';
      try {
        const data = await authApi.me();
        this.user = data.user;
        this.csrfToken = data.csrfToken;
        this.totpAvailable = data.totp?.available ?? false;
        this.status = 'authenticated';
        await syncCloudLibrary();
      } catch {
        this.user = null;
        this.csrfToken = '';
        this.status = 'guest';
      }
    },
    async register(): Promise<void> {
      this.status = 'loading';
      this.error = '';
      await this.track(async () => {
        try {
          if (this.form.password !== this.form.confirm) {
            throw new Error('两次输入的密码不一致');
          }
          const data = await authApi.register(this.form.username.trim(), this.form.password);
          this.user = data.user;
          this.csrfToken = data.csrfToken;
          this.totpAvailable = data.totp?.available ?? false;
          this.status = 'authenticated';
          this.form.password = '';
          this.form.confirm = '';
          await syncCloudLibrary();
        } catch (error) {
          this.status = 'guest';
          this.error = error instanceof Error ? error.message : '注册失败';
          throw error;
        }
      });
    },
    async login(method: LoginMethod): Promise<void> {
      this.status = 'loading';
      this.error = '';
      await this.track(async () => {
        try {
          const data = method === 'totp'
            ? await authApi.loginTotp(this.form.username.trim(), this.form.code.trim())
            : await authApi.loginPassword(this.form.username.trim(), this.form.password);
          this.user = data.user;
          this.csrfToken = data.csrfToken;
          this.totpAvailable = data.totp?.available ?? false;
          this.status = 'authenticated';
          this.form.password = '';
          this.form.confirm = '';
          this.form.code = '';
          await syncCloudLibrary();
        } catch (error) {
          this.status = 'guest';
          this.error = error instanceof Error ? error.message : '登录失败';
          throw error;
        }
      });
    },
    async logout(): Promise<void> {
      await this.track(async () => {
        try {
          await authApi.logout(this.csrfToken);
        } catch {
          /* local logout still succeeds when the session already expired */
        }
        this.user = null;
        this.csrfToken = '';
        this.status = 'guest';
        this.setup = { secret: '', uri: '' };
        this.form = emptyForm();
      });
    },
    async setupTotp(): Promise<void> {
      await this.track(async () => {
        const data = await authApi.totpSetup(this.csrfToken);
        this.setup = { secret: data.secret, uri: data.uri };
      });
    },
    async enableTotp(code: string): Promise<void> {
      await this.track(async () => {
        await authApi.totpEnable(code, this.csrfToken);
        if (this.user) this.user.totpEnabled = true;
        this.setup = { secret: '', uri: '' };
        this.form.code = '';
      });
    },
    async disableTotp(): Promise<void> {
      await this.track(async () => {
        await authApi.totpDisable(this.csrfToken);
        if (this.user) this.user.totpEnabled = false;
        this.setup = { secret: '', uri: '' };
      });
    },
  },
});
