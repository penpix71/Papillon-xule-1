import { defineStore } from 'pinia';
import { apiRequest } from '~/utils/http';
import { useAuthStore } from '~/stores/auth';

// Where the school stands on its subscription, as the server works it out on each request.
export interface BillingView {
  state: 'not_billed' | 'paid' | 'due' | 'grace' | 'frozen';
  oldestDueOn?: string | null;
  graceEnds?: string | null;
  daysLeft?: number | null;
  nextDueOn?: string | null;
  // Only people who can see fees are sent the amount owed.
  balance?: number;
}

// The school's billing position, for the banner and for the buttons that print or export.
export const useBillingStore = defineStore('billing', {
  state: () => ({ view: null as BillingView | null }),
  getters: {
    frozen: (s) => s.view?.state === 'frozen',
  },
  actions: {
    async load() {
      const auth = useAuthStore();
      if (!auth.token) return;
      try {
        this.view = await apiRequest<BillingView>('/billing/status', { token: auth.token });
      } catch {
        // Keep the last position. The server still refuses printing while the school is frozen.
      }
    },
  },
});
