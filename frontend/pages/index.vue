<script setup lang="ts">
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
  const out: { label: string; value: string; icon: string; to: string; action: string }[] = [];
  if ('activeLearners' in d) out.push({ label: 'Active learners', value: String(d.activeLearners), icon: 'mdi-account-group', to: '/learners', action: 'Open' });
  if (d.attendanceToday) {
    const a = d.attendanceToday;
    out.push({ label: 'Attendance today', value: `${a.present} present, ${a.absent} absent, ${a.late} late`, icon: 'mdi-calendar-check', to: '/attendance', action: 'Mark' });
  }
  if ('marksOpenForModeration' in d) out.push({ label: 'Marks to moderate', value: String(d.marksOpenForModeration), icon: 'mdi-check-decagram', to: '/marks', action: 'Review' });
  if ('marksAwaitingLock' in d) out.push({ label: 'Marks awaiting lock', value: String(d.marksAwaitingLock), icon: 'mdi-lock', to: '/marks', action: 'Review' });
  if ('admissionsOpen' in d) out.push({ label: 'Open admissions', value: String(d.admissionsOpen), icon: 'mdi-account-plus', to: '/admissions', action: 'Review' });
  if ('expensesAwaitingApproval' in d) out.push({ label: 'Expenses awaiting approval', value: String(d.expensesAwaitingApproval), icon: 'mdi-receipt-text-clock', to: '/expenses', action: 'Review' });
  return out;
});

// The dark summary panel shows today's attendance and the fees outstanding, when this user may see them.
const attendance = computed(() => data.value?.attendanceToday ?? null);
const fees = computed(() => (data.value && 'feesOutstanding' in data.value ? ugx(data.value.feesOutstanding) : null));

onMounted(() => {
  if (auth.can('dashboard.view')) load();
});
</script>

<template>
  <Gate perm="dashboard.view">
    <h1 class="text-h5 mb-1">Welcome, {{ auth.name }}</h1>
    <div class="text-body-2 mb-5" style="color: var(--xule-muted)">Here is what needs attention for your role.</div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-4">{{ error }}</v-alert>

    <v-row>
      <v-col cols="12" :md="attendance || fees ? 8 : 12">
        <v-card v-for="r in rows" :key="r.label" class="xule-raised pa-4 mb-3">
          <div class="d-flex align-center ga-4 flex-wrap">
            <div class="dash-icon" aria-hidden="true">
              <v-icon :icon="r.icon" color="white" />
            </div>
            <div class="flex-grow-1" style="min-width: 180px">
              <div class="text-caption font-weight-medium" style="color: var(--xule-muted); letter-spacing: 0.06em; text-transform: uppercase">
                {{ r.label }}
              </div>
              <div class="text-h6 font-weight-bold">{{ r.value }}</div>
            </div>
            <v-btn color="primary" variant="flat" :to="r.to">{{ r.action }}</v-btn>
          </div>
        </v-card>
        <v-card v-if="!rows.length && !error" class="xule-raised pa-6">
          <div style="color: var(--xule-muted)">Nothing needs attention right now.</div>
        </v-card>
      </v-col>

      <v-col v-if="attendance || fees" cols="12" md="4">
        <div class="xule-dark-panel pa-6 h-100">
          <div class="xule-dots dash-dots" aria-hidden="true" />
          <div class="dash-panel-body">
            <div class="xule-gold-label">Today</div>
            <template v-if="attendance">
              <div class="text-subtitle-1 font-weight-bold mt-3" style="color: #fff">Attendance</div>
              <div class="d-flex flex-wrap ga-4 mt-2">
                <div v-for="k in ['present', 'absent', 'late', 'excused']" :key="k">
                  <div class="text-h5 font-weight-bold" style="color: var(--xule-gold)">{{ attendance[k] ?? 0 }}</div>
                  <div class="text-caption text-capitalize">{{ k }}</div>
                </div>
              </div>
            </template>
            <template v-if="fees">
              <div class="xule-gold-label mt-6">Fees outstanding</div>
              <div class="text-h5 font-weight-bold mt-1" style="color: #fff">{{ fees }}</div>
            </template>
          </div>
        </div>
      </v-col>
    </v-row>
  </Gate>
</template>

<style scoped>
.dash-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: var(--xule-secondary);
}
.dash-dots {
  position: absolute;
  inset: 0;
  opacity: 0.5;
}
.dash-panel-body {
  position: relative;
}
</style>
