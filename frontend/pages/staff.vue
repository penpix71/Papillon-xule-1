<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();

const tab = ref<'staff' | 'leave'>('staff');
const error = ref('');
const info = ref('');
const busy = ref(false);

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const EMPLOYMENT = [
  { title: 'Permanent', value: 'permanent' },
  { title: 'Contract', value: 'contract' },
  { title: 'Part time', value: 'part_time' },
  { title: 'Temporary', value: 'temporary' },
];
const LEAVE_TYPES = [
  { title: 'Annual', value: 'annual' },
  { title: 'Study', value: 'study' },
  { title: 'Maternity', value: 'maternity' },
  { title: 'Paternity', value: 'paternity' },
  { title: 'Other', value: 'other' },
];
const STAFF_FILTER = [
  { title: 'All staff', value: null },
  { title: 'Employed', value: 'active' },
  { title: 'Ended', value: 'ended' },
];
const LEAVE_FILTER = [
  { title: 'All requests', value: null },
  { title: 'Pending', value: 'pending' },
  { title: 'Approved', value: 'approved' },
  { title: 'Declined', value: 'declined' },
];

// Staff
const staff = ref<any[]>([]);
const activeStaff = ref<any[]>([]);
const staffFilter = ref<string | null>(null);
const staffDialog = ref(false);
const editingId = ref<string | null>(null);
const staffForm = reactive({
  staffNo: '',
  fullName: '',
  department: '',
  post: '',
  employmentType: 'permanent',
  startDate: '',
  endDate: '',
  nssfNo: '',
  tin: '',
});
const staffValid = computed(
  () =>
    staffForm.fullName.trim().length >= 3 &&
    staffForm.department.trim().length >= 2 &&
    staffForm.post.trim().length >= 2 &&
    ISO.test(staffForm.startDate) &&
    (!staffForm.endDate || (ISO.test(staffForm.endDate) && staffForm.endDate >= staffForm.startDate)),
);

// Leave
const leave = ref<any[]>([]);
const leaveFilter = ref<string | null>(null);
const leaveDialog = ref(false);
const leaveForm = reactive({ staffId: null as string | null, type: 'annual', startDate: '', endDate: '' });
const leaveValid = computed(
  () => !!leaveForm.staffId && ISO.test(leaveForm.startDate) && ISO.test(leaveForm.endDate) && leaveForm.endDate >= leaveForm.startDate,
);
const staffItems = computed(() => activeStaff.value.map((s) => ({ title: `${s.fullName} (${s.staffNo})`, value: s.id })));

// Share a note
const shareDialog = ref(false);
const shareForm = reactive({ toRoles: [] as string[], title: '', body: '' });
const shareValid = computed(() => shareForm.toRoles.length > 0 && shareForm.title.trim().length >= 3 && shareForm.body.trim().length >= 1);

