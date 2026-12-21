<script setup lang="ts">
// Per-page, per-role access. Each switch is one grant. Fixed rules are shown but cannot be changed.
const api = useApi();
const auth = useAuthStore();
const matrix = ref<any>(null);
const role = ref('bursar');
const error = ref('');
const info = ref('');
const saving = ref<string | null>(null);

const roleItems = [
  { title: 'Head teacher', value: 'head_teacher' },
  { title: 'DOS', value: 'dos' },
  { title: 'HOD', value: 'hod' },
  { title: 'Class teacher', value: 'class_teacher' },
  { title: 'Teacher', value: 'teacher' },
  { title: 'Bursar', value: 'bursar' },
  { title: 'Registrar', value: 'registrar' },
  { title: 'Nurse', value: 'nurse' },
  { title: 'IT admin', value: 'it_admin' },
];

async function load() {
  error.value = '';
  try {
    matrix.value = await api('/access/matrix');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

// A permission is fixed when the separation rules rule the role out, whatever the admin sets.
function isFixed(r: string, permission: string) {
  const restricted = matrix.value?.fixed?.restricted?.[permission] as string[] | undefined;
  if (restricted && !restricted.includes(r)) return true;
  return !!matrix.value?.fixed?.denied?.[r]?.includes(permission);
}

function granted(r: string, permission: string) {
  return !!matrix.value?.grants?.[r]?.[permission];
}

async function toggle(permission: string, value: boolean | null) {
  error.value = '';
  info.value = '';
  saving.value = permission;
  try {
    await api('/access/grants', {
      method: 'PUT',
      body: { changes: [{ roleCode: role.value, permission, granted: !!value }] },
    });
    info.value = `Changed ${permission} for this role. The change is in the audit log.`;
    await load();
  } catch (e) {
    error.value = errorMessage(e);
    await load();
  } finally {
    saving.value = null;
  }
}

onMounted(() => {
  if (auth.can('users.view')) load();
});
</script>

<template>
  <Gate perm="users.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Access by page</h1>
      <v-select v-model="role" :items="roleItems" label="Role" hide-details style="min-width: 220px" />
    </div>
    <div class="text-body-2 text-medium-emphasis mb-3">
      Each switch is one permission for this role. Changes apply straight away. Fixed rules cannot be changed by anyone.
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <v-row v-if="matrix">
      <v-col v-for="p in matrix.pages" :key="p.page" cols="12" md="6" lg="4">
        <v-card class="pa-3 h-100">
          <div class="text-subtitle-1 font-weight-medium text-capitalize mb-1">{{ p.page }}</div>
          <v-switch
            v-for="action in p.actions"
            :key="`${p.page}.${action}`"
            :model-value="granted(role, `${p.page}.${action}`)"
            :label="action"
            :loading="saving === `${p.page}.${action}`"
            :disabled="isFixed(role, `${p.page}.${action}`) || !!saving"
            :hint="isFixed(role, `${p.page}.${action}`) ? 'Fixed by a rule' : ''"
            persistent-hint
            density="compact"
            color="primary"
            inset
            @update:model-value="(v: boolean | null) => toggle(`${p.page}.${action}`, v)"
          />
        </v-card>
      </v-col>
    </v-row>
    <v-card v-if="matrix" class="pa-4 mt-4">
      <div class="text-subtitle-1 font-weight-medium mb-2">Fixed rules for every role</div>
      <ul class="text-body-2">
        <li>Only the DOS or head teacher can lock or reopen marks.</li>
        <li>The bursar cannot edit marks. Teachers and class teachers cannot edit fees.</li>
        <li>Every editable page keeps at least one role that can edit it.</li>
        <li>Nobody approves their own expense.</li>
        <li>Audit records cannot be changed by anyone.</li>
      </ul>
    </v-card>
  </Gate>
</template>
