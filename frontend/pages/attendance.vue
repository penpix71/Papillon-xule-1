<script setup lang="ts">
import { theme } from '~/theme/tokens';

const api = useApi();
const auth = useAuthStore();
const sync = useSyncStore();
const classes = ref<any[]>([]);
const classId = ref<string | null>(null);
const date = ref(todayIso());
const className = ref('');
const rows = ref<any[]>([]);
const error = ref('');
const info = ref('');
const loading = ref(false);
const saving = ref(false);

const classItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));
const options = [
  { value: 'present', label: 'Present', color: 'success' },
  { value: 'absent', label: 'Absent', color: 'error' },
  { value: 'late', label: 'Late', color: 'warning' },
  { value: 'excused', label: 'Excused', color: 'info' },
];

// The server refuses dates in the future.
const maxDate = todayIso();

async function load() {
  if (!classId.value || !date.value) return;
  loading.value = true;
  error.value = '';
  info.value = '';
  const key = `register:${classId.value}:${date.value}`;
  try {
    const res = await api<any>('/attendance/register', { query: { classId: classId.value, date: date.value } });
    className.value = res.className;
    rows.value = res.entries.map((r: any) => ({ ...r }));
    await cacheSet(key, res).catch(() => undefined);
  } catch (e: any) {
    const cached = await cacheGet<any>(key).catch(() => undefined);
    if (cached && !e?.response) {
      className.value = cached.data.className;
      rows.value = cached.data.entries.map((r: any) => ({ ...r }));
      info.value = `You are offline. Showing the register saved on this device at ${shortDate(cached.savedAt)}.`;
    } else {
      error.value = errorMessage(e);
    }
  } finally {
    loading.value = false;
  }
}

function markAllPresent() {
  for (const r of rows.value) r.status = 'present';
}

async function save() {
  error.value = '';
  info.value = '';
  const marked = rows.value.filter((r) => r.status);
  if (!marked.length) {
    error.value = 'Mark at least one learner first.';
    return;
  }
  const payload = {
    classId: classId.value,
    date: date.value,
    entries: marked.map((r) => ({ learnerId: r.learnerId, status: r.status, baseUpdatedAt: r.updatedAt ?? undefined })),
  };
  saving.value = true;
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) throw { offline: true };
    const res = await api<any>('/attendance/register', { method: 'PUT', body: payload });
    const conflicts = res?.conflicts?.length ?? 0;
    info.value = `Saved ${marked.length} marks.`;
    if (conflicts) info.value += ` ${conflicts} row(s) had changed on the server and were not saved. Reload to see them.`;
    await load();
  } catch (e: any) {
    if (e?.offline || !e?.response) {
      await sync.queue({
        clientId: newId(),
        kind: 'attendance',
        payload,
        label: `Register for ${className.value || 'class'}, ${shortDate(date.value)}`,
      });
      info.value = 'No connection. The register is saved on this device and will be sent when you are back online.';
    } else {
      error.value = errorMessage(e);
    }
  } finally {
    saving.value = false;
  }
}

// Count of each status in the open register, for the summary tiles.
const counts = computed(() => {
  const c: Record<string, number> = { present: 0, absent: 0, late: 0, excused: 0, unmarked: 0 };
  for (const r of rows.value) {
    if (r.status) c[r.status] = (c[r.status] ?? 0) + 1;
    else c.unmarked += 1;
  }
  return c;
});
const countTiles = [
  { key: 'present', label: 'Present', icon: 'mdi-check-circle', tone: theme.colors.success },
  { key: 'absent', label: 'Absent', icon: 'mdi-close-circle', tone: theme.colors.error },
  { key: 'late', label: 'Late', icon: 'mdi-clock-alert', tone: theme.colors.warning },
  { key: 'excused', label: 'Excused', icon: 'mdi-information', tone: theme.colors.info },
  { key: 'unmarked', label: 'Not marked', icon: 'mdi-help-circle-outline', tone: theme.extra.muted },
];

watch([classId, date], load);

onMounted(async () => {
  if (!auth.can('attendance.view')) return;
  try {
    classes.value = await api('/school/classes');
  } catch (e) {
    error.value = errorMessage(e);
  }
});
</script>

<template>
  <Gate perm="attendance.view">
    <h1 class="text-h5 mb-4">Attendance</h1>
    <v-card class="pa-4 mb-4">
      <div class="d-flex flex-wrap ga-3 align-center xule-filterbar">
        <v-select v-model="classId" :items="classItems" label="Class" hide-details style="min-width: 200px" />
        <v-text-field v-model="date" type="date" label="Date" :max="maxDate" hide-details style="min-width: 180px" />
        <v-btn
          variant="tonal"
          :disabled="!rows.length || !auth.can('attendance.edit')"
          @click="markAllPresent"
        >
          Mark all present
        </v-btn>
        <v-spacer />
        <v-btn
          color="primary"
          :loading="saving"
          :disabled="!rows.length || !auth.can('attendance.edit')"
          @click="save"
        >
          Save register
        </v-btn>
      </div>
    </v-card>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <div v-if="rows.length" class="xule-stat-row mb-4" style="--xule-stat-min: 150px">
      <div v-for="t in countTiles" :key="t.key" class="xule-stat" :style="{ '--xule-stat-tone': t.tone }">
        <div class="xule-icon-tile" aria-hidden="true"><v-icon :icon="t.icon" color="white" /></div>
        <div>
          <div class="xule-stat-label">{{ t.label }}</div>
          <div class="xule-stat-value">{{ counts[t.key] }}</div>
        </div>
      </div>
    </div>
    <v-card v-if="classId">
      <v-card-title class="text-subtitle-1">{{ className }} · {{ shortDate(date) }}</v-card-title>
      <v-table density="compact" class="xule-table">
        <thead>
          <tr>
            <th>Admission no.</th>
            <th>Name</th>
            <th>Mark</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.learnerId">
            <td>{{ r.admissionNo }}</td>
            <td>{{ r.name }}</td>
            <td>
              <v-btn-group density="compact" divided variant="outlined">
                <v-btn
                  v-for="o in options"
                  :key="o.value"
                  size="small"
                  :color="r.status === o.value ? o.color : undefined"
                  :variant="r.status === o.value ? 'flat' : 'outlined'"
                  :disabled="!auth.can('attendance.edit')"
                  :aria-pressed="r.status === o.value"
                  @click="r.status = r.status === o.value ? null : o.value"
                >
                  {{ o.label }}
                </v-btn>
              </v-btn-group>
            </td>
          </tr>
          <tr v-if="!loading && !rows.length">
            <td colspan="3" class="text-medium-emphasis">Choose a class to see its learners.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>
  </Gate>
</template>
