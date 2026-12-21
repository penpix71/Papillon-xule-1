<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();

// Roles the school can give. Head teacher and IT admin are chosen by the school, not requested at sign-up.
const roleItems = [
  { title: 'Head teacher', value: 'head_teacher' },
  { title: 'Director of studies', value: 'dos' },
  { title: 'Head of department', value: 'hod' },
  { title: 'Class teacher', value: 'class_teacher' },
  { title: 'Subject teacher', value: 'teacher' },
  { title: 'Bursar', value: 'bursar' },
  { title: 'Registrar', value: 'registrar' },
  { title: 'Nurse', value: 'nurse' },
  { title: 'IT admin', value: 'it_admin' },
];
const roleTitle = (code: string | null) => roleItems.find((r) => r.value === code)?.title ?? code ?? '';

const users = ref<any[]>([]);
const loading = ref(false);
const error = ref('');
const notice = ref('');

const pending = computed(() => users.value.filter((u) => u.status === 'pending'));
const others = computed(() => users.value.filter((u) => u.status !== 'pending'));

const dialog = reactive({
  open: false,
  mode: 'approve' as 'approve' | 'roles',
  user: null as any,
  roles: [] as string[],
  busy: false,
  error: '',
});

// Add a person: staff the school already employs. The account is on straight away, with the starting password set here.
const addDialog = reactive({
  open: false,
  busy: false,
  error: '',
  fullName: '',
  email: '',
  phone: '',
  roles: [] as string[],
  password: '',
  confirm: '',
});

function openAdd() {
  Object.assign(addDialog, { open: true, busy: false, error: '', fullName: '', email: '', phone: '', roles: [], password: '', confirm: '' });
}

const addProblem = computed(() => {
  if (addDialog.fullName.trim().length < 3) return 'Enter the full name.';
  if (!/^\S+@\S+\.\S+$/.test(addDialog.email.trim())) return 'Enter a valid email address.';
  if (!addDialog.roles.length) return 'Choose at least one role.';
  if (addDialog.password.length < 8) return 'The starting password needs at least 8 characters.';
  if (addDialog.password !== addDialog.confirm) return 'The two passwords do not match.';
  return '';
});

async function createAccount() {
  if (addProblem.value) {
    addDialog.error = addProblem.value;
    return;
  }
  addDialog.busy = true;
  addDialog.error = '';
  try {
    const created: any = await api('/users', {
      method: 'POST',
      body: {
        fullName: addDialog.fullName.trim(),
        email: addDialog.email.trim(),
        phone: addDialog.phone.trim() || undefined,
        password: addDialog.password,
        roles: addDialog.roles,
      },
    });
    notice.value = `${created.fullName} can now sign in with the starting password you set.`;
    addDialog.open = false;
    await load();
  } catch (e) {
    addDialog.error = errorMessage(e);
  } finally {
    addDialog.busy = false;
  }
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    users.value = await api<any[]>('/users');
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}

function openApprove(u: any) {
  dialog.mode = 'approve';
  dialog.user = u;
  dialog.roles = u.requestedRole ? [u.requestedRole] : [];
  dialog.error = '';
  dialog.open = true;
}

function openRoles(u: any) {
  dialog.mode = 'roles';
  dialog.user = u;
  dialog.roles = [...(u.roles ?? [])];
  dialog.error = '';
  dialog.open = true;
}

// Approving sets the roles first, then turns the account on. If the roles fail, the account stays pending.
async function confirmDialog() {
  if (!dialog.user || !dialog.roles.length) {
    dialog.error = 'Choose at least one role.';
    return;
  }
  dialog.busy = true;
  dialog.error = '';
  try {
    await api(`/users/${dialog.user.id}/roles`, { method: 'PATCH', body: { roles: dialog.roles } });
    if (dialog.mode === 'approve') {
      await api(`/users/${dialog.user.id}/status`, { method: 'PATCH', body: { status: 'active' } });
      notice.value = `${dialog.user.fullName} can now sign in.`;
    } else {
      notice.value = `Roles updated for ${dialog.user.fullName}.`;
    }
    dialog.open = false;
    await load();
  } catch (e) {
    dialog.error = errorMessage(e);
  } finally {
    dialog.busy = false;
  }
}

