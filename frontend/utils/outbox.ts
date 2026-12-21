import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

// Changes made while offline wait here until the server accepts them.
export interface OutboxItem {
  clientId: string;
  kind: 'attendance' | 'marks';
  payload: Record<string, unknown>;
  label: string;
  createdAt: string;
}

interface XuleDb extends DBSchema {
  outbox: { key: string; value: OutboxItem };
  cache: { key: string; value: { data: unknown; savedAt: string } };
}

let dbPromise: Promise<IDBPDatabase<XuleDb>> | null = null;

function db() {
  if (!dbPromise) {
    dbPromise = openDB<XuleDb>('xule', 1, {
      upgrade(d) {
        d.createObjectStore('outbox', { keyPath: 'clientId' });
        d.createObjectStore('cache');
      },
    });
  }
  return dbPromise;
}

export async function enqueue(item: OutboxItem) {
  await (await db()).put('outbox', item);
}

export async function pendingItems(): Promise<OutboxItem[]> {
  return (await db()).getAll('outbox');
}

export async function removeItems(ids: string[]) {
  if (!ids.length) return;
  const tx = (await db()).transaction('outbox', 'readwrite');
  for (const id of ids) await tx.store.delete(id);
  await tx.done;
}

// Last copy of a screen's data, so a register or mark sheet still opens with no signal.
export async function cacheSet(key: string, data: unknown) {
  await (await db()).put('cache', { data, savedAt: new Date().toISOString() }, key);
}

export async function cacheGet<T>(key: string): Promise<{ data: T; savedAt: string } | undefined> {
  return (await (await db()).get('cache', key)) as { data: T; savedAt: string } | undefined;
}
