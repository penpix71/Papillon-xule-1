import { apiRequest, type ApiOpts } from '~/utils/http';
import { useAuthStore } from '~/stores/auth';

// Calls the API as the signed-in user: `const api = useApi(); await api('/learners', { query: {...} })`.
export function useApi() {
  const auth = useAuthStore();
  return <T = any>(path: string, opts: ApiOpts = {}) => apiRequest<T>(path, { token: auth.token, ...opts });
}
