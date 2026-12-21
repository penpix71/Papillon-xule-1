import { defineStore } from 'pinia';
import { apiRequest } from '~/utils/http';
import { enqueue, pendingItems, removeItems, type OutboxItem } from '~/utils/outbox';
import { useAuthStore } from '~/stores/auth';

interface BatchResult {
  clientId: string;
  status: 'applied' | 'partial' | 'rejected';
  reason?: string;
  duplicate?: boolean;
}

// Sends saved-while-offline changes to the server. Each change is kept until the server has answered for it.
export const useSyncStore = defineStore('sync', {
  state: () => ({
    pending: 0,
    syncing: false,
    notices: [] as string[],
  }),
  actions: {
    async refresh() {
      try {
        this.pending = (await pendingItems()).length;
      } catch {
        this.pending = 0;
      }
    },
    async queue(item: Omit<OutboxItem, 'createdAt'>) {
      await enqueue({ ...item, createdAt: new Date().toISOString() });
      await this.refresh();
      await this.flush();
    },
    async flush() {
      const auth = useAuthStore();
      if (this.syncing || !auth.token || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
      this.syncing = true;
      try {
        const items = await pendingItems();
        for (let i = 0; i < items.length; i += 100) {
          const chunk = items.slice(i, i + 100);
          let results: BatchResult[];
          try {
            results = await apiRequest<BatchResult[]>('/sync/batch', {
              method: 'POST',
              token: auth.token,
              body: { items: chunk.map((c) => ({ clientId: c.clientId, kind: c.kind, payload: c.payload })) },
            });
          } catch (e: any) {
            // The server refused the batch itself (bad data), so these will never succeed. Drop them and say so.
            if (e?.response?.status === 400) {
              for (const c of chunk) this.notices.push(`${c.label} was not kept: the saved data is not valid.`);
              await removeItems(chunk.map((c) => c.clientId));
              continue;
            }
            throw e;
          }
          for (const r of results) {
            const item = chunk.find((c) => c.clientId === r.clientId);
            const label = item?.label ?? 'A saved change';
            if (r.status === 'rejected') this.notices.push(`${label} was not kept: ${r.reason ?? 'the server refused it'}.`);
            if (r.status === 'partial') this.notices.push(`${label}: some rows had changed on the server and were not saved.`);
          }
          await removeItems(results.map((r) => r.clientId));
        }
      } catch {
        // Still offline or the server is down. Items stay in the outbox for the next try.
      } finally {
        this.syncing = false;
        await this.refresh();
      }
    },
    dismiss(index: number) {
      this.notices.splice(index, 1);
    },
  },
});
