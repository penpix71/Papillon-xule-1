<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();

const error = ref('');
const info = ref('');
const saving = ref(false);
const dialogError = ref('');
const maxDate = todayIso();

const FILTER_ITEMS = [
  { title: 'In the sick bay now', value: 'open' },
  { title: 'Discharged', value: 'discharged' },
  { title: 'All visits', value: '' },
];
const OUTCOME_ITEMS = [
  { title: 'Returned to class', value: 'returned_to_class' },
  { title: 'Sent home', value: 'sent_home' },
  { title: 'Referred', value: 'referred' },
];
const SHARE_ROLES = ROLE_ITEMS;

const filter = ref<string>('open');
const from = ref(todayIso().slice(0, 8) + '01');
const to = ref(todayIso());
const visits = ref<any[]>([]);
const loading = ref(false);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    visits.value = await api<any[]>('/sickbay/visits', { query: { status: filter.value || undefined, from: from.value, to: to.value } });
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}

watch(filter, load);

// ---- new visit ----
const visitDialog = ref(false);
const learnerOptions = ref<{ title: string; value: string }[]>([]);
const visit = reactive({ learnerId: '', visitedOn: todayIso(), complaint: '', temperatureC: null as number | null, treatment: '' });

async function openVisit() {
  Object.assign(visit, { learnerId: '', visitedOn: todayIso(), complaint: '', temperatureC: null, treatment: '' });
  dialogError.value = '';
  visitDialog.value = true;
  try {
    const res = await api<any>('/learners', { query: { status: 'active', pageSize: 200 } });
    learnerOptions.value = res.items.map((l: any) => ({ title: `${l.firstName} ${l.lastName} (${l.admissionNo})`, value: l.id }));
  } catch (e) {
    dialogError.value = errorMessage(e);
  }
}

