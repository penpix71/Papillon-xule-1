<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const rows = ref<any[]>([]);
const statusFilter = ref<string | null>(null);
const error = ref('');
const info = ref('');
const createDialog = ref(false);
const reasonDialog = ref(false);
const payDialog = ref(false);
const busy = ref(false);
const current = ref<any>(null);
const reasonAction = ref<'return' | 'reject'>('return');
const reason = ref('');
const reference = ref('');
const createForm = reactive({ description: '', category: 'stationery', amount: 0 });
const receiptFile = ref<File[]>([]);

const categories = ['stationery', 'utilities', 'repairs', 'transport', 'food', 'salaries', 'other'];
const statuses = [
  { title: 'All', value: null },
  { title: 'Submitted', value: 'submitted' },
  { title: 'Bursar approved', value: 'bursar_approved' },
  { title: 'Approved to pay', value: 'approved' },
  { title: 'Paid', value: 'paid' },
  { title: 'Returned', value: 'returned' },
  { title: 'Rejected', value: 'rejected' },
];

async function load() {
  error.value = '';
  try {
    // Staff who can only submit see their own expenses. Approvers see everything.
    if (auth.can('expenses.view')) {
      rows.value = await api('/finance/expenses', { query: { status: statusFilter.value ?? undefined } });
    } else {
      rows.value = await api('/finance/expenses/mine');
    }
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function submit() {
  error.value = '';
  busy.value = true;
  try {
    const fd = new FormData();
    fd.append('description', createForm.description.trim());
    fd.append('category', createForm.category);
    fd.append('amount', String(createForm.amount));
    const file = receiptFile.value?.[0];
    if (file) fd.append('receipt', file);
    const res = await api('/finance/expenses', { method: 'POST', body: fd });
    createDialog.value = false;
    info.value = `Submitted ${res.expenseNo}.`;
    Object.assign(createForm, { description: '', category: 'stationery', amount: 0 });
    receiptFile.value = [];
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function act(e: any, action: string, body?: Record<string, unknown>, done = 'Done.') {
  error.value = '';
  info.value = '';
  try {
    await api(`/finance/expenses/${e.id}/${action}`, { method: 'POST', body });
    info.value = `${e.expenseNo}: ${done}`;
    await load();
  } catch (err) {
    error.value = errorMessage(err);
  }
}

function openReason(e: any, action: 'return' | 'reject') {
  current.value = e;
  reasonAction.value = action;
  reason.value = '';
  reasonDialog.value = true;
}

async function confirmReason() {
  await act(current.value, reasonAction.value, { reason: reason.value.trim() }, reasonAction.value === 'return' ? 'returned to the submitter.' : 'rejected.');
  reasonDialog.value = false;
}

function openPay(e: any) {
  current.value = e;
  reference.value = '';
  payDialog.value = true;
}

async function confirmPay() {
  await act(current.value, 'pay', { reference: reference.value.trim() }, 'marked as paid.');
  payDialog.value = false;
}

async function remove(e: any) {
  error.value = '';
  try {
    await api(`/finance/expenses/${e.id}`, { method: 'DELETE' });
    info.value = `${e.expenseNo} deleted.`;
    await load();
  } catch (err) {
    error.value = errorMessage(err);
  }
}

async function receipt(e: any) {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>(`/finance/expenses/${e.id}/receipt`, { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, e.receiptName || `${e.expenseNo}.pdf`);
  } catch (err) {
    error.value = errorMessage(err);
  }
}

// Shows the action buttons that make sense for this expense, for this user.
function actionsFor(e: any) {
  const mine = e.submittedByUserId === auth.userId;
  const list: { label: string; run: () => void; color?: string }[] = [];
  if (e.status === 'submitted' && auth.can('expenses.approve') && !mine) {
    list.push({ label: 'Approve', run: () => act(e, 'bursar-approve', undefined, 'approved by the bursar.'), color: 'primary' });
  }
  if (e.status === 'bursar_approved' && auth.hasRole('head_teacher') && !mine) {
    list.push({ label: 'Head approve', run: () => act(e, 'head-approve', undefined, 'approved by the head teacher.'), color: 'primary' });
  }
  if (['submitted', 'bursar_approved'].includes(e.status) && auth.can('expenses.approve') && !mine) {
    list.push({ label: 'Return', run: () => openReason(e, 'return') });
    list.push({ label: 'Reject', run: () => openReason(e, 'reject') });
  }
  if (e.status === 'approved' && auth.can('expenses.pay')) {
    list.push({ label: 'Mark paid', run: () => openPay(e), color: 'primary' });
  }
  if (e.status === 'returned' && mine) {
    list.push({ label: 'Resubmit', run: () => act(e, 'resubmit', undefined, 'resubmitted.') });
  }
  if (['returned', 'rejected'].includes(e.status) && auth.can('expenses.delete')) {
    list.push({ label: 'Delete', run: () => remove(e) });
  }
  return list;
}

watch(statusFilter, load);

onMounted(() => {
  if (auth.canAny('expenses.view', 'expenses.edit')) load();
});
</script>

<template>
  <Gate perm="expenses.edit">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Expenses</h1>
      <v-btn color="primary" prepend-icon="mdi-plus" @click="createDialog = true">Submit expense</v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <v-card>
      <v-card-text v-if="auth.can('expenses.view')" class="d-flex flex-wrap ga-3">
        <v-select v-model="statusFilter" :items="statuses" label="Status" hide-details style="min-width: 220px" />
      </v-card-text>
      <v-table>
        <thead>
          <tr>
            <th>No.</th>
            <th>Description</th>
            <th>Category</th>
            <th>Amount</th>
            <th>By</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="e in rows" :key="e.id">
            <td>{{ e.expenseNo }}</td>
            <td>{{ e.description }}<div v-if="e.reason" class="text-caption text-error">{{ e.reason }}</div></td>
            <td class="text-capitalize">{{ e.category }}</td>
            <td>{{ ugx(e.amount) }}</td>
            <td>{{ e.submittedByName }}</td>
            <td class="text-capitalize">{{ e.status.replace('_', ' ') }}</td>
            <td class="text-right">
              <v-btn
                v-for="a in actionsFor(e)"
                :key="a.label"
                variant="text"
                size="small"
                :color="a.color"
                @click="a.run()"
              >
                {{ a.label }}
              </v-btn>
              <v-btn v-if="e.receiptPath" variant="text" size="small" prepend-icon="mdi-paperclip" @click="receipt(e)">
                Receipt
              </v-btn>
            </td>
          </tr>
          <tr v-if="!rows.length">
            <td colspan="7" class="text-medium-emphasis">No expenses to show.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="createDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Submit expense</div>
        <v-text-field v-model="createForm.description" label="What was bought or paid for" />
        <v-row>
          <v-col cols="12" sm="6"><v-select v-model="createForm.category" :items="categories" label="Category" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="createForm.amount" label="Amount (UGX)" type="number" /></v-col>
        </v-row>
        <v-file-input
          v-model="receiptFile"
          label="Receipt (optional, JPG, PNG or PDF, up to 5 MB)"
          accept="image/jpeg,image/png,application/pdf"
          prepend-icon="mdi-paperclip"
        />
        <div class="text-caption text-medium-emphasis mb-2">
          Expenses at or above the head-teacher threshold go to the head teacher after the bursar.
        </div>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="createDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="createForm.description.trim().length < 3 || !createForm.amount" @click="submit">
            Submit
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="reasonDialog" max-width="480">
      <v-card class="pa-4">
        <div class="text-h6 mb-2">{{ reasonAction === 'return' ? 'Return to submitter' : 'Reject expense' }}</div>
        <v-textarea v-model="reason" label="Reason (at least 5 characters)" rows="3" />
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="reasonDialog = false">Cancel</v-btn>
          <v-btn color="primary" :disabled="reason.trim().length < 5" @click="confirmReason">Confirm</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="payDialog" max-width="480">
      <v-card class="pa-4">
        <div class="text-h6 mb-2">Mark as paid</div>
        <v-text-field v-model="reference" label="Payment reference (cheque, slip or mobile money)" />
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="payDialog = false">Cancel</v-btn>
          <v-btn color="primary" :disabled="reference.trim().length < 3" @click="confirmPay">Mark paid</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
