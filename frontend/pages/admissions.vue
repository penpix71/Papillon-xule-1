<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const rows = ref<any[]>([]);
const classes = ref<any[]>([]);
const statusFilter = ref<string | null>(null);
const error = ref('');
const info = ref('');
const busy = ref(false);
const newDialog = ref(false);
const docDialog = ref(false);
const approveDialog = ref(false);
const rejectDialog = ref(false);
const current = ref<any>(null);
const rejectReason = ref('');
const approveForm = reactive({ classId: '' as string, enrolledOn: todayIso() });
const docs = reactive({ birthCertificate: false, previousReport: false, passportPhoto: false });
const form = reactive({
  firstName: '',
  lastName: '',
  gender: 'female',
  dateOfBirth: '',
  requestedClassId: '' as string,
  boarding: false,
  previousSchool: '',
  guardianName: '',
  guardianRelationship: 'Father',
  guardianPhone: '',
  guardianEmail: '',
  consentGiven: false,
});

const classItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));
const className = (id: string) => classes.value.find((c) => c.id === id)?.name ?? '—';
const statuses = [
  { title: 'All', value: null },
  { title: 'Documents pending', value: 'documents_pending' },
  { title: 'Ready to decide', value: 'ready' },
  { title: 'Approved', value: 'approved' },
  { title: 'Rejected', value: 'rejected' },
];
const docLabels = [
  { key: 'birthCertificate', label: 'Birth certificate' },
  { key: 'previousReport', label: 'Previous school report' },
  { key: 'passportPhoto', label: 'Passport photo' },
] as const;

