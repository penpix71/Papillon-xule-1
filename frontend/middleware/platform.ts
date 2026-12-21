import { usePlatformStore } from '~/stores/platform';

// The application admin's pages need the application admin's sign-in.
export default defineNuxtRouteMiddleware(async () => {
  const platform = usePlatformStore();
  platform.hydrate();
  if (!platform.token) return navigateTo('/platform/login');
  if (!platform.me) {
    try {
      await platform.loadMe();
    } catch {
      return navigateTo('/platform/login');
    }
  }
});
