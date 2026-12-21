<script setup lang="ts">
const route = useRoute();
const api = useApi();
const auth = useAuthStore();
const id = String(route.params.id);

const learner = ref<any>(null);
const classes = ref<any[]>([]);
const error = ref('');
const info = ref('');
const canEdit = computed(() => auth.can('learners.edit'));

const STATUSES = [
  { title: 'Active', value: 'active' },
  { title: 'Transferred out', value: 'transferred' },
  { title: 'Left the school', value: 'left' },
  { title: 'Graduated', value: 'graduated' },
];
const RELATIONSHIPS = ['Mother', 'Father', 'Guardian', 'Grandmother', 'Grandfather', 'Uncle', 'Aunt', 'Sibling', 'Sponsor'];

const medForm = reactive({
  bloodGroup: '',
  allergies: '',
  conditions: '',
  medication: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  notes: '',
});

async function loadLearner() {
  learner.value = await api(`/learners/${id}`);
}

onMounted(async () => {
  if (!auth.can('learners.view')) return;
  try {
    await loadLearner();
  } catch (e) {
    error.value = errorMessage(e);
  }
  // Medical records are only for the nurse and head teacher. Reading them is logged on the server.
  if (auth.can('medical.view')) {
    try {
      const m = await api<any>(`/learners/${id}/medical`);
      if (m) for (const k of Object.keys(medForm) as (keyof typeof medForm)[]) medForm[k] = m[k] ?? '';
    } catch (e) {
      error.value = errorMessage(e);
    }
  }
});

// Learner details: names, date of birth, boarding, previous school, class and status.
const detailDialog = reactive({
  open: false,
  busy: false,
  error: '',
  firstName: '',
  lastName: '',
  otherNames: '',
  dateOfBirth: '',
  boarding: false,
  previousSchool: '',
  classId: '',
  status: 'active',
});
const detailProblem = computed(() => {
  if (detailDialog.firstName.trim().length < 2) return 'Enter the first name.';
  if (detailDialog.lastName.trim().length < 2) return 'Enter the last name.';
  return '';
});

async function openDetails() {
  const l = learner.value;
  Object.assign(detailDialog, {
    open: true,
    busy: false,
    error: '',
    firstName: l.firstName ?? '',
    lastName: l.lastName ?? '',
    otherNames: l.otherNames ?? '',
    dateOfBirth: String(l.dateOfBirth ?? '').slice(0, 10),
    boarding: !!l.boarding,
    previousSchool: l.previousSchool ?? '',
    classId: l.classId ?? '',
    status: l.status ?? 'active',
  });
  try {
    classes.value = await api<any[]>('/school/classes');
  } catch (e) {
    detailDialog.error = errorMessage(e);
  }
}

async function saveDetails() {
  if (detailProblem.value) {
    detailDialog.error = detailProblem.value;
    return;
  }
  detailDialog.busy = true;
  detailDialog.error = '';
  try {
    const body: Record<string, unknown> = {
      firstName: detailDialog.firstName.trim(),
      lastName: detailDialog.lastName.trim(),
      otherNames: detailDialog.otherNames.trim(),
      boarding: detailDialog.boarding,
      previousSchool: detailDialog.previousSchool.trim(),
    };
    if (detailDialog.dateOfBirth) body.dateOfBirth = detailDialog.dateOfBirth;
    await api(`/learners/${id}`, { method: 'PATCH', body });
    // Class moves and status changes have their own routes, so they are sent only when they changed.
    if (detailDialog.classId && detailDialog.classId !== learner.value.classId) {
      await api(`/learners/${id}/transfer`, { method: 'POST', body: { classId: detailDialog.classId } });
    }
    if (detailDialog.status !== learner.value.status) {
      await api(`/learners/${id}/status`, { method: 'PATCH', body: { status: detailDialog.status } });
    }
    info.value = 'Learner details saved.';
    detailDialog.open = false;
    await loadLearner();
  } catch (e) {
    detailDialog.error = errorMessage(e);
    await loadLearner().catch(() => {});
  } finally {
    detailDialog.busy = false;
  }
}

