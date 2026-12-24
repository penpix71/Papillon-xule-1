<script setup lang="ts">
// Lesson plans. A teacher writes a plan for one class, subject and week, and submits it. The DOS or head teacher
// approves it or returns it with a reason. Only the author changes a draft. The buttons here follow the same rules
// the server enforces; the server still checks every request.
interface PlanForm {
  classId: string;
  learningAreaId: string;
  week: number;
  date: string;
  topic: string;
  objectives: string;
  activities: string;
  resources: string;
}

const api = useApi();
const auth = useAuthStore();

const STATUS_ITEMS = [
  { title: 'All statuses', value: null },
  { title: 'Draft', value: 'draft' },
  { title: 'Waiting for approval', value: 'submitted' },
  { title: 'Approved', value: 'approved' },
  { title: 'Returned', value: 'returned' },
];
const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Waiting for approval',
  approved: 'Approved',
  returned: 'Returned',
};
const STATUS_COLOR: Record<string, string> = { draft: 'grey', submitted: 'info', approved: 'success', returned: 'warning' };
const WEEK_ITEMS = [{ title: 'All weeks', value: null }, ...Array.from({ length: 14 }, (_, i) => ({ title: `Week ${i + 1}`, value: i + 1 }))];
const roleItems = ROLE_ITEMS;

const terms = ref<any[]>([]);
const classes = ref<any[]>([]);
const areas = ref<any[]>([]);
const plans = ref<any[]>([]);
const termId = ref<string | null>(null);
const classId = ref<string | null>(null);
const status = ref<string | null>(null);
const week = ref<number | null>(null);
const error = ref('');
const info = ref('');
const loading = ref(false);

const termItems = computed(() => terms.value.map((t) => ({ title: `${t.name}${t.isCurrent ? ' (current)' : ''}`, value: t.id })));
const classItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));
const areaItems = computed(() => areas.value.map((a) => ({ title: a.name, value: a.id })));
const termRange = computed(() => {
  const t = terms.value.find((x) => x.id === termId.value);
  return t ? { name: t.name, startsOn: String(t.startsOn), endsOn: String(t.endsOn) } : null;
});

