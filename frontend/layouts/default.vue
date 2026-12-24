<template>
  <v-app class="xule-shell">
    <!-- Top bar on phones only. On larger screens the sidebar is always there. -->
    <v-app-bar v-if="!mustChange" color="transparent" density="comfortable" flat class="d-md-none">
      <v-app-bar-nav-icon aria-label="Show menu" @click="drawer = !drawer" />
      <v-app-bar-title class="font-weight-medium">{{ theme.brand.name }}</v-app-bar-title>
    </v-app-bar>

    <!-- While the password is temporary, the menu stays hidden: every page would only send the person back to the password screen. -->
    <v-navigation-drawer
      v-if="!mustChange"
      v-model="drawer"
      floating
      :temporary="isMobile"
      theme="xuleNav"
      class="xule-nav"
      width="268"
    >
      <!-- Signed-in user -->
      <div class="pa-5 pb-2 text-center" style="position: relative; z-index: 1">
        <div class="xule-avatar mx-auto" aria-hidden="true">{{ initials }}</div>
        <div class="text-subtitle-2 font-weight-bold mt-3" style="color: #fff; text-transform: uppercase; letter-spacing: 0.04em">
          {{ auth.name }}
        </div>
        <div class="text-caption" style="color: var(--xule-panel-text)">{{ auth.me?.user.email }}</div>
        <div v-if="roleLabel" class="text-caption" style="color: var(--xule-panel-text); opacity: 0.8">{{ roleLabel }}</div>
      </div>

      <v-list nav density="comfortable" class="pt-2" style="position: relative; z-index: 1">
        <v-list-item v-for="item in visible" :key="item.to" :to="item.to" :prepend-icon="item.icon" :title="item.title">
          <template v-if="item.badge" #append>
            <v-badge :content="item.badge" color="primary" inline />
          </template>
        </v-list-item>
      </v-list>

      <template #append>
        <div class="px-5 pt-2 pb-3 text-center" style="position: relative; z-index: 1">
          <div class="xule-gold-label">Current term</div>
          <div class="text-body-2" style="color: var(--xule-panel-text)">
            {{ currentTerm || 'Not set yet' }} · {{ theme.brand.footer }}
          </div>
        </div>
        <div class="xule-dots" style="height: 40px; opacity: 0.6" aria-hidden="true" />
      </template>
    </v-navigation-drawer>

    <v-main>
      <v-container fluid class="pa-4 pa-md-6">
        <!-- Test build only: says so, and lets the tester change role -->
        <v-alert v-if="demo?.enabled" type="warning" variant="flat" density="compact" class="mb-3" role="status">
          <div class="d-flex flex-wrap align-center ga-2">
            <span class="mr-auto">Test build · demo data only</span>
            <v-btn variant="text" size="small" prepend-icon="mdi-account-switch" @click="auth.logout()">Switch role</v-btn>
          </div>
        </v-alert>

        <!-- Shown only while the password is temporary. Nothing else is open until it is changed. -->
        <v-alert v-if="mustChange" type="warning" variant="tonal" class="mb-4" role="alert" icon="mdi-key-alert">
          <strong>Choose your own password to continue.</strong> The password you were given is temporary.
          Once you save a new one, the menu and the school’s pages open.
        </v-alert>

        <!-- Status and sign-out row, on every screen size -->
        <div class="d-flex align-center justify-end flex-wrap ga-2 mb-4">
          <v-chip v-if="!online" color="warning" variant="flat" size="small" prepend-icon="mdi-wifi-off">Offline</v-chip>
          <v-chip
            v-if="sync.pending"
            color="info"
            variant="flat"
            size="small"
            prepend-icon="mdi-cloud-upload"
            @click="sync.flush()"
          >
            {{ sync.pending }} waiting to sync
          </v-chip>
          <v-btn variant="text" class="text-primary" prepend-icon="mdi-key-variant" to="/account/password">Change password</v-btn>
          <v-btn variant="text" class="text-primary" prepend-icon="mdi-logout" @click="auth.logout()">Sign out</v-btn>
        </div>
        <!-- Subscription: printing pauses once the balance is past its 30-day allowance. Marks and fees keep working. -->
        <v-alert v-if="billing.view?.state === 'frozen'" type="error" variant="tonal" class="mb-3" role="alert" icon="mdi-lock-alert">
          <strong>Printing and exports are paused.</strong> The school’s subscription is past its 30-day allowance.{{ owedText }}
          Marks and fee entries still work. Printing returns as soon as the balance is cleared.
        </v-alert>
        <v-alert v-else-if="billing.view?.state === 'grace'" type="warning" variant="tonal" class="mb-3" role="status" icon="mdi-clock-alert-outline">
          The subscription is overdue. Printing and exports pause after {{ shortDate(billing.view?.graceEnds) }}
          ({{ billing.view?.daysLeft ?? 0 }} {{ billing.view?.daysLeft === 1 ? 'day' : 'days' }} left).{{ owedText }}
        </v-alert>
        <v-alert v-else-if="billing.view?.state === 'due'" type="info" variant="tonal" class="mb-3" role="status" icon="mdi-calendar-clock">
          A subscription payment falls due on {{ shortDate(billing.view?.oldestDueOn) }}.{{ owedText }}
        </v-alert>
        <v-alert
          v-for="(n, i) in sync.notices"
          :key="`n-${i}`"
          type="warning"
          variant="tonal"
          closable
          class="mb-3"
          @click:close="sync.dismiss(i)"
        >
          {{ n }}
        </v-alert>
        <slot />
      </v-container>
    </v-main>
  </v-app>
