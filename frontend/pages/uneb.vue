<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();

interface Exam {
  level: string;
  label: string;
  classLevel: string;
  curriculum: string;
}

const exams = ref<Exam[]>([]);
const years = ref<any[]>([]);
const classes = ref<any[]>([]);
const areas = ref<any[]>([]);
const batches = ref<any[]>([]);
const batch = ref<any | null>(null);
const pupils = ref<any[]>([]);
const error = ref('');
const info = ref('');
const busy = ref(false);

const createOpen = ref(false);
const create = reactive({ yearId: '', examLevel: 'UCE' });
const addOpen = ref(false);
const add = reactive({ learnerId: '', indexNumber: '', reason: '' });
const editOpen = ref(false);
const edit = reactive({ id: '', name: '', indexNumber: '', subjectIds: [] as string[], reason: '' });
const submitOpen = ref(false);
const submitForm = reactive({ submissionRef: '' });

// Once a batch is submitted only the head teacher can change it, and each change needs a reason.
const locked = computed(() => batch.value?.status === 'submitted');
const isHead = computed(() => auth.hasRole('head_teacher'));
const canChange = computed(() => auth.can('uneb.edit') && (!locked.value || isHead.value));
const reasonRules = [(v: string) => (v ?? '').trim().length >= 5 || 'Give a reason (at least 5 characters)'];

const examItems = computed(() => exams.value.map((e) => ({ title: e.label, value: e.level })));
const yearItems = computed(() => years.value.map((y) => ({ title: y.name, value: y.id })));
const learnerItems = computed(() =>
  pupils.value
    .filter((l) => l.status === 'active')
    .map((l) => ({ title: `${l.lastName} ${l.firstName} · ${l.admissionNo}`, value: l.id })),
);
const subjectItems = computed(() =>
  batch.value
    ? areas.value
        .filter((a) => a.curriculum === batch.value.curriculum)
        .map((a) => ({ title: `${a.code} · ${a.name}`, value: a.id }))
    : [],
);

async function learnersAtLevel(level: string) {
  if (!auth.can('learners.view')) return [];
  const ids = classes.value.filter((c) => c.level === level).map((c) => c.id);
  const pages = await Promise.all(ids.map((classId) => api<any>('/learners', { query: { classId, pageSize: 200 } })));
  return pages.flatMap((p) => p.items);
}