// Guardians: add one, or change phone, email, primary and SMS settings. Names and relationship are fixed once added.
const guardianDialog = reactive({
  open: false,
  busy: false,
  error: '',
  mode: 'add' as 'add' | 'edit',
  id: '',
  name: '',
  relationship: 'Mother',
  phone: '',
  email: '',
  isPrimary: false,
  receivesSms: true,
});
const guardianProblem = computed(() => {
  if (guardianDialog.mode === 'add') {
    if (guardianDialog.name.trim().length < 3) return 'Enter the guardian\u2019s full name.';
    if (guardianDialog.relationship.trim().length < 3) return 'Enter how they are related to the learner.';
  }
  if (guardianDialog.phone.trim().length < 9) return 'Enter a phone number, such as 0700 000 000.';
  if (guardianDialog.email.trim() && !/^\S+@\S+\.\S+$/.test(guardianDialog.email.trim())) return 'Enter a valid email address, or leave it empty.';
  return '';
});

function openAddGuardian() {
  Object.assign(guardianDialog, {
    open: true,
    busy: false,
    error: '',
    mode: 'add',
    id: '',
    name: '',
    relationship: 'Mother',
    phone: '',
    email: '',
    isPrimary: !(learner.value.guardians?.length),
    receivesSms: true,
  });
}

function openEditGuardian(g: any) {
  Object.assign(guardianDialog, {
    open: true,
    busy: false,
    error: '',
    mode: 'edit',
    id: g.id,
    name: g.name ?? '',
    relationship: g.relationship ?? '',
    phone: g.phone ?? '',
    email: g.email ?? '',
    isPrimary: !!g.isPrimary,
    receivesSms: !!g.receivesSms,
  });
}

async function saveGuardian() {
  if (guardianProblem.value) {
    guardianDialog.error = guardianProblem.value;
    return;
  }
  guardianDialog.busy = true;
  guardianDialog.error = '';
  try {
    const email = guardianDialog.email.trim();
    if (guardianDialog.mode === 'add') {
      await api(`/learners/${id}/guardians`, {
        method: 'POST',
        body: {
          name: guardianDialog.name.trim(),
          relationship: guardianDialog.relationship.trim(),
          phone: guardianDialog.phone.trim(),
          email: email || undefined,
          isPrimary: guardianDialog.isPrimary,
          receivesSms: guardianDialog.receivesSms,
        },
      });
      info.value = `${guardianDialog.name.trim()} is added as a guardian.`;
    } else {
      await api(`/learners/${id}/guardians/${guardianDialog.id}`, {
        method: 'PATCH',
        body: {
          phone: guardianDialog.phone.trim(),
          email,
          isPrimary: guardianDialog.isPrimary,
          receivesSms: guardianDialog.receivesSms,
        },
      });
      info.value = 'Guardian details saved.';
    }
    guardianDialog.open = false;
    await loadLearner();
  } catch (e) {
    guardianDialog.error = errorMessage(e);
  } finally {
    guardianDialog.busy = false;
  }
}

async function saveMedical() {
  error.value = '';
  info.value = '';
  try {
    const body = Object.fromEntries(Object.entries(medForm).map(([k, v]) => [k, v === '' ? undefined : v]));
    await api(`/learners/${id}/medical`, { method: 'PUT', body });
    info.value = 'Medical record saved.';
  } catch (e) {
    error.value = errorMessage(e);
  }
}
</script>

