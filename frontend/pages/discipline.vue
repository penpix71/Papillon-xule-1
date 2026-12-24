<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();

const learners = ref<any[]>([]);
const incidents = ref<any[]>([]);
const incidentTypes = ref<{ value: string; label: string }[]>([]);
const actionTypes = ref<{ value: string; label: string }[]>([]);
const learnerId = ref<string | null>(null);
const error = ref('');
const info = ref('');
const busy = ref(false);

const formOpen = ref(false);
const editingId = ref<string | null>(null);
const form = reactive({ learnerId: '', occurredOn: todayIso(), type: 'lateness', description: '' });
const decideOpen = ref(false);
const decision = reactive({ incidentId: '', name: '', actionType: 'warning', decidedOn: todayIso(), notes: '' });
const voidOpen = ref(false);
const voiding = reactive({ incidentId: '', name: '', reason: '' });

const learnerItems = computed(() =>
  learners.value.map((l) => ({ title: `${l.lastName} ${l.firstName} · ${l.admissionNo}`, value: l.id })),
);
const typeItems = computed(() => incidentTypes.value);
const actionItems = computed(() => actionTypes.value);
const selectedLearnerName = computed(() => {
  const l = learners.value.find((x) => x.id === learnerId.value);
  return l ? `${l.lastName} ${l.firstName}` : '';
});
const descriptionRules = [(v: string) => (v ?? '').trim().length >= 5 || 'Describe what happened (at least 5 characters)'];
const reasonRules = [(v: string) => (v ?? '').trim().length >= 5 || 'Give a reason (at least 5 characters)'];

async function loadLearners() {
  if (!auth.can('learners.view')) return;
  const p = await api<any>('/learners', { query: { pageSize: 200 } });
  learners.value = p.items;
}