async function loadPlans() {
  if (!termId.value) return;
  loading.value = true;
  error.value = '';
  try {
    plans.value = await api<any[]>('/lessons/plans', {
      query: { termId: termId.value, classId: classId.value ?? undefined, status: status.value ?? undefined, week: week.value ?? undefined },
    });
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}

watch([termId, classId, status, week], loadPlans);

// ---- form: new plan or change a draft ----

const formDialog = ref(false);
const formBusy = ref(false);
const formError = ref('');
const editingId = ref<string | null>(null);
const form = reactive<PlanForm>({ classId: '', learningAreaId: '', week: 1, date: todayIso(), topic: '', objectives: '', activities: '', resources: '' });

const dateInTerm = computed(() => !termRange.value || (form.date >= termRange.value.startsOn && form.date <= termRange.value.endsOn));
const formValid = computed(() => !!form.classId && !!form.learningAreaId && form.topic.trim().length >= 3 && !!form.date && dateInTerm.value);

function openNew() {
  editingId.value = null;
  Object.assign(form, {
    classId: classId.value ?? '',
    learningAreaId: '',
    week: week.value ?? 1,
    date: todayIso(),
    topic: '',
    objectives: '',
    activities: '',
    resources: '',
  });
  formError.value = '';
  formDialog.value = true;
}

function openEdit(p: any) {
  editingId.value = p.id;
  Object.assign(form, {
    classId: p.classId,
    learningAreaId: p.learningAreaId,
    week: p.week,
    date: String(p.date),
    topic: p.topic,
    objectives: p.objectives ?? '',
    activities: p.activities ?? '',
    resources: p.resources ?? '',
  });
  formError.value = '';
  formDialog.value = true;
}

async function savePlan() {
  formError.value = '';
  formBusy.value = true;
  const body = {
    classId: form.classId,
    learningAreaId: form.learningAreaId,
    week: form.week,
    date: form.date,
    topic: form.topic.trim(),
    objectives: form.objectives.trim() || null,
    activities: form.activities.trim() || null,
    resources: form.resources.trim() || null,
  };
  try {
    if (editingId.value) {
      const row = await api<any>(`/lessons/plans/${editingId.value}`, { method: 'PATCH', body });
      detail.value = row;
    } else {
      await api('/lessons/plans', { method: 'POST', body: { termId: termId.value, ...body } });
    }
    formDialog.value = false;
    info.value = 'Lesson plan saved as a draft.';
    await loadPlans();
  } catch (e) {
    formError.value = errorMessage(e);
  } finally {
    formBusy.value = false;
  }
}

// ---- detail and actions ----

const detail = ref<any | null>(null);
const detailDialog = ref(false);
const actionBusy = ref(false);
const actionError = ref('');

const isAuthor = computed(() => !!detail.value && detail.value.teacherId === auth.userId);
const canChangeDraft = computed(() => isAuthor.value && detail.value?.status === 'draft' && auth.can('lessons.edit'));
const canReopen = computed(() => isAuthor.value && detail.value?.status === 'returned' && auth.can('lessons.edit'));
const canDecide = computed(() => !!detail.value && detail.value.status === 'submitted' && !isAuthor.value && auth.can('lessons.approve'));

function openDetail(p: any) {
  detail.value = p;
  actionError.value = '';
  detailDialog.value = true;
}

// Runs one action, shows its error, and puts the plan the server sends back on screen.
async function act(fn: () => Promise<any>, done?: string) {
  actionError.value = '';
  actionBusy.value = true;
  try {
    const row = await fn();
    if (row && row.id) detail.value = row;
    if (done) info.value = done;
    await loadPlans();
    return true;
  } catch (e) {
    actionError.value = errorMessage(e);
    return false;
  } finally {
    actionBusy.value = false;
  }
}

const submitPlan = () => act(() => api(`/lessons/plans/${detail.value.id}/submit`, { method: 'POST' }), 'Plan sent for approval.');
const reopenPlan = () => act(() => api(`/lessons/plans/${detail.value.id}/reopen`, { method: 'POST' }), 'Plan reopened as a draft.');
const approvePlan = () => act(() => api(`/lessons/plans/${detail.value.id}/approve`, { method: 'POST' }), 'Plan approved.');

async function deletePlan() {
  const id = detail.value.id;
  actionError.value = '';
  actionBusy.value = true;
  try {
    await api(`/lessons/plans/${id}`, { method: 'DELETE' });
    detailDialog.value = false;
    info.value = 'Draft deleted.';
    await loadPlans();
  } catch (e) {
    actionError.value = errorMessage(e);
  } finally {
    actionBusy.value = false;
  }
}

const returnDialog = ref(false);
const returnReason = ref('');
async function returnPlan() {
  const ok = await act(() => api(`/lessons/plans/${detail.value.id}/return`, { method: 'POST', body: { reason: returnReason.value.trim() } }), 'Plan returned to its author.');
  if (ok) {
    returnDialog.value = false;
    returnReason.value = '';
  }
}

async function printPlan() {
  actionError.value = '';
  try {
    const blob = await apiRequest<Blob>(`/lessons/plans/${detail.value.id}/print`, { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, `lesson-plan-${detail.value.week}-${detail.value.subject.replace(/\W+/g, '-')}.pdf`);
  } catch (e) {
    actionError.value = errorMessage(e);
  }
}

const shareDialog = ref(false);
const shareBusy = ref(false);
const shareError = ref('');
const share = reactive({ toRoles: [] as string[], title: '' });

function openShare() {
  share.title = detail.value ? `${detail.value.subject} · ${detail.value.className} · Week ${detail.value.week}` : '';
  share.toRoles = [];
  shareError.value = '';
  shareDialog.value = true;
}

async function sendShare() {
  shareError.value = '';
  shareBusy.value = true;
  try {
    await api(`/lessons/plans/${detail.value.id}/share`, { method: 'POST', body: { toRoles: share.toRoles, title: share.title.trim() } });
    shareDialog.value = false;
    info.value = 'Shared to the inbox of those roles.';
  } catch (e) {
    shareError.value = errorMessage(e);
  } finally {
    shareBusy.value = false;
  }
}

async function saveCsv() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/lessons/export.csv', {
      token: auth.token,
      responseType: 'blob',
      query: { termId: termId.value ?? undefined, classId: classId.value ?? undefined },
    });
    downloadBlob(blob, 'lesson-plans.csv');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

onMounted(async () => {
  if (!auth.can('lessons.view')) return;
  try {
    const [t, c, a] = await Promise.all([api<any[]>('/school/terms'), api<any[]>('/school/classes'), api<any[]>('/school/learning-areas')]);
    terms.value = t;
    classes.value = c;
    areas.value = a;
    termId.value = t.find((x: any) => x.isCurrent)?.id ?? t[0]?.id ?? null;
  } catch (e) {
    error.value = errorMessage(e);
  }
});
</script>

