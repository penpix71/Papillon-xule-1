<script setup lang="ts">
// Confidential. Only the counsellor and the head teacher reach this page (the server enforces it too).
// Note text is shown here only and is never copied into any other page.
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();

const learners = ref<any[]>([]);
const notes = ref<any[]>([]);
const learnerId = ref<string | null>(null);
const error = ref('');
const info = ref('');
const busy = ref(false);

const viewOpen = ref(false);
const viewing = ref<any | null>(null);
const formOpen = ref(false);
const form = reactive({ id: '', learnerId: '', notedOn: todayIso(), body: '' });
const editing = computed(() => !!form.id);

const learnerItems = computed(() =>
  learners.value.map((l) => ({ title: `${l.lastName} ${l.firstName} · ${l.admissionNo}`, value: l.id })),
);
const bodyRules = [(v: string) => (v ?? '').trim().length >= 5 || 'Write the note (at least 5 characters)'];

async function loadLearners() {
  if (!auth.can('learners.view')) return;
  const p = await api<any>('/learners', { query: { pageSize: 200 } });
  learners.value = p.items;
}

async function loadNotes() {
  error.value = '';
  try {
    notes.value = await api<any[]>('/counselling/notes', { query: { learnerId: learnerId.value ?? undefined } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function preview(body: string) {
  const first = body.split('\n')[0] ?? '';
  return first.length > 90 ? `${first.slice(0, 90)}…` : first;
}

async function openNote(n: any) {
  error.value = '';
  try {
    viewing.value = await api(`/counselling/notes/${n.id}`);
    viewOpen.value = true;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openNew() {
  Object.assign(form, { id: '', learnerId: learnerId.value ?? '', notedOn: todayIso(), body: '' });
  formOpen.value = true;
}

function openEdit() {
  if (!viewing.value) return;
  Object.assign(form, { id: viewing.value.id, learnerId: viewing.value.learnerId, notedOn: viewing.value.notedOn, body: viewing.value.body });
  viewOpen.value = false;
  formOpen.value = true;
}

async function saveNote() {
  busy.value = true;
  error.value = '';
  try {
    if (editing.value) {
      await api(`/counselling/notes/${form.id}`, { method: 'PATCH', body: { notedOn: form.notedOn, body: form.body.trim() } });
      info.value = 'Note saved.';
    } else {
      await api('/counselling/notes', { method: 'POST', body: { learnerId: form.learnerId, notedOn: form.notedOn, body: form.body.trim() } });
      info.value = 'Note recorded.';
    }
    formOpen.value = false;
    await loadNotes();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function printNote() {
  if (!viewing.value) return;
  error.value = '';
  try {
    const blob = await apiRequest<Blob>(`/counselling/notes/${viewing.value.id}/pdf`, { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, `counselling-note-${viewing.value.notedOn}.pdf`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

watch(learnerId, loadNotes);

onMounted(async () => {
  if (!auth.can('counselling.view')) return;
  try {
    await loadLearners();
  } catch (e) {
    error.value = errorMessage(e);
  }
  await loadNotes();
});
</script>

<template>
  <Gate perm="counselling.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Counselling</h1>
      <v-btn v-if="auth.can('counselling.edit')" color="primary" prepend-icon="mdi-note-plus" @click="openNew">New note</v-btn>
    </div>
    <v-alert type="info" variant="tonal" class="mb-3">
      Confidential. Only the counsellor and the head teacher can see these notes.
    </v-alert>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <v-card class="mb-4">
      <v-card-text>
        <v-select
          v-model="learnerId"
          :items="learnerItems"
          label="Learner"
          clearable
          hide-details
        />
      </v-card-text>
    </v-card>

    <v-card>
      <v-table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Learner</th>
            <th>Note</th>
            <th>Written by</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="n in notes" :key="n.id">
            <td class="text-no-wrap">{{ shortDate(n.notedOn) }}</td>
            <td>{{ n.learnerName }}</td>
            <td>{{ preview(n.body) }}</td>
            <td>{{ n.authorName }}</td>
            <td class="text-right">
              <v-btn variant="text" size="small" color="primary" @click="openNote(n)">Open</v-btn>
            </td>
          </tr>
          <tr v-if="!notes.length">
            <td colspan="5" class="text-medium-emphasis">No counselling notes for these filters.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="viewOpen" max-width="620">
      <v-card v-if="viewing" class="pa-4">
        <div class="text-h6">{{ viewing.learnerName }}</div>
        <div class="text-body-2 text-medium-emphasis mb-3">
          {{ shortDate(viewing.notedOn) }} · Written by {{ viewing.authorName }}
        </div>
        <div class="text-body-1 mb-4" style="white-space: pre-wrap">{{ viewing.body }}</div>
        <div class="d-flex flex-wrap justify-end ga-2">
          <v-btn variant="text" @click="viewOpen = false">Close</v-btn>
          <v-btn
            v-if="auth.can('counselling.print')"
            variant="outlined"
            prepend-icon="mdi-file-pdf-box"
            :disabled="billing.frozen"
            @click="printNote"
          >
            Print
          </v-btn>
          <v-btn v-if="auth.can('counselling.edit')" color="primary" variant="outlined" prepend-icon="mdi-pencil" @click="openEdit">Edit</v-btn>
        </div>
        <v-alert v-if="billing.frozen" type="info" variant="tonal" class="mt-3">
          Printing is paused until the school’s subscription balance is cleared.
        </v-alert>
      </v-card>
    </v-dialog>

    <v-dialog v-model="formOpen" max-width="620">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">{{ editing ? 'Edit note' : 'New counselling note' }}</div>
        <v-select v-if="!editing" v-model="form.learnerId" :items="learnerItems" label="Learner" />
        <v-text-field v-model="form.notedOn" label="Date of the session" type="date" />
        <v-textarea v-model="form.body" label="Note" :rules="bodyRules" rows="6" auto-grow />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="formOpen = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!form.learnerId && !editing" @click="saveNote">Save</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