<template>
  <Gate perm="learners.view">
    <div class="d-flex flex-wrap align-center mb-4 ga-3">
      <v-btn variant="text" icon="mdi-arrow-left" to="/learners" aria-label="Back to learners" />
      <div class="ml-2 mr-auto">
        <h1 class="text-h5">{{ learner ? `${learner.lastName} ${learner.firstName}` : 'Learner' }}</h1>
        <div v-if="learner" class="text-body-2 text-medium-emphasis">
          {{ learner.admissionNo }} · {{ learner.className ?? 'No class' }} · {{ learner.boarding ? 'Boarding' : 'Day' }} ·
          <span class="text-capitalize">{{ learner.status }}</span>
        </div>
      </div>
      <v-btn v-if="canEdit && learner" color="primary" variant="flat" @click="openDetails">Edit details</v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3" closable @click:close="error = ''">{{ error }}</v-alert>
    <v-alert v-if="info" type="success" variant="tonal" class="mb-3" closable @click:close="info = ''">{{ info }}</v-alert>

    <v-row v-if="learner">
      <v-col cols="12" md="6">
        <v-card class="pa-4">
          <div class="text-subtitle-1 font-weight-medium mb-2">Details</div>
          <v-list density="compact" lines="one">
            <v-list-item title="Gender" :subtitle="learner.gender" class="text-capitalize" />
            <v-list-item title="Date of birth" :subtitle="shortDate(learner.dateOfBirth)" />
            <v-list-item title="Enrolled" :subtitle="shortDate(learner.enrolledOn)" />
            <v-list-item title="Previous school" :subtitle="learner.previousSchool ?? '—'" />
          </v-list>
        </v-card>
      </v-col>
      <v-col cols="12" md="6">
        <v-card class="pa-4">
          <div class="d-flex align-center mb-2">
            <div class="text-subtitle-1 font-weight-medium mr-auto">Parents and guardians</div>
            <v-btn v-if="canEdit" variant="text" size="small" class="text-primary" prepend-icon="mdi-plus" @click="openAddGuardian">
              Add guardian
            </v-btn>
          </div>
          <v-list density="compact">
            <v-list-item
              v-for="g in learner.guardians"
              :key="g.id"
              :title="`${g.name} (${g.relationship})${g.isPrimary ? ' · primary' : ''}`"
              :subtitle="`${g.phone ?? '—'}${g.email ? ' · ' + g.email : ''}${g.receivesSms ? ' · receives SMS' : ''}`"
            >
              <template v-if="canEdit" #append>
                <v-btn variant="text" size="small" class="text-primary" @click="openEditGuardian(g)">Edit</v-btn>
              </template>
            </v-list-item>
            <v-list-item v-if="!learner.guardians?.length" title="No guardians recorded" />
          </v-list>
        </v-card>
      </v-col>

      <v-col v-if="auth.can('medical.view')" cols="12">
        <v-card class="pa-4">
          <div class="d-flex align-center mb-3">
            <div class="text-subtitle-1 font-weight-medium mr-auto">Medical record</div>
            <v-chip size="small" variant="tonal" prepend-icon="mdi-eye">Every view is logged</v-chip>
          </div>
          <v-row>
            <v-col cols="12" md="3"><v-text-field v-model="medForm.bloodGroup" label="Blood group" :disabled="!auth.can('medical.edit')" /></v-col>
            <v-col cols="12" md="9"><v-text-field v-model="medForm.allergies" label="Allergies" :disabled="!auth.can('medical.edit')" /></v-col>
            <v-col cols="12" md="6"><v-text-field v-model="medForm.conditions" label="Conditions" :disabled="!auth.can('medical.edit')" /></v-col>
            <v-col cols="12" md="6"><v-text-field v-model="medForm.medication" label="Medication" :disabled="!auth.can('medical.edit')" /></v-col>
            <v-col cols="12" md="6"><v-text-field v-model="medForm.emergencyContactName" label="Emergency contact" :disabled="!auth.can('medical.edit')" /></v-col>
            <v-col cols="12" md="6"><v-text-field v-model="medForm.emergencyContactPhone" label="Emergency phone" :disabled="!auth.can('medical.edit')" /></v-col>
            <v-col cols="12"><v-textarea v-model="medForm.notes" label="Notes" rows="2" :disabled="!auth.can('medical.edit')" /></v-col>
          </v-row>
          <div v-if="auth.can('medical.edit')" class="d-flex justify-end">
            <v-btn color="primary" @click="saveMedical">Save medical record</v-btn>
          </div>
        </v-card>
      </v-col>
    </v-row>

    <!-- Edit learner details -->
    <v-dialog v-model="detailDialog.open" max-width="600">
      <v-card class="pa-4">
        <h2 class="text-h6 mb-1">Edit learner details</h2>
        <div class="text-body-2 mb-4" style="color: var(--xule-muted)">
          Moving class or changing status is recorded in the audit log, and the admission number stays the same.
        </div>
        <v-alert v-if="detailDialog.error" type="error" variant="tonal" class="mb-3">{{ detailDialog.error }}</v-alert>
        <div class="d-flex ga-3 flex-wrap">
          <v-text-field v-model="detailDialog.firstName" label="First name" style="min-width: 200px; flex: 1" />
          <v-text-field v-model="detailDialog.lastName" label="Last name" style="min-width: 200px; flex: 1" />
        </div>
        <v-text-field v-model="detailDialog.otherNames" label="Other names (optional)" />
        <div class="d-flex ga-3 flex-wrap">
          <v-text-field v-model="detailDialog.dateOfBirth" label="Date of birth" type="date" style="min-width: 200px; flex: 1" />
          <v-select
            v-model="detailDialog.boarding"
            :items="[
              { title: 'Day learner', value: false },
              { title: 'Boarding learner', value: true },
            ]"
            label="Boarding"
            style="min-width: 200px; flex: 1"
          />
        </div>
        <v-text-field v-model="detailDialog.previousSchool" label="Previous school (optional)" />
        <div class="d-flex ga-3 flex-wrap">
          <v-select
            v-model="detailDialog.classId"
            :items="classes.map((c) => ({ title: `${c.name}`, value: c.id }))"
            label="Class"
            style="min-width: 200px; flex: 1"
          />
          <v-select v-model="detailDialog.status" :items="STATUSES" label="Status" style="min-width: 200px; flex: 1" />
        </div>
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" class="text-primary" @click="detailDialog.open = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="detailDialog.busy" @click="saveDetails">Save details</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Add or edit a guardian -->
    <v-dialog v-model="guardianDialog.open" max-width="560">
      <v-card class="pa-4">
        <h2 class="text-h6 mb-1">{{ guardianDialog.mode === 'add' ? 'Add a guardian' : `Edit ${guardianDialog.name}` }}</h2>
        <div class="text-body-2 mb-4" style="color: var(--xule-muted)">
          {{
            guardianDialog.mode === 'add'
              ? 'The primary guardian is the one the school contacts first. Messages go to guardians who receive SMS.'
              : `${guardianDialog.relationship}. The name and relationship cannot be changed here.`
          }}
        </div>
        <v-alert v-if="guardianDialog.error" type="error" variant="tonal" class="mb-3">{{ guardianDialog.error }}</v-alert>
        <template v-if="guardianDialog.mode === 'add'">
          <v-text-field v-model="guardianDialog.name" label="Full name" />
          <v-combobox v-model="guardianDialog.relationship" :items="RELATIONSHIPS" label="Relationship to the learner" />
        </template>
        <v-text-field v-model="guardianDialog.phone" label="Phone" hint="Ugandan number, such as 0700 000 000" persistent-hint />
        <v-text-field v-model="guardianDialog.email" label="Email (optional)" type="email" />
        <v-checkbox v-model="guardianDialog.isPrimary" label="Primary guardian" density="compact" hide-details />
        <v-checkbox v-model="guardianDialog.receivesSms" label="Receives SMS about the learner" density="compact" hide-details />
        <div class="d-flex justify-end ga-2 mt-3">
          <v-btn variant="text" class="text-primary" @click="guardianDialog.open = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="guardianDialog.busy" @click="saveGuardian">
            {{ guardianDialog.mode === 'add' ? 'Add guardian' : 'Save guardian' }}
          </v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