async function loadIncidents() {
  error.value = '';
  try {
    incidents.value = await api<any[]>('/discipline/incidents', { query: { learnerId: learnerId.value ?? undefined } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openNew() {
  editingId.value = null;
  Object.assign(form, { learnerId: learnerId.value ?? '', occurredOn: todayIso(), type: 'lateness', description: '' });
  formOpen.value = true;
}

function openEdit(i: any) {
  editingId.value = i.id;
  Object.assign(form, { learnerId: i.learnerId, occurredOn: i.occurredOn, type: i.type, description: i.description });
  formOpen.value = true;
}

async function saveIncident() {
  busy.value = true;
  error.value = '';
  try {
    if (editingId.value) {
      await api(`/discipline/incidents/${editingId.value}`, {
        method: 'PATCH',
        body: { occurredOn: form.occurredOn, type: form.type, description: form.description.trim() },
      });
      info.value = 'Incident saved.';
    } else {
      await api('/discipline/incidents', {
        method: 'POST',
        body: { learnerId: form.learnerId, occurredOn: form.occurredOn, type: form.type, description: form.description.trim() },
      });
      info.value = 'Incident recorded.';
    }
    formOpen.value = false;
    await loadIncidents();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

function openDecide(i: any) {
  Object.assign(decision, { incidentId: i.id, name: `${i.learnerName}`, actionType: 'warning', decidedOn: todayIso(), notes: '' });
  decideOpen.value = true;
}

async function saveDecision() {
  busy.value = true;
  error.value = '';
  try {
    await api(`/discipline/incidents/${decision.incidentId}/actions`, {
      method: 'POST',
      body: { actionType: decision.actionType, decidedOn: decision.decidedOn, notes: decision.notes.trim() || undefined },
    });
    decideOpen.value = false;
    info.value = 'Decision recorded.';
    await loadIncidents();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function notifyParent(i: any) {
  error.value = '';
  info.value = '';
  try {
    const r = await api(`/discipline/incidents/${i.id}/notify-parent`, { method: 'POST' });
    info.value = `Parent notice queued for ${r.recipients} phone number(s).`;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openVoid(i: any) {
  Object.assign(voiding, { incidentId: i.id, name: i.learnerName, reason: '' });
  voidOpen.value = true;
}

async function voidIncident() {
  busy.value = true;
  error.value = '';
  try {
    await api(`/discipline/incidents/${voiding.incidentId}`, { method: 'DELETE', body: { reason: voiding.reason.trim() } });
    voidOpen.value = false;
    info.value = 'Incident voided. It stays on the record with the reason.';
    await loadIncidents();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function printRecord() {
  if (!learnerId.value) return;
  error.value = '';
  try {
    const blob = await apiRequest<Blob>(`/discipline/learners/${learnerId.value}/record.pdf`, { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, `discipline-record-${selectedLearnerName.value || learnerId.value}.pdf`.replace(/\s+/g, '-'));
  } catch (e) {
    error.value = errorMessage(e);
  }
}

watch(learnerId, loadIncidents);

onMounted(async () => {
  if (!auth.can('discipline.view')) return;
  try {
    const [opts] = await Promise.all([api<any>('/discipline/options'), loadLearners()]);
    incidentTypes.value = opts.incidentTypes;
    actionTypes.value = opts.actionTypes;
  } catch (e) {
    error.value = errorMessage(e);
  }
  await loadIncidents();
});
</script>

<template>
  <Gate perm="discipline.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Discipline</h1>
      <v-btn v-if="auth.can('discipline.edit')" color="primary" prepend-icon="mdi-alert-plus" @click="openNew">Record incident</v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <v-card class="mb-4">
      <v-card-text class="d-flex flex-wrap align-center ga-3">
        <v-select
          v-model="learnerId"
          :items="learnerItems"
          label="Learner"
          clearable
          hide-details
          style="min-width: 240px; flex: 1 1 240px"
        />
        <v-btn
          v-if="auth.can('discipline.print') && learnerId"
          variant="outlined"
          prepend-icon="mdi-file-pdf-box"
          :disabled="billing.frozen"
          @click="printRecord"
        >
          Print record
        </v-btn>
      </v-card-text>
      <v-card-text v-if="billing.frozen" class="pt-0">
        <v-alert type="info" variant="tonal">Printing is paused until the school’s subscription balance is cleared.</v-alert>
      </v-card-text>
    </v-card>

    <v-card>
      <v-table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Learner</th>
            <th>Type</th>
            <th>Description</th>
            <th>Reported by</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="i in incidents" :key="i.id" :class="{ 'text-medium-emphasis': i.status === 'voided' }">
            <td class="text-no-wrap">{{ shortDate(i.occurredOn) }}</td>
            <td>{{ i.learnerName }}</td>
            <td>{{ i.typeLabel }}</td>
            <td style="min-width: 220px">
              <div>{{ i.description }}</div>
              <div v-for="a in i.actions" :key="a.id" class="text-body-2 mt-1">
                <v-chip size="x-small" variant="tonal" color="primary" class="mr-1">{{ a.actionLabel }}</v-chip>
                {{ shortDate(a.decidedOn) }} · {{ a.decidedByName }}<span v-if="a.notes"> · {{ a.notes }}</span>
              </div>
              <div v-if="i.status === 'voided'" class="text-body-2 text-error mt-1">Voided: {{ i.voidReason }}</div>
            </td>
            <td>{{ i.reportedByName }}</td>
            <td class="text-capitalize">
              <v-chip size="small" :color="i.status === 'voided' ? 'default' : i.status === 'actioned' ? 'success' : 'warning'" variant="tonal">
                {{ i.status }}
              </v-chip>
            </td>
            <td class="text-right text-no-wrap">
              <template v-if="i.status !== 'voided'">
                <v-btn v-if="auth.can('discipline.edit')" variant="text" size="small" @click="openEdit(i)">Edit</v-btn>
                <v-btn v-if="auth.can('discipline.decide')" variant="text" size="small" color="primary" @click="openDecide(i)">Decide</v-btn>
                <v-btn v-if="auth.can('discipline.message')" variant="text" size="small" @click="notifyParent(i)">Notify parent</v-btn>
                <v-btn v-if="auth.can('discipline.delete')" variant="text" size="small" color="error" @click="openVoid(i)">Void</v-btn>
              </template>
            </td>
          </tr>
          <tr v-if="!incidents.length">
            <td colspan="7" class="text-medium-emphasis">No incidents for these filters.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="formOpen" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">{{ editingId ? 'Edit incident' : 'Record incident' }}</div>
        <v-select v-if="!editingId" v-model="form.learnerId" :items="learnerItems" label="Learner" />
        <v-row>
          <v-col cols="12" sm="6"><v-text-field v-model="form.occurredOn" label="Date" type="date" /></v-col>
          <v-col cols="12" sm="6"><v-select v-model="form.type" :items="typeItems" label="Type" /></v-col>
        </v-row>
        <v-textarea v-model="form.description" label="What happened" :rules="descriptionRules" rows="3" auto-grow />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="formOpen = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!form.learnerId && !editingId" @click="saveIncident">Save</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="decideOpen" max-width="480">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">Record decision</div>
        <div class="text-body-2 text-medium-emphasis mb-3">{{ decision.name }}</div>
        <v-select v-model="decision.actionType" :items="actionItems" label="Decision" />
        <v-text-field v-model="decision.decidedOn" label="Date decided" type="date" />
        <v-textarea v-model="decision.notes" label="Notes (optional)" rows="2" auto-grow />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="decideOpen = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" @click="saveDecision">Record</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="voidOpen" max-width="480">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">Void incident</div>
        <div class="text-body-2 text-medium-emphasis mb-3">
          The incident is kept on {{ voiding.name }}’s record, marked as voided with your reason. It is not deleted.
        </div>
        <v-textarea v-model="voiding.reason" label="Reason" :rules="reasonRules" rows="2" auto-grow />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="voidOpen = false">Cancel</v-btn>
          <v-btn color="error" :loading="busy" :disabled="voiding.reason.trim().length < 5" @click="voidIncident">Void</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
