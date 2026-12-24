<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();

const tab = ref<'roll' | 'beds' | 'exeats'>('roll');
const error = ref('');
const info = ref('');
const saving = ref(false);

const MARKS = [
  { value: 'present', label: 'Present', color: 'success' },
  { value: 'absent', label: 'Absent', color: 'error' },
  { value: 'exeat', label: 'Exeat', color: 'info' },
];
const SHARE_ROLES = ROLE_ITEMS;
// Only the warden or the head teacher decides an exeat. The server checks this too.
const canDecide = computed(() => !!auth.me?.user.roles.some((r) => r === 'warden' || r === 'head_teacher'));

// ---- roll ----
const date = ref(todayIso());
const maxDate = todayIso();
const roll = ref<any>({ rows: [], counts: {} });
// Each boarder's mark and note for the date on screen. Kept apart from the server copy until saved.
const marks = ref<Record<string, { status: string | null; note: string }>>({});
const rollLoading = ref(false);

function applyRoll(res: any) {
  roll.value = res;
  marks.value = Object.fromEntries(res.rows.map((r: any) => [r.learnerId, { status: r.status, note: r.note ?? '' }]));
}

async function loadRoll() {
  if (!date.value) return;
  rollLoading.value = true;
  error.value = '';
  info.value = '';
  try {
    applyRoll(await api<any>('/boarding/roll', { query: { date: date.value } }));
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    rollLoading.value = false;
  }
}

function toggleMark(learnerId: string, status: string) {
  const m = marks.value[learnerId];
  if (m) m.status = m.status === status ? null : status;
}

