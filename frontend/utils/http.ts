// One place that calls the API. Adds the sign-in token, and signs the user out when the token is refused.

export interface ApiOpts {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  token?: string | null;
  responseType?: 'json' | 'blob';
  // Called instead of the school sign-out when this call's token is refused (the application admin uses this).
  onUnauthorized?: () => void;
}

let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

function cleanQuery(q?: ApiOpts['query']) {
  if (!q) return undefined;
  return Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}

// Where the API is. A published single-file build sets window.PAPILLON_API_BASE in its <head>, so the
// address can be changed by editing that one line. Otherwise the build-time setting is used.
function apiBaseUrl(): string {
  const config = useRuntimeConfig().public;
  // The test build's sign-in page saves the address the tester types. It is kept in this browser only.
  if (config.demo?.enabled) {
    try {
      const saved = localStorage.getItem('xule.apiBase');
      if (saved && saved.trim()) return saved.trim().replace(/\/+$/, '');
    } catch {
      // Storage is blocked. The address from the build is used.
    }
  }
  const fromPage = typeof window !== 'undefined' ? (window as any).PAPILLON_API_BASE : undefined;
  const base = typeof fromPage === 'string' && fromPage.trim() ? fromPage : (config.apiBase as string);
  return base.trim().replace(/\/+$/, '');
}

export async function apiRequest<T = any>(path: string, opts: ApiOpts = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const baseURL = apiBaseUrl();
  try {
    return await $fetch<T>(path, {
      baseURL,
      method: opts.method ?? 'GET',
      body: opts.body as any,
      query: cleanQuery(opts.query) as any,
      headers,
      responseType: opts.responseType === 'blob' ? 'blob' : undefined,
    });
  } catch (e: any) {
    if (e?.response?.status === 401 && opts.token) (opts.onUnauthorized ?? onUnauthorized)?.();
    throw e;
  }
}
