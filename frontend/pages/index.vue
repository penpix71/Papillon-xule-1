<script setup lang="ts">
import { theme } from '~/theme/tokens';

const api = useApi();
const auth = useAuthStore();
const data = ref<any>(null);
const error = ref('');

async function load() {
  try {
    data.value = await api('/dashboard');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

// Only the rows this user may see come back from the server, so each one is shown only when present.
// Each row names the page where the work is done.
const rows = computed(() => {
  const d = data.value;
  if (!d) return [];
  const out: { label: string; value: string; icon: string; to: string; action: string; long?: boolean }[] = [];
  if ('activeLearners' in d) out.push({ label: 'Active learners', value: String(d.activeLearners), icon: 'mdi-account-group', to: '/learners', action: 'Open' });
  if (d.attendanceToday) {
    const a = d.attendanceToday;
    out.push({ label: 'Attendance today', value: `${a.present} present, ${a.absent} absent, ${a.late} late`, icon: 'mdi-calendar-check', to: '/attendance', action: 'Mark', long: true });
  }
  if ('marksOpenForModeration' in d) out.push({ label: 'Marks to moderate', value: String(d.marksOpenForModeration), icon: 'mdi-check-decagram', to: '/marks', action: 'Review' });
  if ('marksAwaitingLock' in d) out.push({ label: 'Marks awaiting lock', value: String(d.marksAwaitingLock), icon: 'mdi-lock', to: '/marks', action: 'Review' });
  if ('admissionsOpen' in d) out.push({ label: 'Open admissions', value: String(d.admissionsOpen), icon: 'mdi-account-plus', to: '/admissions', action: 'Review' });
  if ('expensesAwaitingApproval' in d) out.push({ label: 'Expenses awaiting approval', value: String(d.expensesAwaitingApproval), icon: 'mdi-receipt-text-clock', to: '/expenses', action: 'Review' });
  return out;
});

// Attendance for today. The four statuses are the ones the server returns.
const statusKeys = ['present', 'absent', 'late', 'excused'] as const;
const attendance = computed(() => data.value?.attendanceToday ?? null);
const attendanceTotal = computed(() =>
  attendance.value ? statusKeys.reduce((n, k) => n + (attendance.value[k] ?? 0), 0) : 0,
);
// One segment per status, sized by its share of today's marked learners.
const segments = computed(() =>
  statusKeys.map((k) => {
    const count = attendance.value?.[k] ?? 0;
    return {
      key: k,
      count,
      pct: attendanceTotal.value ? (count / attendanceTotal.value) * 100 : 0,
      color: theme.status[k],
    };
  }),
);

// Glass tiles in the welcome banner. Each one appears only when the server sent its figure.
const heroTiles = computed(() => {
  const d = data.value;
  if (!d) return [];
  const out: { label: string; value: string; sub: string }[] = [];
  if ('activeLearners' in d) out.push({ label: 'Active learners', value: String(d.activeLearners), sub: '' });
  if (attendance.value) {
    out.push({
      label: 'Present today',
      value: String(attendance.value.present ?? 0),
      sub: attendanceTotal.value ? `of ${attendanceTotal.value} marked` : 'Not marked yet',
    });
  }
  if ('feesOutstanding' in d) out.push({ label: 'Fees outstanding', value: ugx(d.feesOutstanding), sub: '' });
  return out;
});

const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

// Shortcuts to the main pages. Each one shows only when the user may open that page.
const QUICK = [
  { label: 'Learners', icon: 'mdi-account-group', to: '/learners', perm: 'learners.view', tone: 'sage' },
  { label: 'Attendance', icon: 'mdi-calendar-check', to: '/attendance', perm: 'attendance.view', tone: 'teal' },
  { label: 'Marks', icon: 'mdi-pencil-box-multiple', to: '/marks', perm: 'marks.view', tone: 'gold' },
  { label: 'Fees', icon: 'mdi-cash-multiple', to: '/fees', perm: 'fees.view', tone: 'mint' },
];
const quick = computed(() => QUICK.filter((q) => auth.can(q.perm)));

onMounted(() => {
  if (auth.can('dashboard.view')) load();
});
</script>

<template>
  <Gate perm="dashboard.view">
    <!-- Welcome banner with the day's figures -->
    <section class="xule-hero pa-6 pa-md-7 mb-6">
      <div class="xule-glass-label">{{ today }}</div>
      <h1 class="text-h5 font-weight-bold mt-2">Welcome, {{ auth.name }}</h1>
      <div class="mt-1" style="color: var(--xule-panel-text)">Here is what needs attention for your role.</div>
      <div v-if="heroTiles.length" class="xule-glass-grid mt-6">
        <div v-for="t in heroTiles" :key="t.label" class="xule-glass">
          <div class="xule-glass-label">{{ t.label }}</div>
          <div class="xule-glass-value mt-1">{{ t.value }}</div>
          <div v-if="t.sub" class="text-caption mt-1" style="color: var(--xule-panel-text)">{{ t.sub }}</div>
        </div>
      </div>
    </section>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-4">{{ error }}</v-alert>

    <v-row>
      <v-col cols="12" :md="attendance || quick.length ? 8 : 12">
        <div class="xule-eyebrow mb-3">Needs attention</div>
        <v-row dense>
          <v-col v-for="r in rows" :key="r.label" cols="12" sm="6">
            <v-card class="xule-tile pa-5 h-100 d-flex flex-column">
              <div class="d-flex align-start ga-4">
                <div class="xule-icon-tile" aria-hidden="true">
                  <v-icon :icon="r.icon" color="white" />
                </div>
                <div class="flex-grow-1" style="min-width: 0">
                  <div class="text-caption font-weight-medium" style="color: var(--xule-muted); letter-spacing: 0.06em; text-transform: uppercase">
                    {{ r.label }}
                  </div>
                  <div class="xule-figure mt-1" :class="{ 'xule-figure-long': r.long }">{{ r.value }}</div>
                </div>
              </div>
              <div class="d-flex justify-end mt-auto pt-4">
                <v-btn color="primary" variant="flat" size="small" :to="r.to">{{ r.action }}</v-btn>
              </div>
            </v-card>
          </v-col>
        </v-row>
        <v-card v-if="!rows.length && !error" class="xule-raised pa-6">
          <div style="color: var(--xule-muted)">Nothing needs attention right now.</div>
        </v-card>
      </v-col>

      <v-col v-if="attendance || quick.length" cols="12" md="4">
        <!-- Today's attendance as a stacked bar, with the count for each status -->
        <div v-if="attendance" class="xule-dark-panel pa-6">
          <div class="xule-dots dash-dots" aria-hidden="true" />
          <div class="dash-panel-body">
            <div class="xule-gold-label">Today</div>
            <div class="text-h6 font-weight-bold mt-1" style="color: #fff">Attendance</div>
            <template v-if="attendanceTotal">
              <div class="xule-stackbar mt-4">
                <span v-for="s in segments" :key="s.key" :style="{ width: `${s.pct}%`, background: s.color }" />
              </div>
              <div class="text-caption mt-2" style="color: var(--xule-panel-text)">{{ attendanceTotal }} marked today</div>
              <div class="mt-4">
                <div v-for="s in segments" :key="s.key" class="d-flex align-center py-1">
                  <span class="xule-legend-dot" :style="{ background: s.color }" />
                  <span class="text-body-2 text-capitalize flex-grow-1" style="color: var(--xule-panel-text)">{{ s.key }}</span>
                  <span class="font-weight-bold" style="color: #fff">{{ s.count }}</span>
                </div>
              </div>
            </template>
            <div v-else class="text-body-2 mt-4" style="color: var(--xule-panel-text)">No attendance has been marked today.</div>
          </div>
        </div>

        <!-- Shortcuts to the pages this user works in -->
        <v-card v-if="quick.length" class="xule-raised pa-5" :class="{ 'mt-4': attendance }">
          <div class="xule-eyebrow mb-3">Quick actions</div>
          <div class="xule-quick-grid">
            <NuxtLink v-for="q in quick" :key="q.to" :to="q.to" class="xule-quick" :class="`xule-quick--${q.tone}`">
              <v-icon :icon="q.icon" size="24" />
              <span class="xule-quick-label">{{ q.label }}</span>
            </NuxtLink>
          </div>
        </v-card>
      </v-col>
    </v-row>
  </Gate>
</template>

<style scoped>
.dash-dots {
  position: absolute;
  inset: 0;
  opacity: 0.5;
}
.dash-panel-body {
  position: relative;
}
</style>