async function saveRoll() {
  const entries = Object.entries(marks.value)
    .filter(([, m]) => m.status)
    .map(([learnerId, m]) => ({ learnerId, status: m.status, note: m.note.trim() || undefined }));
  if (!entries.length) {
    error.value = 'Mark at least one boarder first.';
    return;
  }
  saving.value = true;
  error.value = '';
  try {
    applyRoll(await api<any>('/boarding/roll', { method: 'PUT', body: { date: date.value, entries } }));
    info.value = `Saved ${entries.length} marks.`;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

async function printRoll() {
  try {
    const blob = await api<Blob>('/boarding/roll/print', { query: { date: date.value }, responseType: 'blob' });
    downloadBlob(blob, `boarding-roll-${date.value}.pdf`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function exportRoll() {
  try {
    const blob = await api<Blob>('/boarding/roll/export.csv', { query: { from: date.value.slice(0, 8) + '01', to: date.value }, responseType: 'blob' });
    downloadBlob(blob, `boarding-roll-${date.value}.csv`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

const shareDialog = ref(false);
const share = reactive({ toRoles: ['head_teacher'] as string[], title: '' });
const dialogError = ref('');
function openShare() {
  share.title = `Boarding roll ${date.value}`;
  dialogError.value = '';
  shareDialog.value = true;
}
async function sendShare() {
  saving.value = true;
  dialogError.value = '';
  try {
    await api('/boarding/roll/share', { method: 'POST', body: { date: date.value, toRoles: share.toRoles, title: share.title } });
    shareDialog.value = false;
    info.value = 'Shared with the chosen roles.';
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

// ---- dormitories and beds ----
const dorms = ref<any[]>([]);
const places = ref<any[]>([]);
const candidates = ref<any[]>([]);
const dormDialog = ref(false);
const dormForm = reactive({ id: '', name: '', sex: 'boys' as 'boys' | 'girls', capacity: 10 });
const DORM_SEX = [
  { title: 'Boys', value: 'boys' },
  { title: 'Girls', value: 'girls' },
];

async function loadBeds() {
  error.value = '';
  try {
    const [d, p] = await Promise.all([api<any[]>('/boarding/dormitories'), api<any[]>('/boarding/places')]);
    dorms.value = d;
    places.value = p;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openDorm(d?: any) {
  Object.assign(dormForm, d ? { id: d.id, name: d.name, sex: d.sex, capacity: d.capacity } : { id: '', name: '', sex: 'boys', capacity: 10 });
  dialogError.value = '';
  dormDialog.value = true;
}

async function saveDorm() {
  saving.value = true;
  dialogError.value = '';
  const body = { name: dormForm.name.trim(), sex: dormForm.sex, capacity: Number(dormForm.capacity) };
  try {
    if (dormForm.id) await api(`/boarding/dormitories/${dormForm.id}`, { method: 'PATCH', body });
    else await api('/boarding/dormitories', { method: 'POST', body });
    dormDialog.value = false;
    info.value = 'Dormitory saved.';
    await loadBeds();
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

const bedDialog = ref(false);
const bed = reactive({ learnerId: '', dormitoryId: '', allocatedOn: todayIso() });

async function openBed() {
  dialogError.value = '';
  bed.learnerId = '';
  bed.dormitoryId = '';
  bed.allocatedOn = todayIso();
  bedDialog.value = true;
  try {
    candidates.value = await api<any[]>('/boarding/candidates');
  } catch (e) {
    dialogError.value = errorMessage(e);
  }
}

async function giveBed() {
  saving.value = true;
  dialogError.value = '';
  try {
    await api('/boarding/places', { method: 'POST', body: { learnerId: bed.learnerId, dormitoryId: bed.dormitoryId, allocatedOn: bed.allocatedOn } });
    bedDialog.value = false;
    info.value = 'Bed given.';
    await loadBeds();
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

const releaseDialog = ref(false);
const releasing = ref<any>(null);
const releasedOn = ref(todayIso());

function openRelease(p: any) {
  releasing.value = p;
  releasedOn.value = todayIso();
  dialogError.value = '';
  releaseDialog.value = true;
}

async function releaseBed() {
  saving.value = true;
  dialogError.value = '';
  try {
    await api(`/boarding/places/${releasing.value.id}/release`, { method: 'POST', body: { releasedOn: releasedOn.value } });
    releaseDialog.value = false;
    info.value = 'Bed released.';
    await loadBeds();
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

// ---- exeats ----
const exeats = ref<any[]>([]);
const exeatFilter = ref<string>('pending');
const exeatDialog = ref(false);
const exeatForm = reactive({ learnerId: '', kind: 'exeat' as 'exeat' | 'leave_out', fromOn: todayIso(), toOn: todayIso(), reason: '' });
const learnerOptions = ref<{ title: string; value: string }[]>([]);
const KIND_ITEMS = [
  { title: 'Exeat (short leave)', value: 'exeat' },
  { title: 'Leave-out (longer leave)', value: 'leave_out' },
];
const FILTER_ITEMS = [
  { title: 'Waiting for a decision', value: 'pending' },
  { title: 'Approved', value: 'approved' },
  { title: 'Declined', value: 'declined' },
  { title: 'All', value: '' },
];

async function loadExeats() {
  error.value = '';
  try {
    exeats.value = await api<any[]>('/boarding/exeats', { query: { status: exeatFilter.value || undefined } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

watch(exeatFilter, loadExeats);

async function openExeat() {
  Object.assign(exeatForm, { learnerId: '', kind: 'exeat', fromOn: todayIso(), toOn: todayIso(), reason: '' });
  dialogError.value = '';
  exeatDialog.value = true;
  try {
    const res = await api<any>('/learners', { query: { status: 'active', pageSize: 200 } });
    learnerOptions.value = res.items.map((l: any) => ({ title: `${l.firstName} ${l.lastName} (${l.admissionNo})`, value: l.id }));
  } catch (e) {
    dialogError.value = errorMessage(e);
  }
}

async function requestExeat() {
  saving.value = true;
  dialogError.value = '';
  try {
    await api('/boarding/exeats', { method: 'POST', body: { ...exeatForm, reason: exeatForm.reason.trim() } });
    exeatDialog.value = false;
    info.value = 'Request recorded. It waits for the warden or head teacher.';
    await loadExeats();
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

async function decide(e: any, action: 'approve' | 'decline') {
  error.value = '';
  try {
    await api(`/boarding/exeats/${e.id}/${action}`, { method: 'POST' });
    info.value = action === 'approve' ? 'Approved.' : 'Declined.';
    await loadExeats();
  } catch (err) {
    error.value = errorMessage(err);
  }
}

async function textParents(e: any) {
  error.value = '';
  try {
    const res = await api<any>(`/boarding/exeats/${e.id}/notify`, { method: 'POST' });
    info.value = `Text sent to ${res.recipients} parent phone(s).`;
  } catch (err) {
    error.value = errorMessage(err);
  }
}

function exeatStatusColor(s: string) {
  return s === 'approved' ? 'success' : s === 'declined' ? 'error' : 'warning';
}

// The dialog error is kept apart so a failed save does not hide the page.
watch(tab, (t) => {
  error.value = '';
  info.value = '';
  if (t === 'roll') loadRoll();
  if (t === 'beds') loadBeds();
  if (t === 'exeats') loadExeats();
});

onMounted(() => {
  loadRoll();
});
</script>

<template>
  <Gate perm="boarding.view">
    <h1 class="text-h5 mb-3">Boarding</h1>

    <v-tabs v-model="tab" density="comfortable" class="mb-3" show-arrows>
      <v-tab value="roll">Roll</v-tab>
      <v-tab value="beds">Dormitories and beds</v-tab>
      <v-tab value="exeats">Exeats</v-tab>
    </v-tabs>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <v-window v-model="tab">
      <!-- Roll -->
      <v-window-item value="roll">
        <v-card class="pa-3 mb-3">
          <div class="d-flex flex-wrap ga-2 align-center">
            <v-text-field v-model="date" type="date" label="Date" :max="maxDate" hide-details style="min-width: 170px" @change="loadRoll" />
            <v-spacer />
            <v-btn variant="tonal" :disabled="!auth.can('boarding.print')" @click="printRoll">Print roll</v-btn>
            <v-btn variant="tonal" :disabled="!auth.can('boarding.save')" @click="exportRoll">Export CSV</v-btn>
            <v-btn variant="tonal" :disabled="!auth.can('boarding.share')" @click="openShare">Share</v-btn>
            <v-btn color="primary" :loading="saving" :disabled="!roll.rows.length || !auth.can('boarding.edit')" @click="saveRoll">Save roll</v-btn>
          </div>
          <div class="d-flex flex-wrap ga-2 mt-3">
            <v-chip size="small">Boarders {{ roll.counts.total ?? 0 }}</v-chip>
            <v-chip size="small" color="success" variant="tonal">Present {{ roll.counts.present ?? 0 }}</v-chip>
            <v-chip size="small" color="error" variant="tonal">Absent {{ roll.counts.absent ?? 0 }}</v-chip>
            <v-chip size="small" color="info" variant="tonal">Exeat {{ roll.counts.exeat ?? 0 }}</v-chip>
            <v-chip size="small" variant="outlined">Not taken {{ roll.counts.notTaken ?? 0 }}</v-chip>
          </div>
        </v-card>

        <p v-if="!rollLoading && !roll.rows.length" class="text-medium-emphasis">No boarders have a bed on this date.</p>
        <v-card v-for="r in roll.rows" :key="r.learnerId" class="pa-3 mb-2" variant="outlined">
          <div class="font-weight-medium">{{ r.name }}</div>
          <div class="text-body-2 text-medium-emphasis">{{ r.admissionNo }} · {{ r.className ?? '—' }} · {{ r.dormitoryName ?? '—' }}</div>
          <v-chip v-if="r.onExeat" size="x-small" color="info" class="mt-1">
            On {{ r.exeatKind === 'exeat' ? 'exeat' : 'leave-out' }}
          </v-chip>
          <v-btn-group density="compact" divided variant="outlined" class="mt-2 flex-wrap">
            <v-btn
              v-for="o in MARKS"
              :key="o.value"
              size="small"
              :color="marks[r.learnerId]?.status === o.value ? o.color : undefined"
              :variant="marks[r.learnerId]?.status === o.value ? 'flat' : 'outlined'"
              :disabled="!auth.can('boarding.edit')"
              :aria-pressed="marks[r.learnerId]?.status === o.value"
              @click="toggleMark(r.learnerId, o.value)"
            >
              {{ o.label }}
            </v-btn>
          </v-btn-group>
          <v-text-field
            v-if="marks[r.learnerId]"
            v-model="marks[r.learnerId].note"
            label="Note (optional)"
            density="compact"
            hide-details
            class="mt-2"
            :disabled="!auth.can('boarding.edit')"
          />
        </v-card>
      </v-window-item>

      <!-- Dormitories and beds -->
      <v-window-item value="beds">
        <div class="d-flex flex-wrap ga-2 mb-3">
          <v-btn color="primary" :disabled="!auth.can('boarding.edit')" @click="openDorm()">New dormitory</v-btn>
          <v-btn variant="tonal" :disabled="!auth.can('boarding.edit')" @click="openBed">Give a bed</v-btn>
        </div>

        <h2 class="text-subtitle-1 mb-2">Dormitories</h2>
        <v-card v-for="d in dorms" :key="d.id" class="pa-3 mb-2" variant="outlined">
          <div class="d-flex align-center ga-2">
            <div class="flex-grow-1">
              <div class="font-weight-medium">{{ d.name }}</div>
              <div class="text-body-2 text-medium-emphasis">{{ d.sex === 'boys' ? 'Boys' : 'Girls' }} · {{ d.occupied }} of {{ d.capacity }} beds used</div>
            </div>
            <v-btn size="small" variant="text" :disabled="!auth.can('boarding.edit')" @click="openDorm(d)">Edit</v-btn>
          </div>
        </v-card>
        <p v-if="!dorms.length" class="text-medium-emphasis">No dormitories yet.</p>

        <h2 class="text-subtitle-1 mt-4 mb-2">Active beds this term</h2>
        <v-card v-for="p in places" :key="p.id" class="pa-3 mb-2" variant="outlined">
          <div class="d-flex align-center ga-2">
            <div class="flex-grow-1">
              <div class="font-weight-medium">{{ p.learnerName ?? '—' }}</div>
              <div class="text-body-2 text-medium-emphasis">{{ p.admissionNo }} · {{ p.dormitoryName ?? '—' }} · from {{ shortDate(p.allocatedOn) }}</div>
            </div>
            <v-btn size="small" variant="text" :disabled="!auth.can('boarding.edit')" @click="openRelease(p)">Release</v-btn>
          </div>
        </v-card>
        <p v-if="!places.length" class="text-medium-emphasis">No active beds.</p>
      </v-window-item>

      <!-- Exeats -->
      <v-window-item value="exeats">
        <div class="d-flex flex-wrap ga-2 align-center mb-3">
          <v-select v-model="exeatFilter" :items="FILTER_ITEMS" label="Show" hide-details style="min-width: 220px" />
          <v-spacer />
          <v-btn color="primary" :disabled="!auth.can('boarding.edit')" @click="openExeat">New request</v-btn>
        </div>
        <p v-if="!exeats.length" class="text-medium-emphasis">No requests here.</p>
        <v-card v-for="e in exeats" :key="e.id" class="pa-3 mb-2" variant="outlined">
          <div class="d-flex flex-wrap align-center ga-2">
            <div class="flex-grow-1">
              <div class="font-weight-medium">{{ e.learnerName ?? '—' }} <span class="text-body-2 text-medium-emphasis">{{ e.admissionNo }}</span></div>
              <div class="text-body-2">{{ e.kind === 'exeat' ? 'Exeat' : 'Leave-out' }} · {{ shortDate(e.fromOn) }} to {{ shortDate(e.toOn) }}</div>
              <div class="text-body-2 text-medium-emphasis">{{ e.reason }}</div>
            </div>
            <v-chip size="small" :color="exeatStatusColor(e.status)" variant="tonal">{{ e.status }}</v-chip>
          </div>
          <div class="d-flex flex-wrap ga-2 mt-2">
            <template v-if="e.status === 'pending'">
              <v-btn size="small" color="success" variant="tonal" :disabled="!canDecide || !auth.can('boarding.edit')" @click="decide(e, 'approve')">Approve</v-btn>
              <v-btn size="small" color="error" variant="tonal" :disabled="!canDecide || !auth.can('boarding.edit')" @click="decide(e, 'decline')">Decline</v-btn>
            </template>
            <v-btn v-else size="small" variant="tonal" :disabled="!auth.can('boarding.message')" @click="textParents(e)">Text parents</v-btn>
          </div>
        </v-card>
      </v-window-item>
    </v-window>

    <!-- Share the roll -->
    <v-dialog v-model="shareDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Share the roll</div>
        <v-select v-model="share.toRoles" :items="SHARE_ROLES" label="Share with" multiple chips closable-chips />
        <v-text-field v-model="share.title" label="Title" />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="!share.toRoles.length || share.title.trim().length < 3" @click="sendShare">Share</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Dormitory -->
    <v-dialog v-model="dormDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">{{ dormForm.id ? 'Edit dormitory' : 'New dormitory' }}</div>
        <v-text-field v-model="dormForm.name" label="Name" />
        <v-row>
          <v-col cols="12" sm="6"><v-select v-model="dormForm.sex" :items="DORM_SEX" label="For" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model.number="dormForm.capacity" type="number" label="Beds" min="1" /></v-col>
        </v-row>
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="dormDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" @click="saveDorm">Save</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Give a bed -->
    <v-dialog v-model="bedDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Give a bed</div>
        <v-select
          v-model="bed.learnerId"
          :items="candidates.map((c) => ({ title: `${c.name} (${c.admissionNo})`, value: c.id }))"
          label="Boarder"
          hint="Only boarders without a bed this term are listed."
          persistent-hint
        />
        <v-select v-model="bed.dormitoryId" :items="dorms.map((d) => ({ title: `${d.name} (${d.occupied}/${d.capacity})`, value: d.id }))" label="Dormitory" />
        <v-text-field v-model="bed.allocatedOn" type="date" label="From" :max="maxDate" />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="bedDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="!bed.learnerId || !bed.dormitoryId" @click="giveBed">Give bed</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Release a bed -->
    <v-dialog v-model="releaseDialog" max-width="460">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Release bed</div>
        <p class="mb-3">{{ releasing?.learnerName }} leaves {{ releasing?.dormitoryName }}.</p>
        <v-text-field v-model="releasedOn" type="date" label="Last night in the dormitory" :min="releasing?.allocatedOn" />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="releaseDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" @click="releaseBed">Release</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- New exeat request -->
    <v-dialog v-model="exeatDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">New exeat request</div>
        <v-select v-model="exeatForm.learnerId" :items="learnerOptions" label="Learner" />
        <v-select v-model="exeatForm.kind" :items="KIND_ITEMS" label="Kind" />
        <v-row>
          <v-col cols="12" sm="6"><v-text-field v-model="exeatForm.fromOn" type="date" label="Leaves on" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="exeatForm.toOn" type="date" label="Returns on" /></v-col>
        </v-row>
        <v-text-field v-model="exeatForm.reason" label="Reason" counter="300" maxlength="300" />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="exeatDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="!exeatForm.learnerId || exeatForm.reason.trim().length < 3" @click="requestExeat">Record request</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
