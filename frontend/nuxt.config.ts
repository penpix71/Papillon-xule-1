// Nuxt 3 single-page app. The school staff app runs in the browser so it can work offline.
import { theme } from './theme/tokens';

// PAPILLON_SINGLE_FILE=1 builds one self-contained HTML file for publishing (scripts/build-single-file.mjs).
// That build uses hash links (#/learners) so it works on GitHub Pages without a server, and it leaves out
// the offline service worker, which needs its own file path.
const singleFile = process.env.PAPILLON_SINGLE_FILE === '1';

const pwa = {
  registerType: 'autoUpdate',
  manifest: {
    name: 'Papillon Xule',
    short_name: 'Xule',
    theme_color: theme.pwa.themeColor,
    background_color: theme.pwa.backgroundColor,
    display: 'standalone',
    start_url: '/',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  },
  workbox: {
    navigateFallback: '/',
    globPatterns: ['**/*.{js,css,html,svg,woff2}'],
  },
  devOptions: { enabled: false },
};

// The test build (npm run build:test sets PAPILLON_DEMO=1) can sign in as each demo role with no password typed.
// Its demo accounts exist only in that build. The published build has demo off and none of these accounts in it.
const demoMode = process.env.PAPILLON_DEMO === '1';
// Each page of the test build, opened as a role that can use it. Role names match the accounts above.
const demoConfig: {
  enabled: boolean;
  password: string;
  accounts: { role: string; email: string }[];
  pages: { title: string; path: string; role: string }[];
} = demoMode
  ? {
      enabled: true,
      // Set DEMO_PASSWORD to the seed's demo password when building the test build. Nothing is stored in this file.
      password: process.env.DEMO_PASSWORD ?? '',
      accounts: [
        { role: 'Head teacher', email: 'head@sample.test' },
        { role: 'Director of studies', email: 'dos@sample.test' },
        { role: 'HOD Sciences', email: 'hod.sciences@sample.test' },
        { role: 'Class teacher S.3A', email: 'class.s3@sample.test' },
        { role: 'Subject teacher', email: 'teacher@sample.test' },
        { role: 'Bursar', email: 'bursar@sample.test' },
        { role: 'Registrar', email: 'registrar@sample.test' },
        { role: 'Nurse', email: 'nurse@sample.test' },
        { role: 'IT admin', email: 'itadmin@sample.test' },
      ],
      pages: [
        { title: 'Dashboard', path: '/', role: 'Head teacher' },
        { title: 'Learners', path: '/learners', role: 'Registrar' },
        { title: 'Enrol a learner', path: '/learners/new', role: 'Registrar' },
        { title: 'Admissions', path: '/admissions', role: 'Registrar' },
        { title: 'Attendance', path: '/attendance', role: 'Subject teacher' },
        { title: 'Marks', path: '/marks', role: 'Subject teacher' },
        { title: 'Report cards', path: '/reports', role: 'Class teacher S.3A' },
        { title: 'Fees', path: '/fees', role: 'Bursar' },
        { title: 'Fee structures', path: '/settings/fees', role: 'Bursar' },
        { title: 'Expenses', path: '/expenses', role: 'Bursar' },
        { title: 'Messages', path: '/messages', role: 'Head teacher' },
        { title: 'People and access', path: '/settings/users', role: 'IT admin' },
        { title: 'Access by page', path: '/settings/access', role: 'IT admin' },
        { title: 'School setup', path: '/settings/school', role: 'IT admin' },
        { title: 'Audit log', path: '/audit', role: 'IT admin' },
        { title: 'Change password', path: '/account/password', role: 'Head teacher' },
      ],
    }
  : { enabled: false, password: '', accounts: [], pages: [] };

export default defineNuxtConfig({
  ssr: false,
  devtools: { enabled: false },
  compatibilityDate: '2026-12-20',
  modules: ['@pinia/nuxt', ...(singleFile ? [] : ['@vite-pwa/nuxt'])],
  css: ['vuetify/styles', '@mdi/font/css/materialdesignicons.css', '~/assets/css/app.css'],
  build: { transpile: ['vuetify'] },
  runtimeConfig: {
    public: {
      // The API is on its own port in development. Set NUXT_PUBLIC_API_BASE in production.
      apiBase: process.env.NUXT_PUBLIC_API_BASE || 'http://localhost:3000/api',
      demo: demoConfig,
    },
  },
  app: {
    head: {
      title: 'Papillon Xule',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
    },
  },
  ...(singleFile
    ? {
        router: { options: { hashMode: true } },
        // One JavaScript file and one stylesheet, so the build script can place both inside the HTML.
        vite: { build: { rollupOptions: { output: { inlineDynamicImports: true } } } },
      }
    : { pwa }),
});
