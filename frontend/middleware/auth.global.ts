import { useAuthStore } from '~/stores/auth';

// Every school page needs a signed-in school user. The application admin's pages check their own sign-in (middleware/platform.ts).
// A person with a temporary password is sent to choose their own password before they see anything else.
// The test build (demo on) starts at /try, where a role is chosen. Outside the test build /try does not exist.
export default defineNuxtRouteMiddleware((to) => {
  const demo = useRuntimeConfig().public.demo;
  if (to.path === '/try') return demo?.enabled ? undefined : navigateTo('/login');
  if (to.path.startsWith('/platform')) return;
  const auth = useAuthStore();
  auth.hydrate();
  if (to.path === '/login') return demo?.enabled ? navigateTo('/try') : undefined;
  if (!auth.token) return navigateTo(demo?.enabled ? '/try' : '/login');
  if (auth.me?.mustChangePassword && to.path !== '/account/password') return navigateTo('/account/password');
});
