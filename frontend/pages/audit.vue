<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const rows = ref<any[]>([]);
const table = ref('');
const error = ref('');

const tables = ['', 'learners', 'attendance_records', 'assessments', 'marks', 'report_cards', 'payments', 'invoices', 'expenses', 'applications', 'messages', 'role_grants'];

async function load() {
  error.value = '';
  try {
    rows.value = await api('/audit', { query: { table: table.value || undefined, limit: 200 } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function short(v: unknown) {
  if (v === null || v === undefined) return '—';
  const s = JSON.stringify(v);
  return s.length > 140 ? `${s.slice(0, 140)}…` : s;
}

watch(table, load);
onMounted(() => {
  if (auth.can('audit.view')) load();
});
</script>

<template>
  <Gate perm="audit.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Audit log</h1>
      <v-select v-model="table" :items="tables.map((t) => ({ title: t || 'All tables', value: t }))" label="Table" hide-details style="min-width: 220px" />
    </div>
    <div class="text-body-2 text-medium-emphasis mb-3">
      Every create, change, approval and view of sensitive records is listed here. Nobody can edit or delete these rows.
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-card>
      <v-table density="compact">
        <thead>
          <tr>
            <th>When</th>
            <th>Action</th>
            <th>Table</th>
            <th>Record</th>
            <th>Before</th>
            <th>After</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.id">
            <td>{{ shortDate(r.createdAt) }}</td>
            <td>{{ r.action }}</td>
            <td>{{ r.tableName }}</td>
            <td class="text-caption">{{ r.recordId ?? '—' }}</td>
            <td class="text-caption">{{ short(r.oldValue) }}</td>
            <td class="text-caption">{{ short(r.newValue) }}</td>
          </tr>
          <tr v-if="!rows.length">
            <td colspan="6" class="text-medium-emphasis">No entries.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>
  </Gate>
</template>