</template>

<script setup lang="ts">
import { useDisplay } from 'vuetify';
import { useAuthStore } from '~/stores/auth';
import { useBillingStore } from '~/stores/billing';
import { useSyncStore } from '~/stores/sync';
import { theme } from '~/theme/tokens';

const auth = useAuthStore();
const sync = useSyncStore();
const api = useApi();
const display = useDisplay();
const route = useRoute();
const billing = useBillingStore();
const demo = useRuntimeConfig().public.demo;

// The subscription is checked on every page, so a payment shows on the next screen.
watch(() => route.fullPath, () => billing.load(), { immediate: true });

const owedText = computed(() => {
  const v = billing.view;
  return v && v.balance !== undefined ? ` Balance owed: ${ugx(v.balance)}.` : '';
});

const isMobile = computed(() => display.mdAndDown.value);
const mustChange = computed(() => !!auth.me?.mustChangePassword);
const drawer = ref(true);
const online = ref(true);
const currentTerm = ref('');
const pendingCount = ref(0);

// perm null = everyone can open it (every signed-in user has an inbox).
const nav = [
  { title: 'Dashboard', icon: 'mdi-view-dashboard', to: '/', perm: 'dashboard.view' },
  { title: 'Learners', icon: 'mdi-account-group', to: '/learners', perm: 'learners.view' },
  { title: 'Admissions', icon: 'mdi-account-plus', to: '/admissions', perm: 'admissions.view' },
  { title: 'Attendance', icon: 'mdi-calendar-check', to: '/attendance', perm: 'attendance.view' },
  { title: 'Marks', icon: 'mdi-pencil-box-multiple', to: '/marks', perm: 'marks.view' },
  { title: 'Report cards', icon: 'mdi-file-chart', to: '/reports', perm: 'reports.view' },
  { title: 'Term reports', icon: 'mdi-file-document-check', to: '/term-reports', perm: 'marks.view' },
  { title: 'Fees', icon: 'mdi-cash-multiple', to: '/fees', perm: 'fees.view' },
  { title: 'Expenses', icon: 'mdi-receipt-text', to: '/expenses', perm: 'expenses.view' },
  { title: 'Messages', icon: 'mdi-message-text', to: '/messages', perm: null },
  { title: 'Users', icon: 'mdi-account-multiple-check', to: '/settings/users', perm: 'users.view' },
  { title: 'Access', icon: 'mdi-shield-account', to: '/settings/access', perm: 'users.view' },
  { title: 'School setup', icon: 'mdi-school', to: '/settings/school', perm: 'school.view' },
  { title: 'Fee structures', icon: 'mdi-tag-multiple', to: '/settings/fees', perm: 'fees.view' },
  { title: 'Timetable', icon: 'mdi-timetable', to: '/timetable', perm: 'timetable.view' },
  { title: 'Lesson plans', icon: 'mdi-notebook-edit', to: '/lessons', perm: 'lessons.view' },
  { title: 'CBC projects', icon: 'mdi-puzzle', to: '/cbc', perm: 'cbc.view' },
  { title: 'UNEB', icon: 'mdi-certificate', to: '/uneb', perm: 'uneb.view' },
  { title: 'Discipline', icon: 'mdi-gavel', to: '/discipline', perm: 'discipline.view' },
  { title: 'Counselling', icon: 'mdi-account-heart', to: '/counselling', perm: 'counselling.view' },
  { title: 'Payroll', icon: 'mdi-cash-check', to: '/payroll', perm: 'payroll.view' },
  { title: 'Staff and leave', icon: 'mdi-badge-account', to: '/staff', perm: 'hr.view' },
  { title: 'Boarding', icon: 'mdi-bed', to: '/boarding', perm: 'boarding.view' },
  { title: 'Sick bay', icon: 'mdi-medical-bag', to: '/sickbay', perm: 'sickbay.view' },
  { title: 'Transport', icon: 'mdi-bus', to: '/transport', perm: 'transport.view' },
  { title: 'Feeding', icon: 'mdi-food', to: '/feeding', perm: 'feeding.view' },
  { title: 'Library', icon: 'mdi-book-open-variant', to: '/library', perm: 'library.view' },
  { title: 'Lab', icon: 'mdi-flask', to: '/lab', perm: 'lab.view' },
  { title: 'Store', icon: 'mdi-warehouse', to: '/store', perm: 'store.view' },
  { title: 'Sports', icon: 'mdi-soccer', to: '/sports', perm: 'sports.view' },
  { title: 'Analytics', icon: 'mdi-chart-box', to: '/analytics', perm: 'analytics.view' },
  { title: 'BoG pack', icon: 'mdi-file-document-multiple', to: '/bog', perm: 'bog.view' },
  { title: 'Parent portal', icon: 'mdi-account-child', to: '/portal', perm: 'portal.view' },
  { title: 'Audit log', icon: 'mdi-history', to: '/audit', perm: 'audit.view' },
];

