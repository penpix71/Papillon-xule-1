import { defineStore } from 'pinia';
import { apiRequest, setUnauthorizedHandler } from '~/utils/http';

export interface Me {
  user: { id: string; fullName: string; email?: string; roles: string[] };
  permissions: string[];
  // True until the person chooses their own password (the first sign-in after a school is registered, or a reset).
  mustChangePassword?: boolean;
}

// Who is signed in, and what they may do. The server checks every request too; this only hides what they cannot use.
export const useAuthStore = defineStore('auth', {
  state: () => ({
    token: null as string | null,
    me: null as Me | null,
    hydrated: false,
  }),
  getters: {
    can: (s) => (permission: string) => !!s.me?.permissions.includes(permission),
    canAny: (s) => (...permissions: string[]) => permissions.some((p) => !!s.me?.permissions.includes(p)),
    hasRole: (s) => (role: string) => !!s.me?.user.roles.includes(role),
    name: (s) => s.me?.user.fullName ?? '',
    userId: (s) => s.me?.user.id ?? '',
  },
  actions: {
    hydrate() {
      if (this.hydrated) return;
      this.hydrated = true;
      setUnauthorizedHandler(() => this.logout());
      try {
        this.token = localStorage.getItem('xule.token');
        const raw = localStorage.getItem('xule.me');
        this.me = raw ? (JSON.parse(raw) as Me) : null;
      } catch {
        // Storage is blocked (private window). The user signs in again.
      }
    },
    async login(email: string, password: string) {
      const res = await apiRequest<{ token: string }>('/auth/login', { method: 'POST', body: { email, password } });
      this.token = res.token;
      await this.refresh();
    },
    async refresh() {
      this.me = await apiRequest<Me>('/auth/me', { token: this.token });
      this.persist();
    },
    persist() {
      try {
        if (this.token) localStorage.setItem('xule.token', this.token);
        if (this.me) localStorage.setItem('xule.me', JSON.stringify(this.me));
      } catch {
        // Ignore: the session lasts until the page is closed.
      }
    },
    logout() {
      this.token = null;
      this.me = null;
      try {
        localStorage.removeItem('xule.token');
        localStorage.removeItem('xule.me');
      } catch {
        // Nothing stored.
      }
      navigateTo('/login');
    },
  },
});