<template>
  <Gate perm="lessons.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Lesson plans</h1>
      <v-btn v-if="auth.can('lessons.save')" variant="outlined" prepend-icon="mdi-content-save" @click="saveCsv">Save CSV</v-btn>
      <v-btn v-if="auth.can('lessons.edit')" color="primary" prepend-icon="mdi-plus" @click="openNew">New plan</v-btn>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3" closable @click:close="info = ''">{{ info }}</v-alert>

    <v-card class="pa-4 mb-4">
      <div class="d-flex flex-wrap ga-3">
        <v-select v-model="termId" :items="termItems" label="Term" hide-details style="min-width: 200px" />
        <v-select v-model="classId" :items="classItems" label="Class" clearable hide-details style="min-width: 180px" />
        <v-select v-model="status" :items="STATUS_ITEMS" label="Status" hide-details style="min-width: 200px" />
        <v-select v-model="week" :items="WEEK_ITEMS" label="Week" hide-details style="min-width: 150px" />
      </div>
    </v-card>

    <!-- Wide screens: a table. Phones: one card per plan. -->
    <v-card class="d-none d-md-block">
      <v-table>
        <thead>
          <tr>
            <th>Week</th>
            <th>Date</th>
            <th>Class</th>
            <th>Subject</th>
            <th>Topic</th>
            <th>Teacher</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in plans" :key="p.id" style="cursor: pointer" @click="openDetail(p)">
            <td>{{ p.week }}</td>
            <td>{{ shortDate(p.date) }}</td>
            <td>{{ p.className }}</td>
            <td>{{ p.subject }}</td>
            <td>{{ p.topic }}</td>
            <td>{{ p.teacherName }}</td>
            <td><v-chip size="small" :color="STATUS_COLOR[p.status]" variant="tonal">{{ STATUS_LABEL[p.status] }}</v-chip></td>
          </tr>
          <tr v-if="!plans.length && !loading">
            <td colspan="7" class="text-medium-emphasis">No lesson plans for these filters.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <div class="d-md-none">
      <v-card v-for="p in plans" :key="p.id" class="mb-3" @click="openDetail(p)">
        <v-card-item>
          <v-card-title class="text-subtitle-1 text-wrap">{{ p.topic }}</v-card-title>
          <v-card-subtitle class="text-wrap">{{ p.subject }} · {{ p.className }} · Week {{ p.week }} · {{ shortDate(p.date) }}</v-card-subtitle>
        </v-card-item>
        <v-card-text class="d-flex flex-wrap align-center ga-2">
          <v-chip size="small" :color="STATUS_COLOR[p.status]" variant="tonal">{{ STATUS_LABEL[p.status] }}</v-chip>
          <span class="text-body-2 text-medium-emphasis">{{ p.teacherName }}</span>
        </v-card-text>
      </v-card>
      <p v-if="!plans.length && !loading" class="text-medium-emphasis">No lesson plans for these filters.</p>
    </div>

    <!-- New plan, or a change to a draft. -->
    <v-dialog v-model="formDialog" max-width="640">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">{{ editingId ? 'Change draft' : 'New lesson plan' }}</div>
        <v-alert v-if="formError" type="error" variant="tonal" class="mb-3">{{ formError }}</v-alert>
        <v-row dense>
          <v-col cols="12" sm="6"><v-select v-model="form.classId" :items="classItems" label="Class" /></v-col>
          <v-col cols="12" sm="6"><v-select v-model="form.learningAreaId" :items="areaItems" label="Subject" /></v-col>
          <v-col cols="12" sm="4"><v-select v-model="form.week" :items="WEEK_ITEMS.slice(1)" label="Week" /></v-col>
          <v-col cols="12" sm="8">
            <v-text-field
              v-model="form.date"
              type="date"
              label="Lesson date"
              :error="!dateInTerm"
              :hint="termRange && !dateInTerm ? `Must fall inside ${termRange.name}` : ''"
              persistent-hint
            />
          </v-col>
          <v-col cols="12"><v-text-field v-model="form.topic" label="Topic" counter="200" maxlength="200" /></v-col>
          <v-col cols="12"><v-textarea v-model="form.objectives" label="Objectives" rows="2" auto-grow /></v-col>
          <v-col cols="12"><v-textarea v-model="form.activities" label="Activities" rows="3" auto-grow /></v-col>
          <v-col cols="12"><v-textarea v-model="form.resources" label="Resources" rows="2" auto-grow /></v-col>
        </v-row>
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="formDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="formBusy" :disabled="!formValid" @click="savePlan">Save draft</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- One plan, with the actions its status and its author allow. -->
    <v-dialog v-model="detailDialog" max-width="680" scrollable>
      <v-card v-if="detail" class="pa-4">
        <div class="d-flex flex-wrap align-center ga-2 mb-2">
          <div class="text-h6 mr-auto">{{ detail.topic }}</div>
          <v-chip size="small" :color="STATUS_COLOR[detail.status]" variant="tonal">{{ STATUS_LABEL[detail.status] }}</v-chip>
        </div>
        <div class="text-body-2 text-medium-emphasis mb-3">
          {{ detail.subject }} · {{ detail.className }} · Week {{ detail.week }} · {{ shortDate(detail.date) }} · {{ detail.teacherName }}
        </div>
        <v-alert v-if="detail.status === 'returned' && detail.returnReason" type="warning" variant="tonal" class="mb-3">
          Returned: {{ detail.returnReason }}
        </v-alert>
        <v-alert v-if="actionError" type="error" variant="tonal" class="mb-3">{{ actionError }}</v-alert>

        <div v-if="detail.objectives" class="mb-3">
          <div class="text-subtitle-2">Objectives</div>
          <div class="text-body-2" style="white-space: pre-line">{{ detail.objectives }}</div>
        </div>
        <div v-if="detail.activities" class="mb-3">
          <div class="text-subtitle-2">Activities</div>
          <div class="text-body-2" style="white-space: pre-line">{{ detail.activities }}</div>
        </div>
        <div v-if="detail.resources" class="mb-3">
          <div class="text-subtitle-2">Resources</div>
          <div class="text-body-2" style="white-space: pre-line">{{ detail.resources }}</div>
        </div>
        <div v-if="detail.status === 'approved' && detail.decidedByName" class="text-caption text-medium-emphasis mb-2">
          Approved by {{ detail.decidedByName }}
        </div>

        <div class="d-flex flex-wrap ga-2 mt-3">
          <v-btn v-if="canChangeDraft" variant="outlined" prepend-icon="mdi-pencil" @click="openEdit(detail)">Change draft</v-btn>
          <v-btn v-if="canChangeDraft" color="primary" :loading="actionBusy" prepend-icon="mdi-send" @click="submitPlan">Send for approval</v-btn>
          <v-btn v-if="canReopen" color="primary" :loading="actionBusy" prepend-icon="mdi-restore" @click="reopenPlan">Reopen as draft</v-btn>
          <v-btn v-if="canDecide" color="success" :loading="actionBusy" prepend-icon="mdi-check" @click="approvePlan">Approve</v-btn>
          <v-btn v-if="canDecide" color="warning" variant="outlined" prepend-icon="mdi-keyboard-return" @click="returnDialog = true">Return</v-btn>
          <v-btn v-if="auth.can('lessons.print')" variant="outlined" prepend-icon="mdi-file-pdf-box" @click="printPlan">Print</v-btn>
          <v-btn v-if="auth.can('lessons.share')" variant="outlined" prepend-icon="mdi-share-variant" @click="openShare">Share</v-btn>
          <v-btn v-if="canChangeDraft" color="error" variant="text" :loading="actionBusy" prepend-icon="mdi-delete-outline" @click="deletePlan">Delete draft</v-btn>
        </div>
        <div class="d-flex justify-end mt-3">
          <v-btn variant="text" @click="detailDialog = false">Close</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- A return needs a reason, so the author knows what to change. -->
    <v-dialog v-model="returnDialog" max-width="480">
      <v-card class="pa-4">
        <div class="text-h6 mb-2">Return this plan</div>
        <v-alert v-if="actionError" type="error" variant="tonal" class="mb-3">{{ actionError }}</v-alert>
        <v-textarea v-model="returnReason" label="Reason for the author" rows="3" auto-grow counter="500" maxlength="500" hint="Say what to change." persistent-hint />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="returnDialog = false">Cancel</v-btn>
          <v-btn color="warning" :loading="actionBusy" :disabled="returnReason.trim().length < 3" @click="returnPlan">Return plan</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="shareDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">Share this plan</div>
        <p class="text-body-2 text-medium-emphasis mb-3">Recipients see it in their inbox. They do not get access to this page.</p>
        <v-alert v-if="shareError" type="error" variant="tonal" class="mb-3">{{ shareError }}</v-alert>
        <v-select v-model="share.toRoles" :items="roleItems" label="Share with" multiple chips closable-chips />
        <v-text-field v-model="share.title" label="Title" />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="shareBusy" :disabled="!share.toRoles.length || share.title.trim().length < 3" @click="sendShare">Share</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
