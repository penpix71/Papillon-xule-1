<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const classes = ref<any[]>([]);
const areas = ref<any[]>([]);
const terms = ref<any[]>([]);
const rows = ref<any[]>([]);
const classId = ref<string | null>(null);
const areaId = ref<string | null>(null);
const error = ref('');
const dialog = ref(false);
const busy = ref(false);
const form = reactive({ classId: '', learningAreaId: '', title: '', kind: 'test', maxScore: 100, weight: 100 });

const classItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));
const areaItems = computed(() => areas.value.map((a) => ({ title: `${a.name} (${a.code})`, value: a.id })));
const kinds = [
  { title: 'Test', value: 'test' },
  { title: 'Exam', value: 'exam' },
  { title: 'Project', value: 'project' },
  { title: 'CAT', value: 'cat' },
];

async function load() {
  error.value = '';
  try {
    rows.value = await api('/assessments', {
      query: { classId: classId.value ?? undefined, learningAreaId: areaId.value ?? undefined },
    });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function create() {
  error.value = '';
  busy.value = true;
  try {
    const current = terms.value.find((t) => t.isCurrent);
    const created = await api('/assessments', {
      method: 'POST',
      body: {
        classId: form.classId,
        learningAreaId: form.learningAreaId,
        termId: current?.id,
        title: form.title.trim(),
        kind: form.kind,
        maxScore: Number(form.maxScore),
        weight: Number(form.weight),
      },
    });
    dialog.value = false;
    await navigateTo(`/marks/${created.id}`);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

watch([classId, areaId], load);

onMounted(async () => {
  if (!auth.can('marks.view')) return;
  try {
    [classes.value, areas.value, terms.value] = await Promise.all([
      api('/school/classes'),
      api('/school/learning-areas'),
      api('/school/terms'),
    ]);
  } catch (e) {
    error.value = errorMessage(e);
  }
  await load();
});
</script>

<template>
  <Gate perm="marks.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Marks</h1>
      <v-btn v-if="auth.can('marks.setup')" color="primary" prepend-icon="mdi-plus" @click="dialog = true">
        New assessment
      </v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-card>
      <v-card-text class="d-flex flex-wrap ga-3">
        <v-select v-model="classId" :items="classItems" label="Class" clearable hide-details style="min-width: 200px" />
        <v-select v-model="areaId" :items="areaItems" label="Learning area" clearable hide-details style="min-width: 240px" />
      </v-card-text>
      <v-table>
        <thead>
          <tr>
            <th>Title</th>
            <th>Kind</th>
            <th>Out of</th>
            <th>Weight</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in rows" :key="a.id">
            <td>{{ a.title }}</td>
            <td class="text-capitalize">{{ a.kind }}</td>
            <td>{{ a.maxScore }}</td>
            <td>{{ a.weight }}%</td>
            <td><v-chip size="small" :color="a.status === 'locked' ? 'success' : a.status === 'moderated' ? 'info' : 'warning'" variant="tonal">{{ a.status }}</v-chip></td>
            <td class="text-right"><v-btn variant="text" size="small" :to="`/marks/${a.id}`">Open</v-btn></td>
          </tr>
          <tr v-if="!rows.length">
            <td colspan="6" class="text-medium-emphasis">No assessments yet.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="dialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">New assessment</div>
        <v-select v-model="form.classId" :items="classItems" label="Class" />
        <v-select v-model="form.learningAreaId" :items="areaItems" label="Learning area" />
        <v-text-field v-model="form.title" label="Title" />
        <v-row>
          <v-col cols="12" sm="4"><v-select v-model="form.kind" :items="kinds" label="Kind" /></v-col>
          <v-col cols="6" sm="4"><v-text-field v-model="form.maxScore" label="Out of" type="number" /></v-col>
          <v-col cols="6" sm="4"><v-text-field v-model="form.weight" label="Weight %" type="number" /></v-col>
        </v-row>
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="dialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" @click="create">Create</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
