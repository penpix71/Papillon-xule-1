<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();
const classes = ref<any[]>([]);
const rows = ref<any[]>([]);
const total = ref(0);
const q = ref('');
const classId = ref<string | null>(null);
const status = ref('active');
const page = ref(1);
const pageSize = 25;
const loading = ref(false);
const error = ref('');

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));
const classItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));
const statusItems = [
  { title: 'Active', value: 'active' },
  { title: 'Transferred', value: 'transferred' },
  { title: 'Left', value: 'left' },
  { title: 'Graduated', value: 'graduated' },
  { title: 'All', value: '' },
];

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await api<any>('/learners', {
      query: { q: q.value, classId: classId.value ?? undefined, status: status.value, page: page.value, pageSize },
    });
    rows.value = res.items;
    total.value = res.total;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}

// Colour for each learner status chip. Other statuses use the default chip colour.
function statusColor(s: string) {
  const colors: Record<string, string> = { active: 'success', transferred: 'info', left: 'warning', graduated: 'primary' };
  return colors[s];
}

let timer: ReturnType<typeof setTimeout> | undefined;
watch(q, () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    page.value = 1;
    load();
  }, 300);
});
watch([classId, status], () => {
  page.value = 1;
  load();
});
watch(page, load);

async function exportCsv() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/learners/export.csv', { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, 'learners.csv');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

onMounted(async () => {
  if (!auth.can('learners.view')) return;
  try {
    classes.value = await api('/school/classes');
  } catch (e) {
    error.value = errorMessage(e);
  }
  await load();
});
</script>

<template>
  <Gate perm="learners.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Learners</h1>
      <v-btn v-if="auth.can('learners.save')" variant="outlined" prepend-icon="mdi-download" :disabled="billing.frozen" @click="exportCsv">
        Export CSV
      </v-btn>
      <v-btn v-if="auth.can('learners.edit')" color="primary" prepend-icon="mdi-plus" to="/learners/new">
        Enrol learner
      </v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <div class="xule-stat-row mb-4">
      <div class="xule-stat">
        <div class="xule-icon-tile" aria-hidden="true"><v-icon icon="mdi-account-group" color="white" /></div>
        <div>
          <div class="xule-stat-label">Matching learners</div>
          <div class="xule-stat-value">{{ total }}</div>
        </div>
      </div>
      <div class="xule-stat" style="--xule-stat-tone: var(--xule-accent)">
        <div class="xule-icon-tile" aria-hidden="true"><v-icon icon="mdi-view-list" color="white" /></div>
        <div>
          <div class="xule-stat-label">Shown on this page</div>
          <div class="xule-stat-value">{{ rows.length }}</div>
        </div>
      </div>
    </div>
    <v-card>
      <v-card-text class="d-flex flex-wrap ga-3 xule-filterbar">
        <v-text-field
          v-model="q"
          label="Search name or admission number"
          prepend-inner-icon="mdi-magnify"
          clearable
          hide-details
          style="min-width: 240px; flex: 2"
        />
        <v-select v-model="classId" :items="classItems" label="Class" clearable hide-details style="min-width: 180px" />
        <v-select v-model="status" :items="statusItems" label="Status" hide-details style="min-width: 160px" />
      </v-card-text>
      <v-table class="xule-table">
        <thead>
          <tr>
            <th>Admission no.</th>
            <th>Name</th>
            <th>Class</th>
            <th>Boarding</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="l in rows" :key="l.id">
            <td>{{ l.admissionNo }}</td>
            <td>{{ l.lastName }} {{ l.firstName }}</td>
            <td>{{ l.className ?? '—' }}</td>
            <td>{{ l.boarding ? 'Boarding' : 'Day' }}</td>
            <td>
              <v-chip size="small" variant="tonal" :color="statusColor(l.status)" class="text-capitalize">{{ l.status }}</v-chip>
            </td>
            <td class="text-right">
              <v-btn color="primary" variant="flat" size="small" :to="`/learners/${l.id}`">Open</v-btn>
            </td>
          </tr>
          <tr v-if="!loading && !rows.length">
            <td colspan="6" class="text-medium-emphasis">No learners match these filters.</td>
          </tr>
        </tbody>
      </v-table>
      <div class="d-flex justify-center pa-3">
        <v-pagination v-model="page" :length="pageCount" :total-visible="5" />
      </div>
    </v-card>
  </Gate>
</template>