async function loadStaff() {
  try {
    staff.value = await api<any[]>('/hr/staff', { query: { status: staffFilter.value ?? undefined } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadActiveStaff() {
  try {
    activeStaff.value = await api<any[]>('/hr/staff', { query: { status: 'active' } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadLeave() {
  try {
    leave.value = await api<any[]>('/hr/leave', { query: { status: leaveFilter.value ?? undefined } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openStaff(row?: any) {
  error.value = '';
  editingId.value = row?.id ?? null;
  Object.assign(staffForm, {
    staffNo: row?.staffNo ?? '',
    fullName: row?.fullName ?? '',
    department: row?.department ?? '',
    post: row?.post ?? '',
    employmentType: row?.employmentType ?? 'permanent',
    startDate: row?.startDate ?? '',
    endDate: row?.endDate ?? '',
    nssfNo: row?.nssfNo ?? '',
    tin: row?.tin ?? '',
  });
  staffDialog.value = true;
}

async function saveStaff() {
  error.value = '';
  info.value = '';
  busy.value = true;
  // A blank optional field is sent as null, which clears it on an edit. A blank staff number is left out, so the school gets one made for it.
  const body: Record<string, unknown> = {
    fullName: staffForm.fullName.trim(),
    department: staffForm.department.trim(),
    post: staffForm.post.trim(),
    employmentType: staffForm.employmentType,
    startDate: staffForm.startDate,
    endDate: staffForm.endDate || null,
    nssfNo: staffForm.nssfNo.trim() || null,
    tin: staffForm.tin.trim() || null,
  };
  if (staffForm.staffNo.trim()) body.staffNo = staffForm.staffNo.trim();
  try {
    if (editingId.value) {
      await api(`/hr/staff/${editingId.value}`, { method: 'PATCH', body });
      info.value = 'Staff record saved.';
    } else {
      const res = await api<any>('/hr/staff', { method: 'POST', body });
      info.value = `Added ${res.fullName} as ${res.staffNo}.`;
    }
    staffDialog.value = false;
    await Promise.all([loadStaff(), loadActiveStaff()]);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

function openLeave() {
  error.value = '';
  Object.assign(leaveForm, { staffId: null, type: 'annual', startDate: '', endDate: '' });
  leaveDialog.value = true;
}

async function requestLeave() {
  error.value = '';
  info.value = '';
  busy.value = true;
  try {
    const res = await api<any>('/hr/leave', {
      method: 'POST',
      body: { staffId: leaveForm.staffId, type: leaveForm.type, startDate: leaveForm.startDate, endDate: leaveForm.endDate },
    });
    leaveDialog.value = false;
    info.value = `Leave requested for ${res.days} ${res.days === 1 ? 'day' : 'days'}.`;
    await loadLeave();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function decide(row: any, decision: 'approve' | 'decline') {
  error.value = '';
  info.value = '';
  try {
    await api(`/hr/leave/${row.id}/${decision}`, { method: 'POST' });
    info.value = `Leave ${decision === 'approve' ? 'approved' : 'declined'} for ${row.staffName}.`;
    await loadLeave();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openShare() {
  error.value = '';
  Object.assign(shareForm, { toRoles: [], title: '', body: '' });
  shareDialog.value = true;
}

async function shareNote() {
  error.value = '';
  info.value = '';
  busy.value = true;
  try {
    await api('/hr/shares', {
      method: 'POST',
      body: { toRoles: shareForm.toRoles, title: shareForm.title.trim(), body: shareForm.body.trim() },
    });
    shareDialog.value = false;
    info.value = 'Note sent to the inbox of those roles. No SMS or email was sent.';
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function printList() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/hr/staff/print', { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, 'staff-list.pdf');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function exportCsv() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/hr/staff/export.csv', { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, 'staff.csv');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

watch(staffFilter, loadStaff);
watch(leaveFilter, loadLeave);

onMounted(async () => {
  if (!auth.can('hr.view')) return;
  await Promise.all([loadStaff(), loadActiveStaff(), loadLeave()]);
});
</script>

<template>
  <Gate perm="hr.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Staff and leave</h1>
      <template v-if="tab === 'staff'">
        <v-btn v-if="auth.can('hr.edit')" color="primary" prepend-icon="mdi-account-plus" @click="openStaff()">Add staff</v-btn>
        <v-btn v-if="auth.can('hr.print')" variant="outlined" prepend-icon="mdi-file-pdf-box" :disabled="billing.frozen" @click="printList">
          Print list
        </v-btn>
        <v-btn v-if="auth.can('hr.save')" variant="outlined" prepend-icon="mdi-file-delimited" :disabled="billing.frozen" @click="exportCsv">
          Export CSV
        </v-btn>
      </template>
      <template v-else>
        <v-btn v-if="auth.can('hr.edit')" color="primary" prepend-icon="mdi-calendar-plus" @click="openLeave">Request leave</v-btn>
      </template>
      <v-btn v-if="auth.can('hr.share')" variant="outlined" prepend-icon="mdi-share-variant" @click="openShare">Share note</v-btn>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>
    <v-alert v-if="billing.frozen" type="info" variant="tonal" class="mb-3">
      Printing and exports are paused until the school’s subscription balance is cleared.
    </v-alert>

    <v-tabs v-model="tab" color="primary" class="mb-2">
      <v-tab value="staff">Staff</v-tab>
      <v-tab value="leave">Leave</v-tab>
    </v-tabs>

    <template v-if="tab === 'staff'">
      <v-card class="mb-4">
        <v-card-text>
          <v-select v-model="staffFilter" :items="STAFF_FILTER" label="Show" hide-details style="max-width: 240px" />
        </v-card-text>
      </v-card>
      <v-card>
        <v-table density="comfortable">
          <thead>
            <tr>
              <th>Staff no</th>
              <th>Name</th>
              <th class="d-none d-md-table-cell">Department</th>
              <th>Post</th>
              <th class="d-none d-md-table-cell">Type</th>
              <th class="d-none d-lg-table-cell">Started</th>
              <th class="d-none d-lg-table-cell">Ended</th>
              <th v-if="auth.can('hr.edit')" />
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in staff" :key="s.id">
              <td>{{ s.staffNo }}</td>
              <td>{{ s.fullName }}</td>
              <td class="d-none d-md-table-cell">{{ s.department }}</td>
              <td>{{ s.post }}</td>
              <td class="d-none d-md-table-cell text-capitalize">{{ s.employmentType.replace('_', ' ') }}</td>
              <td class="d-none d-lg-table-cell">{{ shortDate(s.startDate) }}</td>
              <td class="d-none d-lg-table-cell">{{ s.endDate ? shortDate(s.endDate) : '—' }}</td>
              <td v-if="auth.can('hr.edit')" class="text-right">
                <v-btn variant="text" size="small" color="primary" @click="openStaff(s)">Edit</v-btn>
              </td>
            </tr>
            <tr v-if="!staff.length">
              <td colspan="8" class="text-medium-emphasis">No staff records for this filter.</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>
    </template>

    <template v-else>
      <v-card class="mb-4">
        <v-card-text>
          <v-select v-model="leaveFilter" :items="LEAVE_FILTER" label="Show" hide-details style="max-width: 240px" />
        </v-card-text>
      </v-card>
      <v-card>
        <v-table density="comfortable">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>From</th>
              <th>To</th>
              <th>Days</th>
              <th>Status</th>
              <th v-if="auth.can('hr.approve')" />
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in leave" :key="r.id">
              <td>{{ r.staffName }}</td>
              <td class="text-capitalize">{{ r.type }}</td>
              <td>{{ shortDate(r.startDate) }}</td>
              <td>{{ shortDate(r.endDate) }}</td>
              <td>{{ r.days }}</td>
              <td class="text-capitalize">{{ r.status }}</td>
              <td v-if="auth.can('hr.approve')" class="text-right">
                <template v-if="r.status === 'pending'">
                  <v-btn variant="text" size="small" color="primary" @click="decide(r, 'approve')">Approve</v-btn>
                  <v-btn variant="text" size="small" @click="decide(r, 'decline')">Decline</v-btn>
                </template>
              </td>
            </tr>
            <tr v-if="!leave.length">
              <td colspan="7" class="text-medium-emphasis">No leave requests for this filter.</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>
    </template>

    <v-dialog v-model="staffDialog" max-width="600" :fullscreen="$vuetify.display.xs">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">{{ editingId ? 'Edit staff record' : 'Add staff' }}</div>
        <v-row>
          <v-col cols="12" sm="6"><v-text-field v-model="staffForm.staffNo" label="Staff no (optional)" hint="Left blank, the school gets the next number." persistent-hint /></v-col>
          <v-col cols="12" sm="6"><v-select v-model="staffForm.employmentType" :items="EMPLOYMENT" label="Employment type" /></v-col>
          <v-col cols="12"><v-text-field v-model="staffForm.fullName" label="Full name" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="staffForm.department" label="Department" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="staffForm.post" label="Post" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="staffForm.startDate" label="Start date" type="date" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="staffForm.endDate" label="End date (if employment ended)" type="date" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="staffForm.nssfNo" label="NSSF number (optional)" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="staffForm.tin" label="TIN (optional)" /></v-col>
        </v-row>
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="staffDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!staffValid" @click="saveStaff">Save</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="leaveDialog" max-width="520" :fullscreen="$vuetify.display.xs">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Request leave</div>
        <v-select v-model="leaveForm.staffId" :items="staffItems" label="Member of staff" />
        <v-select v-model="leaveForm.type" :items="LEAVE_TYPES" label="Type of leave" />
        <v-row>
          <v-col cols="12" sm="6"><v-text-field v-model="leaveForm.startDate" label="First day" type="date" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="leaveForm.endDate" label="Last day" type="date" /></v-col>
        </v-row>
        <p class="text-caption text-medium-emphasis">Do not write a medical reason here. The request holds the dates and the type only.</p>
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="leaveDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!leaveValid" @click="requestLeave">Send request</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="shareDialog" max-width="520" :fullscreen="$vuetify.display.xs">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Share a note</div>
        <v-select v-model="shareForm.toRoles" :items="ROLE_ITEMS" label="Send to roles" multiple chips closable-chips />
        <v-text-field v-model="shareForm.title" label="Title" />
        <v-textarea v-model="shareForm.body" label="Note" rows="3" auto-grow />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!shareValid" @click="shareNote">Send</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