async function load() {
  error.value = '';
  try {
    rows.value = await api('/admissions', { query: { status: statusFilter.value ?? undefined } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function run(fn: () => Promise<unknown>, done: string) {
  error.value = '';
  info.value = '';
  busy.value = true;
  try {
    await fn();
    info.value = done;
    await load();
    return true;
  } catch (e) {
    error.value = errorMessage(e);
    return false;
  } finally {
    busy.value = false;
  }
}

async function createApplication() {
  const ok = await run(
    () =>
      api('/admissions', {
        method: 'POST',
        body: {
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          gender: form.gender,
          dateOfBirth: form.dateOfBirth || undefined,
          requestedClassId: form.requestedClassId,
          boarding: form.boarding,
          previousSchool: form.previousSchool.trim() || undefined,
          guardianName: form.guardianName.trim(),
          guardianRelationship: form.guardianRelationship,
          guardianPhone: form.guardianPhone.trim(),
          guardianEmail: form.guardianEmail.trim() || undefined,
          consentGiven: form.consentGiven,
        },
      }),
    'Application saved. Collect the documents, then approve it.',
  );
  if (ok) newDialog.value = false;
}

function openDocs(a: any) {
  current.value = a;
  Object.assign(docs, { birthCertificate: !!a.documents?.birthCertificate, previousReport: !!a.documents?.previousReport, passportPhoto: !!a.documents?.passportPhoto });
  docDialog.value = true;
}

async function saveDocs() {
  const ok = await run(() => api(`/admissions/${current.value.id}/documents`, { method: 'PATCH', body: { ...docs } }), 'Documents updated.');
  if (ok) docDialog.value = false;
}

function openApprove(a: any) {
  current.value = a;
  approveForm.classId = a.requestedClassId;
  approveForm.enrolledOn = todayIso();
  approveDialog.value = true;
}

async function approve() {
  // Approving creates the learner, so the server asks for every document first.
  const ok = await run(
    () => api(`/admissions/${current.value.id}/approve`, { method: 'POST', body: { classId: approveForm.classId, enrolledOn: approveForm.enrolledOn || undefined } }),
    'Approved. The learner is now enrolled.',
  );
  if (ok) approveDialog.value = false;
}

function openReject(a: any) {
  current.value = a;
  rejectReason.value = '';
  rejectDialog.value = true;
}

async function reject() {
  const ok = await run(() => api(`/admissions/${current.value.id}/reject`, { method: 'POST', body: { reason: rejectReason.value.trim() } }), 'Application rejected.');
  if (ok) rejectDialog.value = false;
}

async function remove(a: any) {
  await run(() => api(`/admissions/${a.id}`, { method: 'DELETE' }), `Application ${a.applicationNo} deleted.`);
}

watch(statusFilter, load);

onMounted(async () => {
  if (!auth.can('admissions.view')) return;
  try {
    classes.value = await api('/school/classes');
  } catch (e) {
    error.value = errorMessage(e);
  }
  await load();
});
</script>

<template>
  <Gate perm="admissions.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Admissions</h1>
      <v-btn v-if="auth.can('admissions.edit')" color="primary" prepend-icon="mdi-plus" @click="newDialog = true">New application</v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <v-card>
      <v-card-text>
        <v-select v-model="statusFilter" :items="statuses" label="Status" hide-details style="max-width: 280px" />
      </v-card-text>
      <v-table>
        <thead>
          <tr>
            <th>No.</th>
            <th>Applicant</th>
            <th>Class</th>
            <th>Documents</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="a in rows" :key="a.id">
            <td>{{ a.applicationNo }}</td>
            <td>{{ a.lastName }} {{ a.firstName }}</td>
            <td>{{ className(a.requestedClassId) }}</td>
            <td>
              <span v-for="d in docLabels" :key="d.key" class="mr-2">
                <v-icon :icon="a.documents?.[d.key] ? 'mdi-check-circle' : 'mdi-circle-outline'" :color="a.documents?.[d.key] ? 'success' : undefined" size="small" />
                {{ d.label }}
              </span>
            </td>
            <td class="text-capitalize">{{ a.status.replace('_', ' ') }}</td>
            <td class="text-right">
              <template v-if="a.status !== 'approved' && a.status !== 'rejected' && a.status !== 'withdrawn'">
                <v-btn v-if="auth.can('admissions.edit')" variant="text" size="small" @click="openDocs(a)">Documents</v-btn>
                <v-btn v-if="auth.can('admissions.decide')" variant="text" size="small" color="primary" @click="openApprove(a)">Approve</v-btn>
                <v-btn v-if="auth.can('admissions.decide')" variant="text" size="small" @click="openReject(a)">Reject</v-btn>
              </template>
              <v-btn v-if="auth.can('admissions.delete') && a.status !== 'approved'" variant="text" size="small" color="error" @click="remove(a)">
                Delete
              </v-btn>
            </td>
          </tr>
          <tr v-if="!rows.length">
            <td colspan="6" class="text-medium-emphasis">No applications for this filter.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="newDialog" max-width="640">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">New application</div>
        <v-row>
          <v-col cols="12" sm="6"><v-text-field v-model="form.firstName" label="First name" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="form.lastName" label="Last name" /></v-col>
          <v-col cols="12" sm="6"><v-select v-model="form.gender" :items="[{title:'Female',value:'female'},{title:'Male',value:'male'}]" label="Gender" /></v-col>
          <v-col cols="12" sm="6"><v-select v-model="form.requestedClassId" :items="classItems" label="Class applied for" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="form.dateOfBirth" label="Date of birth (optional)" type="date" /></v-col>
          <v-col cols="12" sm="6"><v-switch v-model="form.boarding" label="Boarding" color="primary" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="form.guardianName" label="Parent or guardian name" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="form.guardianPhone" label="Parent phone" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="form.guardianRelationship" label="Relationship" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="form.previousSchool" label="Previous school (optional)" /></v-col>
        </v-row>
        <v-checkbox v-model="form.consentGiven" color="primary" label="Parent or guardian consent is recorded." />
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="newDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!form.consentGiven" @click="createApplication">Save application</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="docDialog" max-width="440">
      <v-card class="pa-4">
        <div class="text-h6 mb-2">Documents received</div>
        <v-checkbox v-for="d in docLabels" :key="d.key" v-model="docs[d.key]" :label="d.label" color="primary" />
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="docDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" @click="saveDocs">Save</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="approveDialog" max-width="440">
      <v-card class="pa-4">
        <div class="text-h6 mb-2">Approve application</div>
        <div class="text-body-2 text-medium-emphasis mb-3">Approving enrols the learner in the class below.</div>
        <v-select v-model="approveForm.classId" :items="classItems" label="Class" />
        <v-text-field v-model="approveForm.enrolledOn" label="Enrolled on" type="date" />
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="approveDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!approveForm.classId" @click="approve">Approve</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="rejectDialog" max-width="440">
      <v-card class="pa-4">
        <div class="text-h6 mb-2">Reject application</div>
        <v-textarea v-model="rejectReason" label="Reason (at least 3 characters)" rows="3" />
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="rejectDialog = false">Cancel</v-btn>
          <v-btn color="error" :loading="busy" :disabled="rejectReason.trim().length < 3" @click="reject">Reject</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