async function loadAll() {
  error.value = '';
  try {
    const [ex, ys, cs, ar, bs] = await Promise.all([
      api<Exam[]>('/uneb/exams'),
      api<any[]>('/school/years'),
      api<any[]>('/school/classes'),
      api<any[]>('/school/learning-areas'),
      api<any[]>('/uneb/batches'),
    ]);
    exams.value = ex;
    years.value = ys;
    classes.value = cs;
    areas.value = ar;
    batches.value = bs;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function open(id: string) {
  error.value = '';
  info.value = '';
  try {
    batch.value = await api(`/uneb/batches/${id}`);
    pupils.value = await learnersAtLevel(batch.value.classLevel);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function refresh(id: string) {
  await loadAll();
  await open(id);
}

async function createBatch() {
  busy.value = true;
  error.value = '';
  try {
    const b = await api('/uneb/batches', { method: 'POST', body: { yearId: create.yearId, examLevel: create.examLevel } });
    createOpen.value = false;
    info.value = 'Batch opened in draft.';
    await refresh(b.id);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

function openCreate() {
  Object.assign(create, { yearId: '', examLevel: 'UCE' });
  createOpen.value = true;
}

function openSubmit() {
  submitForm.submissionRef = '';
  submitOpen.value = true;
}

function openAdd() {
  Object.assign(add, { learnerId: '', indexNumber: '', reason: '' });
  addOpen.value = true;
}

async function addCandidate() {
  if (!batch.value) return;
  busy.value = true;
  error.value = '';
  try {
    await api(`/uneb/batches/${batch.value.id}/candidates`, {
      method: 'POST',
      body: {
        learnerId: add.learnerId,
        indexNumber: add.indexNumber.trim() || undefined,
        reason: locked.value ? add.reason.trim() : undefined,
      },
    });
    addOpen.value = false;
    info.value = 'Candidate added.';
    await refresh(batch.value.id);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

function openEdit(c: any) {
  Object.assign(edit, {
    id: c.id,
    name: `${c.lastName} ${c.firstName}`,
    indexNumber: c.indexNumber ?? '',
    subjectIds: c.subjects.map((s: any) => s.learningAreaId),
    reason: '',
  });
  editOpen.value = true;
}

async function saveEdit() {
  if (!batch.value) return;
  busy.value = true;
  error.value = '';
  const reason = locked.value ? edit.reason.trim() : undefined;
  try {
    await api(`/uneb/candidates/${edit.id}`, { method: 'PATCH', body: { indexNumber: edit.indexNumber.trim(), reason } });
    await api(`/uneb/candidates/${edit.id}/subjects`, { method: 'PUT', body: { learningAreaIds: edit.subjectIds, reason } });
    editOpen.value = false;
    info.value = 'Candidate saved.';
    await refresh(batch.value.id);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function removeCandidate(c: any) {
  if (!batch.value) return;
  error.value = '';
  try {
    await api(`/uneb/candidates/${c.id}`, { method: 'DELETE' });
    info.value = 'Candidate removed.';
    await refresh(batch.value.id);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function submitBatch() {
  if (!batch.value) return;
  busy.value = true;
  error.value = '';
  try {
    await api(`/uneb/batches/${batch.value.id}/submit`, {
      method: 'POST',
      body: { submissionRef: submitForm.submissionRef.trim() || undefined },
    });
    submitOpen.value = false;
    info.value = 'Batch submitted to UNEB. It is now locked.';
    await refresh(batch.value.id);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function download(kind: 'pdf' | 'csv') {
  if (!batch.value) return;
  error.value = '';
  try {
    const blob = await apiRequest<Blob>(`/uneb/batches/${batch.value.id}/candidates.${kind}`, { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, `uneb-${batch.value.examLevel}-${batch.value.yearName}-candidates.${kind}`.replace(/\s+/g, '-'));
  } catch (e) {
    error.value = errorMessage(e);
  }
}

onMounted(async () => {
  if (!auth.can('uneb.view')) return;
  await loadAll();
});
</script>

<template>
  <Gate perm="uneb.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">UNEB candidates</h1>
      <v-btn v-if="auth.can('uneb.edit')" color="primary" prepend-icon="mdi-plus" @click="openCreate">
        Open exam batch
      </v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <v-card class="mb-4">
      <v-card-text>
        <div class="text-subtitle-2 mb-2">Exam batches</div>
        <v-table density="comfortable">
          <thead>
            <tr>
              <th>Exam</th>
              <th>Year</th>
              <th>Status</th>
              <th class="text-right">Candidates</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="b in batches" :key="b.id" :class="{ 'bg-surface-variant': batch?.id === b.id }">
              <td>{{ b.examLabel }}</td>
              <td>{{ b.yearName }}</td>
              <td class="text-capitalize">{{ b.status === 'submitted' ? 'Submitted' : 'Draft' }}</td>
              <td class="text-right">{{ b.candidateCount }}</td>
              <td class="text-right">
                <v-btn variant="text" size="small" color="primary" @click="open(b.id)">Open</v-btn>
              </td>
            </tr>
            <tr v-if="!batches.length">
              <td colspan="5" class="text-medium-emphasis">No exam batches yet.</td>
            </tr>
          </tbody>
        </v-table>
      </v-card-text>
    </v-card>

    <v-card v-if="batch">
      <v-card-text>
        <div class="d-flex flex-wrap align-center ga-2 mb-2">
          <div class="mr-auto">
            <div class="text-h6">{{ batch.examLabel }}</div>
            <div class="text-body-2 text-medium-emphasis">
              {{ batch.yearName }} · {{ batch.classLevel }} candidates ·
              <span v-if="locked">Submitted {{ shortDate(batch.submittedAt) }}<span v-if="batch.submissionRef"> · Ref {{ batch.submissionRef }}</span></span>
              <span v-else>Draft, not yet submitted</span>
            </div>
          </div>
          <v-btn v-if="canChange" variant="outlined" prepend-icon="mdi-account-plus" @click="openAdd">Add candidate</v-btn>
          <v-btn
            v-if="auth.can('uneb.submit') && !locked"
            color="primary"
            prepend-icon="mdi-send-check"
            @click="openSubmit"
          >
            Submit to UNEB
          </v-btn>
          <v-btn
            v-if="auth.can('uneb.print')"
            variant="outlined"
            prepend-icon="mdi-file-pdf-box"
            :disabled="billing.frozen"
            @click="download('pdf')"
          >
            PDF
          </v-btn>
          <v-btn v-if="auth.can('uneb.save')" variant="outlined" prepend-icon="mdi-file-delimited" :disabled="billing.frozen" @click="download('csv')">
            CSV
          </v-btn>
        </div>
        <v-alert v-if="billing.frozen" type="info" variant="tonal" class="mb-3">
          Printing and exports are paused until the school’s subscription balance is cleared.
        </v-alert>
        <v-alert v-if="locked && isHead" type="info" variant="tonal" class="mb-3">
          This batch is locked. Each change you make needs a reason and is recorded.
        </v-alert>
        <v-alert v-else-if="locked" type="info" variant="tonal" class="mb-3">
          This batch is locked. Only the head teacher can change it.
        </v-alert>

        <v-table density="comfortable">
          <thead>
            <tr>
              <th>Index no.</th>
              <th>Candidate</th>
              <th>Adm. no.</th>
              <th>Class</th>
              <th>Subjects</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in batch.candidates" :key="c.id">
              <td>{{ c.indexNumber ?? '—' }}</td>
              <td>{{ c.lastName }} {{ c.firstName }}</td>
              <td>{{ c.admissionNo }}</td>
              <td>{{ c.className ?? '—' }}</td>
              <td>
                <v-chip v-for="s in c.subjects" :key="s.learningAreaId" size="x-small" class="mr-1 mb-1" variant="tonal">{{ s.code }}</v-chip>
                <span v-if="!c.subjects.length" class="text-error text-body-2">None yet</span>
              </td>
              <td class="text-right text-no-wrap">
                <v-btn v-if="canChange" variant="text" size="small" color="primary" @click="openEdit(c)">Edit</v-btn>
                <v-btn v-if="canChange && !locked" variant="text" size="small" color="error" @click="removeCandidate(c)">Remove</v-btn>
              </td>
            </tr>
            <tr v-if="!batch.candidates.length">
              <td colspan="6" class="text-medium-emphasis">No candidates yet. Add the learners who sit this exam.</td>
            </tr>
          </tbody>
        </v-table>
      </v-card-text>
    </v-card>

    <v-dialog v-model="createOpen" max-width="480">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Open exam batch</div>
        <v-select v-model="create.yearId" :items="yearItems" label="Academic year" />
        <v-select v-model="create.examLevel" :items="examItems" label="Exam" />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="createOpen = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!create.yearId" @click="createBatch">Open batch</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="addOpen" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Add candidate</div>
        <v-select v-model="add.learnerId" :items="learnerItems" label="Learner" hint="Only active learners in the exam class are listed." persistent-hint />
        <v-text-field v-model="add.indexNumber" label="Index number (optional)" hint="Leave blank if UNEB has not issued it yet." persistent-hint />
        <v-textarea v-if="locked" v-model="add.reason" label="Reason for the change" :rules="reasonRules" rows="2" auto-grow />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="addOpen = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!add.learnerId" @click="addCandidate">Add</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="editOpen" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">{{ edit.name }}</div>
        <div class="text-body-2 text-medium-emphasis mb-3">Index number and subjects for this exam.</div>
        <v-text-field v-model="edit.indexNumber" label="Index number" hint="Clear the box to remove it." persistent-hint />
        <v-select v-model="edit.subjectIds" :items="subjectItems" label="Subjects" multiple chips closable-chips />
        <v-textarea v-if="locked" v-model="edit.reason" label="Reason for the change" :rules="reasonRules" rows="2" auto-grow />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="editOpen = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" @click="saveEdit">Save</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="submitOpen" max-width="480">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">Submit to UNEB</div>
        <div class="text-body-2 text-medium-emphasis mb-3">
          After submission the batch is locked. Only the head teacher can change it afterwards, with a reason.
        </div>
        <v-text-field v-model="submitForm.submissionRef" label="Submission reference (optional)" />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="submitOpen = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" @click="submitBatch">Submit and lock</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