async function saveVisit() {
  saving.value = true;
  dialogError.value = '';
  // An empty temperature field is sent as absent, not as zero.
  const t = visit.temperatureC as number | string | null;
  const temperatureC = t === null || t === '' ? undefined : Number(t);
  try {
    await api('/sickbay/visits', {
      method: 'POST',
      body: {
        learnerId: visit.learnerId,
        visitedOn: visit.visitedOn,
        complaint: visit.complaint.trim(),
        temperatureC,
        treatment: visit.treatment.trim() || undefined,
      },
    });
    visitDialog.value = false;
    info.value = 'Visit recorded.';
    await load();
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

// ---- treatment ----
const editDialog = ref(false);
const editing = reactive({ id: '', treatment: '' });

function openEdit(v: any) {
  Object.assign(editing, { id: v.id, treatment: v.treatment ?? '' });
  dialogError.value = '';
  editDialog.value = true;
}

async function saveEdit() {
  saving.value = true;
  dialogError.value = '';
  try {
    await api(`/sickbay/visits/${editing.id}`, { method: 'PATCH', body: { treatment: editing.treatment.trim() } });
    editDialog.value = false;
    info.value = 'Treatment saved.';
    await load();
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

// ---- discharge ----
const dischargeDialog = ref(false);
const discharge = reactive({ id: '', learnerName: '', outcome: 'returned_to_class', dischargedOn: todayIso(), treatment: '' });

function openDischarge(v: any) {
  Object.assign(discharge, { id: v.id, learnerName: v.learnerName ?? '', outcome: 'returned_to_class', dischargedOn: todayIso(), treatment: '' });
  dialogError.value = '';
  dischargeDialog.value = true;
}

async function saveDischarge() {
  saving.value = true;
  dialogError.value = '';
  try {
    await api(`/sickbay/visits/${discharge.id}/discharge`, {
      method: 'POST',
      body: { outcome: discharge.outcome, dischargedOn: discharge.dischargedOn, treatment: discharge.treatment.trim() || undefined },
    });
    dischargeDialog.value = false;
    info.value = 'Learner discharged.';
    await load();
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

// ---- parents and roles ----
async function textParents(v: any) {
  error.value = '';
  try {
    const res = await api<any>(`/sickbay/visits/${v.id}/notify`, { method: 'POST' });
    info.value = `Text sent to ${res.recipients} parent phone(s). The text does not name the complaint.`;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

const shareDialog = ref(false);
const share = reactive({ id: '', toRoles: ['head_teacher'] as string[], title: '' });

function openShare(v: any) {
  Object.assign(share, { id: v.id, toRoles: ['head_teacher'], title: `Sick bay visit ${v.visitedOn}` });
  dialogError.value = '';
  shareDialog.value = true;
}

async function sendShare() {
  saving.value = true;
  dialogError.value = '';
  try {
    await api(`/sickbay/visits/${share.id}/share`, { method: 'POST', body: { toRoles: share.toRoles, title: share.title } });
    shareDialog.value = false;
    info.value = 'Shared with the chosen roles.';
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

// ---- print and save ----
async function printRegister() {
  try {
    const blob = await api<Blob>('/sickbay/register.pdf', { query: { from: from.value, to: to.value }, responseType: 'blob' });
    downloadBlob(blob, `sickbay-register-${from.value}-${to.value}.pdf`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function exportCsv() {
  try {
    const blob = await api<Blob>('/sickbay/export.csv', { query: { from: from.value, to: to.value }, responseType: 'blob' });
    downloadBlob(blob, `sickbay-visits-${from.value}-${to.value}.csv`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

onMounted(load);
</script>

<template>
  <Gate perm="sickbay.view">
    <h1 class="text-h5 mb-3">Sick bay</h1>

    <v-card class="pa-3 mb-3">
      <div class="d-flex flex-wrap ga-2 align-center">
        <v-select v-model="filter" :items="FILTER_ITEMS" label="Show" hide-details style="min-width: 220px" />
        <v-text-field v-model="from" type="date" label="From" :max="maxDate" hide-details style="min-width: 160px" @change="load" />
        <v-text-field v-model="to" type="date" label="To" :max="maxDate" hide-details style="min-width: 160px" @change="load" />
        <v-spacer />
        <v-btn variant="tonal" :disabled="!auth.can('sickbay.print')" @click="printRegister">Print register</v-btn>
        <v-btn variant="tonal" :disabled="!auth.can('sickbay.save')" @click="exportCsv">Export CSV</v-btn>
        <v-btn color="primary" :disabled="!auth.can('sickbay.edit')" @click="openVisit">Record a visit</v-btn>
      </div>
    </v-card>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <p v-if="!loading && !visits.length" class="text-medium-emphasis">No visits in this view.</p>

    <v-card v-for="v in visits" :key="v.id" class="pa-3 mb-2" variant="outlined">
      <div class="d-flex flex-wrap align-center ga-2">
        <div class="flex-grow-1" style="min-width: 0">
          <div class="font-weight-medium">{{ v.learnerName ?? '—' }}</div>
          <div class="text-body-2 text-medium-emphasis">{{ v.admissionNo }} · {{ v.className ?? '—' }} · {{ shortDate(v.visitedOn) }}</div>
        </div>
        <v-chip size="small" :color="v.status === 'open' ? 'warning' : 'success'" variant="tonal">
          {{ v.status === 'open' ? 'In sick bay' : 'Discharged' }}
        </v-chip>
      </div>
      <div class="mt-2">{{ v.complaint }}</div>
      <div class="d-flex flex-wrap ga-2 mt-1">
        <v-chip v-if="v.temperatureC !== null && v.temperatureC !== undefined" size="x-small" variant="outlined">{{ Number(v.temperatureC).toFixed(1) }} °C</v-chip>
        <v-chip v-if="v.outcome" size="x-small" variant="outlined">{{ OUTCOME_ITEMS.find((o) => o.value === v.outcome)?.title }}</v-chip>
      </div>
      <div v-if="v.treatment" class="text-body-2 text-medium-emphasis mt-1">Treatment: {{ v.treatment }}</div>
      <div class="d-flex flex-wrap ga-2 mt-2">
        <v-btn v-if="v.status === 'open'" size="small" color="primary" variant="tonal" :disabled="!auth.can('sickbay.edit')" @click="openDischarge(v)">Discharge</v-btn>
        <v-btn size="small" variant="text" :disabled="!auth.can('sickbay.edit')" @click="openEdit(v)">Treatment</v-btn>
        <v-btn size="small" variant="text" :disabled="!auth.can('sickbay.message')" @click="textParents(v)">Text parents</v-btn>
        <v-btn size="small" variant="text" :disabled="!auth.can('sickbay.share')" @click="openShare(v)">Share</v-btn>
      </div>
    </v-card>

    <!-- Record a visit -->
    <v-dialog v-model="visitDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Record a visit</div>
        <v-select v-model="visit.learnerId" :items="learnerOptions" label="Learner" />
        <v-row>
          <v-col cols="12" sm="6"><v-text-field v-model="visit.visitedOn" type="date" label="Date" :max="maxDate" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model.number="visit.temperatureC" type="number" step="0.1" min="30" max="45" label="Temperature (°C, optional)" /></v-col>
        </v-row>
        <v-textarea v-model="visit.complaint" label="Complaint" rows="2" auto-grow counter="300" maxlength="300" />
        <v-textarea v-model="visit.treatment" label="Treatment (optional)" rows="2" auto-grow />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="visitDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="!visit.learnerId || visit.complaint.trim().length < 3" @click="saveVisit">Record</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Treatment -->
    <v-dialog v-model="editDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Treatment</div>
        <v-textarea v-model="editing.treatment" label="Treatment given" rows="3" auto-grow />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="editDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" @click="saveEdit">Save</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Discharge -->
    <v-dialog v-model="dischargeDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Discharge {{ discharge.learnerName }}</div>
        <v-select v-model="discharge.outcome" :items="OUTCOME_ITEMS" label="Outcome" />
        <v-text-field v-model="discharge.dischargedOn" type="date" label="Date" :max="maxDate" />
        <v-textarea v-model="discharge.treatment" label="Note added to the treatment (optional)" rows="2" auto-grow />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="dischargeDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" @click="saveDischarge">Discharge</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Share one visit -->
    <v-dialog v-model="shareDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">Share this visit</div>
        <p class="text-body-2 text-medium-emphasis mb-3">The chosen roles will see the complaint and treatment.</p>
        <v-select v-model="share.toRoles" :items="SHARE_ROLES" label="Share with" multiple chips closable-chips />
        <v-text-field v-model="share.title" label="Title" />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="!share.toRoles.length || share.title.trim().length < 3" @click="sendShare">Share</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