const visible = computed(() =>
  nav
    .filter((i) => !i.perm || auth.can(i.perm))
    .map((i) => ({ ...i, badge: i.to === '/settings/users' && pendingCount.value ? pendingCount.value : 0 })),
);

// Two-letter initials for the avatar, ignoring a bracketed suffix such as "(demo)".
const initials = computed(() =>
  auth.name
    .replace(/\(.*\)/, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase(),
);

const roleLabel = computed(() => {
  const role = auth.me?.user.roles?.[0];
  return role ? role.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '';
});

async function loadTerm() {
  if (!auth.can('school.view')) return;
  try {
    const terms = await api<any[]>('/school/terms');
    currentTerm.value = terms.find((t) => t.isCurrent)?.name ?? '';
  } catch {
    // The sidebar still works without the term name.
  }
}

async function loadPending() {
  if (!auth.can('users.view')) return;
  try {
    const users = await api<any[]>('/users');
    pendingCount.value = users.filter((u) => u.status === 'pending').length;
  } catch {
    // The badge is optional.
  }
}

let timer: ReturnType<typeof setInterval> | undefined;
const goOnline = () => {
  online.value = true;
  sync.flush();
};
const goOffline = () => {
  online.value = false;
};

onMounted(() => {
  if (isMobile.value) drawer.value = false;
  online.value = navigator.onLine;
  window.addEventListener('online', goOnline);
  window.addEventListener('offline', goOffline);
  sync.refresh();
  sync.flush();
  loadTerm();
  loadPending();
  timer = setInterval(() => {
    sync.flush();
    loadPending();
  }, 60000);
});

onBeforeUnmount(() => {
  window.removeEventListener('online', goOnline);
  window.removeEventListener('offline', goOffline);
  if (timer) clearInterval(timer);
});
</script>