async function setStatus(u: any, status: 'active' | 'disabled') {
  error.value = '';
  notice.value = '';
  try {
    await api(`/users/${u.id}/status`, { method: 'PATCH', body: { status } });
    notice.value = status === 'active' ? `${u.fullName} is switched on.` : `${u.fullName} is switched off.`;
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

const statusColor = (s: string) => (s === 'active' ? 'success' : s === 'pending' ? 'primary' : 'error');
const statusLabel = (s: string) => (s === 'active' ? 'Active' : s === 'pending' ? 'Waiting for approval' : 'Switched off');

onMounted(() => {
  if (auth.can('users.view')) load();
});
</script>

<template>
  <Gate perm="users.view">
    <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-5">
      <div>
        <h1 class="text-h5 mb-1">People and access</h1>
        <div class="text-body-2" style="color: var(--xule-muted)">
          Approve sign-up requests, choose what each person can do, and switch accounts on or off.
        </div>
      </div>
      <v-btn v-if="auth.can('users.edit')" color="primary" variant="flat" @click="openAdd">Add a person</v-btn>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-4" closable @click:close="error = ''">{{ error }}</v-alert>
    <v-alert v-if="notice" type="success" variant="tonal" class="mb-4" closable @click:close="notice = ''">{{ notice }}</v-alert>

    <v-card class="pa-4 mb-5">
      <div class="d-flex align-center mb-3">
        <h2 class="text-subtitle-1 font-weight-bold">Waiting for approval</h2>
        <v-chip v-if="pending.length" size="small" color="primary" variant="flat" class="ml-2">{{ pending.length }}</v-chip>
      </div>
      <v-table v-if="pending.length">
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Asked for</th>
            <th>Note</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in pending" :key="u.id">
            <td>{{ u.fullName }}</td>
            <td>{{ u.email }}</td>
            <td>{{ roleTitle(u.requestedRole) }}</td>
            <td class="text-medium-emphasis">{{ u.signupNote || '—' }}</td>
            <td class="text-right">
              <div class="d-flex justify-end ga-2 flex-wrap">
                <v-btn v-if="auth.can('users.edit')" color="primary" variant="flat" size="small" @click="openApprove(u)">Approve</v-btn>
                <v-btn v-if="auth.can('users.edit')" color="error" variant="text" size="small" @click="setStatus(u, 'disabled')">Decline</v-btn>
              </div>
            </td>
          </tr>
        </tbody>
      </v-table>
      <div v-else class="text-medium-emphasis">No requests are waiting.</div>
    </v-card>

    <v-card class="pa-4">
      <h2 class="text-subtitle-1 font-weight-bold mb-3">All accounts</h2>
      <v-table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Roles</th>
            <th>Status</th>
            <th>Last sign-in</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in others" :key="u.id">
            <td>
              <div class="font-weight-medium">{{ u.fullName }}</div>
              <div class="text-caption text-medium-emphasis">{{ u.email }}</div>
            </td>
            <td>
              <div class="d-flex flex-wrap ga-1">
                <v-chip v-for="r in u.roles" :key="r" size="x-small" variant="tonal">{{ roleTitle(r) }}</v-chip>
                <span v-if="!u.roles.length" class="text-medium-emphasis">None</span>
              </div>
            </td>
            <td>
              <v-chip size="small" :color="statusColor(u.status)" variant="tonal">{{ statusLabel(u.status) }}</v-chip>
            </td>
            <td>{{ u.lastLoginAt ? shortDate(u.lastLoginAt) : 'Never' }}</td>
            <td class="text-right">
              <div class="d-flex justify-end ga-1 flex-wrap">
                <v-btn v-if="auth.can('users.edit')" variant="text" size="small" class="text-primary" @click="openRoles(u)">Roles</v-btn>
                <v-btn
                  v-if="auth.can('users.edit') && u.id !== auth.userId"
                  variant="text"
                  size="small"
                  :color="u.status === 'active' ? 'error' : undefined"
                  :class="u.status === 'active' ? '' : 'text-primary'"
                  @click="setStatus(u, u.status === 'active' ? 'disabled' : 'active')"
                >
                  {{ u.status === 'active' ? 'Switch off' : 'Switch on' }}
                </v-btn>
              </div>
            </td>
          </tr>
          <tr v-if="!loading && !others.length">
            <td colspan="5" class="text-medium-emphasis">No accounts yet.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="dialog.open" max-width="520">
      <v-card class="pa-4">
        <h2 class="text-h6 mb-1">
          {{ dialog.mode === 'approve' ? `Approve ${dialog.user?.fullName}` : `Roles for ${dialog.user?.fullName}` }}
        </h2>
        <div class="text-body-2 mb-4" style="color: var(--xule-muted)">
          {{
            dialog.mode === 'approve'
              ? `They asked for ${roleTitle(dialog.user?.requestedRole)}. Choose the roles to give. Approval turns the account on.`
              : 'Choose the roles this person holds. Each role sets what they can see and do.'
          }}
        </div>
        <v-alert v-if="dialog.error" type="error" variant="tonal" class="mb-3">{{ dialog.error }}</v-alert>
        <v-select
          v-model="dialog.roles"
          :items="roleItems"
          label="Roles"
          multiple
          chips
          closable-chips
          clearable
        />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" class="text-primary" @click="dialog.open = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="dialog.busy" @click="confirmDialog">
            {{ dialog.mode === 'approve' ? 'Approve' : 'Save roles' }}
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="addDialog.open" max-width="560">
      <v-card class="pa-4">
        <h2 class="text-h6 mb-1">Add a person</h2>
        <div class="text-body-2 mb-4" style="color: var(--xule-muted)">
          For staff the school already employs. The account is on straight away. Sign-up requests are approved above.
        </div>
        <v-alert v-if="addDialog.error" type="error" variant="tonal" class="mb-3">{{ addDialog.error }}</v-alert>
        <v-text-field v-model="addDialog.fullName" label="Full name" autocomplete="off" />
        <v-text-field v-model="addDialog.email" label="Email" type="email" autocomplete="off" />
        <v-text-field v-model="addDialog.phone" label="Phone (optional)" autocomplete="off" />
        <v-select v-model="addDialog.roles" :items="roleItems" label="Roles" multiple chips closable-chips clearable />
        <v-text-field
          v-model="addDialog.password"
          label="Starting password"
          type="password"
          hint="At least 8 characters"
          persistent-hint
          autocomplete="new-password"
        />
        <v-text-field v-model="addDialog.confirm" label="Confirm starting password" type="password" autocomplete="new-password" />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" class="text-primary" @click="addDialog.open = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="addDialog.busy" @click="createAccount">Add person</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
