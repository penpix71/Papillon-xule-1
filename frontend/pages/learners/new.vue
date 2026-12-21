<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const classes = ref<any[]>([]);
const error = ref('');
const busy = ref(false);

const form = reactive({
  firstName: '',
  lastName: '',
  otherNames: '',
  gender: 'female',
  dateOfBirth: '',
  classId: '' as string,
  boarding: false,
  previousSchool: '',
  enrolledOn: todayIso(),
  consentGiven: false,
  guardianName: '',
  guardianRelationship: 'Father',
  guardianPhone: '',
  guardianEmail: '',
});

const classItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));
const genders = [
  { title: 'Female', value: 'female' },
  { title: 'Male', value: 'male' },
];
const relationships = ['Father', 'Mother', 'Guardian', 'Sponsor', 'Uncle', 'Aunt', 'Grandparent', 'Other'];

async function submit() {
  error.value = '';
  if (!form.consentGiven) {
    error.value = 'Parent or guardian consent must be recorded before a learner is enrolled.';
    return;
  }
  busy.value = true;
  try {
    const created = await api('/learners', {
      method: 'POST',
      body: {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        otherNames: form.otherNames.trim() || undefined,
        gender: form.gender,
        dateOfBirth: form.dateOfBirth || undefined,
        classId: form.classId,
        boarding: form.boarding,
        previousSchool: form.previousSchool.trim() || undefined,
        enrolledOn: form.enrolledOn || undefined,
        consentGiven: true,
        guardians: [
          {
            name: form.guardianName.trim(),
            relationship: form.guardianRelationship,
            phone: form.guardianPhone.trim(),
            email: form.guardianEmail.trim() || undefined,
            isPrimary: true,
            receivesSms: true,
          },
        ],
      },
    });
    await navigateTo(`/learners/${created.id}`);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

onMounted(async () => {
  if (!auth.can('learners.edit')) return;
  try {
    classes.value = await api('/school/classes');
  } catch (e) {
    error.value = errorMessage(e);
  }
});
</script>

<template>
  <Gate perm="learners.edit">
    <div class="d-flex align-center mb-4">
      <v-btn variant="text" icon="mdi-arrow-left" to="/learners" aria-label="Back to learners" />
      <h1 class="text-h5 ml-2">Enrol learner</h1>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-4">{{ error }}</v-alert>
    <form @submit.prevent="submit">
      <v-card class="pa-4 mb-4">
        <div class="text-subtitle-1 font-weight-medium mb-3">Learner</div>
        <v-row>
          <v-col cols="12" md="6"><v-text-field v-model="form.firstName" label="First name" required /></v-col>
          <v-col cols="12" md="6"><v-text-field v-model="form.lastName" label="Last name" required /></v-col>
          <v-col cols="12" md="6"><v-text-field v-model="form.otherNames" label="Other names (optional)" /></v-col>
          <v-col cols="12" md="6"><v-select v-model="form.gender" :items="genders" label="Gender" required /></v-col>
          <v-col cols="12" md="6">
            <v-text-field v-model="form.dateOfBirth" label="Date of birth" type="date" hint="Optional" persistent-hint />
          </v-col>
          <v-col cols="12" md="6"><v-select v-model="form.classId" :items="classItems" label="Class" required /></v-col>
          <v-col cols="12" md="6"><v-text-field v-model="form.enrolledOn" label="Enrolled on" type="date" /></v-col>
          <v-col cols="12" md="6"><v-switch v-model="form.boarding" label="Boarding" color="primary" /></v-col>
          <v-col cols="12"><v-text-field v-model="form.previousSchool" label="Previous school (optional)" /></v-col>
        </v-row>
      </v-card>

      <v-card class="pa-4 mb-4">
        <div class="text-subtitle-1 font-weight-medium mb-3">Main parent or guardian</div>
        <v-row>
          <v-col cols="12" md="6"><v-text-field v-model="form.guardianName" label="Full name" required /></v-col>
          <v-col cols="12" md="6"><v-select v-model="form.guardianRelationship" :items="relationships" label="Relationship" required /></v-col>
          <v-col cols="12" md="6">
            <v-text-field v-model="form.guardianPhone" label="Phone" placeholder="0772 110 200" hint="Saved as +256 for SMS" persistent-hint required />
          </v-col>
          <v-col cols="12" md="6"><v-text-field v-model="form.guardianEmail" label="Email (optional)" type="email" /></v-col>
        </v-row>
      </v-card>

      <v-card class="pa-4 mb-4">
        <v-checkbox
          v-model="form.consentGiven"
          color="primary"
          label="A parent or guardian has given consent for this learner to be enrolled and for SMS about the learner."
        />
      </v-card>

      <div class="d-flex justify-end ga-2">
        <v-btn variant="text" to="/learners">Cancel</v-btn>
        <v-btn type="submit" color="primary" :loading="busy">Enrol learner</v-btn>
      </div>
    </form>
  </Gate>
</template>
