import { defineStore } from 'pinia';
import { apiRequest, type ApiOpts } from '~/utils/http';

export interface PlatformMe {
  name: string;
  email: string;
}

const KEY = 'xule.platformToken';

// The application admin's sign-in. Kept apart from school sign-in: a school token is refused on these routes,
// and this token is refused on school routes.
export const usePlatformStore = defineStore('platform', {
  state: () => ({
    token: null as string | null,
    me: null as PlatformMe | null,
    hydrated: false,
  }),
  actions: {
    hydrate() {
      if (this.hydrated) return;
      this.hydrated = true;
      try {
        this.token = localStorage.getItem(KEY);
      } catch {
        // Storage is blocked (private window). The application admin signs in again.
      }
    },
    async login(email: string, password: string) {
      const res = await apiRequest<{ token: string; admin: PlatformMe }>('/platform/login', {
        method: 'POST',
        body: { email, password },
      });
      this.token = res.token;
      this.me = res.admin;
      this.persist();
    },
    // Calls the application admin's API. If the token is refused, the admin is signed out.
    call<T = any>(path: string, opts: ApiOpts = {}) {
      return apiRequest<T>(path, { ...opts, token: this.token, onUnauthorized: () => this.logout() });
    },
    async loadMe() {
      this.me = await this.call<PlatformMe>('/platform/me');
    },
    persist() {
      try {
        if (this.token) localStorage.setItem(KEY, this.token);
      } catch {
        // Nothing to do: the session lasts until the page is closed.
      }
    },
    logout() {
      this.token = null;
      this.me = null;
      try {
        localStorage.removeItem(KEY);
      } catch {
        // Nothing stored.
      }
      navigateTo('/platform/login');
    },
  },
});
