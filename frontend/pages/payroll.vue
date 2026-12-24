<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();

const tab = ref<'runs' | 'salaries'>('runs');
const error = ref('');
const info = ref('');
const busy = ref(false);
// VERIFY before live use: the largest monthly figure the server accepts (see MAX_MONEY in payroll.calc.ts).
const MAX_MONEY = 50_000_000;
const MAX_ALLOWANCES = 12;
const STATUS_COLOR: Record<string, string> = { draft: 'grey', approved: 'primary', paid: 'success' };

// Runs
const runs = ref<any[]>([]);
const selected = ref<any | null>(null);
const newRunDialog = ref(false);
const newPeriod = ref('');
const newPeriodValid = computed(() => /^\d{4}-(0[1-9]|1[0-2])$/.test(newPeriod.value));
const payDialog = ref(false);
const paidReference = ref('');
const shareDialog = ref(false);
const shareForm = reactive({ toRoles: [] as string[], title: '', body: '' });
const shareValid = computed(() => shareForm.toRoles.length > 0 && shareForm.title.trim().length >= 3 && shareForm.body.trim().length >= 1);

// Salaries
const people = ref<any[]>([]);
const salaryDialog = ref(false);
const salaryFor = ref<any | null>(null);
const salaryForm = reactive({
  basicPay: '' as string | number,
  localServiceTax: 0 as string | number,
  allowances: [] as { name: string; amount: string | number }[],
});

// A whole shilling between 0 and the monthly limit. A blank field is not a number.
function isWhole(v: unknown): boolean {
  if (v === '' || v === null || v === undefined) return false;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= MAX_MONEY;
}
const salaryValid = computed(
  () =>
    isWhole(salaryForm.basicPay) &&
    isWhole(salaryForm.localServiceTax) &&
    salaryForm.allowances.length <= MAX_ALLOWANCES &&
    salaryForm.allowances.every((a) => a.name.trim().length >= 1 && a.name.trim().length <= 60 && isWhole(a.amount)) &&
    Number(salaryForm.basicPay) + salaryForm.allowances.reduce((s, a) => s + Number(a.amount || 0), 0) <= MAX_MONEY,
);

const allowanceTotal = (salary: any) => (salary?.allowances ?? []).reduce((s: number, a: any) => s + Number(a.amount), 0);
const payNow = computed(() => paidReference.value.trim().length >= 3);

async function loadRuns() {
  try {
    runs.value = await api<any[]>('/payroll/runs');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadPeople() {
  try {
    people.value = await api<any[]>('/payroll/salaries');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

// Opening a run loads its lines, which the server logs.
async function open(row: any) {
  error.value = '';
  try {
    selected.value = await api<any>(`/payroll/runs/${row.id}`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function refreshRun() {
  await loadRuns();
  if (selected.value) await open(selected.value);
}

function skippedNote(skipped: { fullName: string }[]): string {
  return skipped.length ? ` No salary is set for: ${skipped.map((s) => s.fullName).join(', ')}. Set it, then recalculate the run.` : '';
}

async function createRun() {
  error.value = '';
  info.value = '';
  busy.value = true;
  try {
    const res = await api<any>('/payroll/runs', { method: 'POST', body: { period: newPeriod.value } });
    newRunDialog.value = false;
    info.value = `Draft run for ${res.run.period} made for ${res.run.headcount} ${res.run.headcount === 1 ? 'person' : 'people'}.` + skippedNote(res.skipped);
    await loadRuns();
    await open(res.run);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function recalculate() {
  error.value = '';
  info.value = '';
  try {
    const res = await api<any>(`/payroll/runs/${selected.value.id}/recalculate`, { method: 'POST' });
    info.value = 'Run recalculated from the salaries as they are now.' + skippedNote(res.skipped);
    await refreshRun();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function approve() {
  error.value = '';
  info.value = '';
  try {
    await api(`/payroll/runs/${selected.value.id}/approve`, { method: 'POST' });
    info.value = 'Run approved. It is now locked and cannot be recalculated.';
    await refreshRun();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openPay() {
  error.value = '';
  paidReference.value = '';
  payDialog.value = true;
}

async function pay() {
  error.value = '';
  info.value = '';
  busy.value = true;
  try {
    await api(`/payroll/runs/${selected.value.id}/pay`, { method: 'POST', body: { paidReference: paidReference.value.trim() } });
    payDialog.value = false;
    info.value = 'Run marked as paid.';
    await refreshRun();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

function openShare() {
  error.value = '';
  Object.assign(shareForm, { toRoles: [], title: '', body: '' });
  shareDialog.value = true;
}

async function shareRun() {
  error.value = '';
  info.value = '';
  busy.value = true;
  try {
    await api('/payroll/shares', {
      method: 'POST',
      body: { recordId: selected.value.id, toRoles: shareForm.toRoles, title: shareForm.title.trim(), body: shareForm.body.trim() },
    });
    shareDialog.value = false;
    info.value = 'Run sent to the inbox of those roles. No SMS or email was sent.';
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function download(path: string, filename: string) {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>(path, { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, filename);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openSalary(p: any) {
  error.value = '';
  salaryFor.value = p;
  const s = p.salary;
  Object.assign(salaryForm, {
    basicPay: s?.basicPay ?? '',
    localServiceTax: s?.localServiceTax ?? 0,
    allowances: (s?.allowances ?? []).map((a: any) => ({ name: a.name, amount: a.amount })),
  });
  salaryDialog.value = true;
}

async function saveSalary() {
  error.value = '';
  info.value = '';
  busy.value = true;
  try {
    await api(`/payroll/salaries/${salaryFor.value.staffId}`, {
      method: 'PUT',
      body: {
        basicPay: Number(salaryForm.basicPay),
        localServiceTax: Number(salaryForm.localServiceTax),
        allowances: salaryForm.allowances.map((a) => ({ name: a.name.trim(), amount: Number(a.amount) })),
      },
    });
    salaryDialog.value = false;
    info.value = 'Salary saved. Runs already made keep their old figures until they are recalculated.';
    await loadPeople();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

watch(tab, (t) => {
  if (t === 'salaries' && auth.can('payroll.view')) loadPeople();
});

onMounted(async () => {
  if (!auth.can('payroll.view')) return;
  await loadRuns();
});
</script>

<template>
  <Gate perm="payroll.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Payroll</h1>
      <v-btn v-if="tab === 'runs' && auth.can('payroll.edit')" color="primary" prepend-icon="mdi-cash-plus" @click="newRunDialog = true">
        New monthly run
      </v-btn>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>
    <v-alert v-if="billing.frozen" type="info" variant="tonal" class="mb-3">
      Printing and exports are paused until the school’s subscription balance is cleared.
    </v-alert>

    <v-tabs v-model="tab" color="primary" class="mb-2">
      <v-tab value="runs">Monthly runs</v-tab>
      <v-tab value="salaries">Salaries</v-tab>
    </v-tabs>

    <template v-if="tab === 'runs'">
      <v-card class="mb-4">
        <v-table density="comfortable">
          <thead>
            <tr>
              <th>Month</th>
              <th>Status</th>
              <th>People</th>
              <th class="d-none d-sm-table-cell">Net pay</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in runs" :key="r.id" :class="{ 'bg-grey-lighten-4': selected?.id === r.id }">
              <td>{{ r.period }}</td>
              <td><v-chip size="small" :color="STATUS_COLOR[r.status]" variant="tonal" class="text-capitalize">{{ r.status }}</v-chip></td>
              <td>{{ r.headcount }}</td>
              <td class="d-none d-sm-table-cell">{{ ugx(r.netTotal) }}</td>
              <td class="text-right">
                <v-btn variant="text" size="small" color="primary" @click="open(r)">Open</v-btn>
              </td>
            </tr>
            <tr v-if="!runs.length">
              <td colspan="5" class="text-medium-emphasis">No payroll runs yet.</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>

      <v-card v-if="selected" class="pa-4">
        <div class="d-flex flex-wrap align-center ga-2 mb-2">
          <div class="text-h6 mr-auto">
            Run for {{ selected.period }}
            <v-chip size="small" :color="STATUS_COLOR[selected.status]" variant="tonal" class="ml-2 text-capitalize">{{ selected.status }}</v-chip>
          </div>
          <v-btn v-if="selected.status === 'draft' && auth.can('payroll.edit')" variant="outlined" size="small" @click="recalculate">Recalculate</v-btn>
          <v-btn v-if="selected.status === 'draft' && auth.can('payroll.approve')" color="primary" size="small" @click="approve">Approve</v-btn>
          <v-btn v-if="selected.status === 'approved' && auth.can('payroll.pay')" color="primary" size="small" @click="openPay">Mark as paid</v-btn>
          <v-btn
            v-if="auth.can('payroll.print')"
            variant="outlined"
            size="small"
            prepend-icon="mdi-file-pdf-box"
            :disabled="billing.frozen"
            @click="download(`/payroll/runs/${selected.id}/print`, `payroll-${selected.period}.pdf`)"
          >
            Register
          </v-btn>
          <v-btn
            v-if="auth.can('payroll.save')"
            variant="outlined"
            size="small"
            prepend-icon="mdi-file-delimited"
            :disabled="billing.frozen"
            @click="download(`/payroll/runs/${selected.id}/export.csv`, `payroll-${selected.period}.csv`)"
          >
            CSV
          </v-btn>
          <v-btn v-if="auth.can('payroll.share')" variant="outlined" size="small" prepend-icon="mdi-share-variant" @click="openShare">Share</v-btn>
        </div>
        <p class="text-body-2 text-medium-emphasis mb-3">
          The person who prepares a run cannot approve it, and the person who approves it cannot mark it paid.
          {{ selected.status === 'paid' ? `Paid with reference ${selected.paidReference}.` : '' }}
        </p>

        <v-row dense class="mb-3">
          <v-col cols="6" md="2"><div class="text-caption text-medium-emphasis">Gross</div><div>{{ ugx(selected.grossTotal) }}</div></v-col>
          <v-col cols="6" md="2"><div class="text-caption text-medium-emphasis">NSSF (staff)</div><div>{{ ugx(selected.nssfEmployeeTotal) }}</div></v-col>
          <v-col cols="6" md="2"><div class="text-caption text-medium-emphasis">PAYE</div><div>{{ ugx(selected.payeTotal) }}</div></v-col>
          <v-col cols="6" md="2"><div class="text-caption text-medium-emphasis">Local service tax</div><div>{{ ugx(selected.localServiceTaxTotal) }}</div></v-col>
          <v-col cols="6" md="2"><div class="text-caption text-medium-emphasis">Net pay</div><div class="font-weight-medium">{{ ugx(selected.netTotal) }}</div></v-col>
        </v-row>

        <v-table density="compact">
          <thead>
            <tr>
              <th>Staff no</th>
              <th>Name</th>
              <th>Gross</th>
              <th class="d-none d-md-table-cell">NSSF</th>
              <th class="d-none d-md-table-cell">PAYE</th>
              <th class="d-none d-md-table-cell">LST</th>
              <th>Net</th>
              <th v-if="auth.can('payroll.print')" />
            </tr>
          </thead>
          <tbody>
            <tr v-for="l in selected.lines" :key="l.id">
              <td>{{ l.staffNo }}</td>
              <td>{{ l.staffName }}</td>
              <td>{{ ugx(l.gross) }}</td>
              <td class="d-none d-md-table-cell">{{ ugx(l.nssfEmployee) }}</td>
              <td class="d-none d-md-table-cell">{{ ugx(l.paye) }}</td>
              <td class="d-none d-md-table-cell">{{ ugx(l.localServiceTax) }}</td>
              <td>{{ ugx(l.netPay) }}</td>
              <td v-if="auth.can('payroll.print')" class="text-right">
                <v-btn
                  variant="text"
                  size="small"
                  prepend-icon="mdi-file-pdf-box"
                  :disabled="billing.frozen"
                  @click="download(`/payroll/runs/${selected.id}/payslips/${l.id}/print`, `payslip-${l.staffNo.replace(/\//g, '-')}-${selected.period}.pdf`)"
                >
                  Payslip
                </v-btn>
              </td>
            </tr>
          </tbody>
        </v-table>
      </v-card>
    </template>

    <template v-else>
      <v-card>
        <v-table density="comfortable">
          <thead>
            <tr>
              <th>Staff no</th>
              <th>Name</th>
              <th>Basic pay</th>
              <th class="d-none d-md-table-cell">Allowances</th>
              <th class="d-none d-md-table-cell">Local service tax</th>
              <th v-if="auth.can('payroll.edit')" />
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in people" :key="p.staffId">
              <td>{{ p.staffNo }}</td>
              <td>
                {{ p.staffName }}
                <v-chip v-if="p.endDate" size="x-small" class="ml-1">Ended</v-chip>
              </td>
              <td>
                <span v-if="p.salary">{{ ugx(p.salary.basicPay) }}</span>
                <v-chip v-else size="small" color="warning" variant="tonal">No salary set</v-chip>
              </td>
              <td class="d-none d-md-table-cell">{{ p.salary ? ugx(allowanceTotal(p.salary)) : '—' }}</td>
              <td class="d-none d-md-table-cell">{{ p.salary ? ugx(p.salary.localServiceTax) : '—' }}</td>
              <td v-if="auth.can('payroll.edit')" class="text-right">
                <v-btn variant="text" size="small" color="primary" @click="openSalary(p)">{{ p.salary ? 'Edit' : 'Set' }}</v-btn>
              </td>
            </tr>
            <tr v-if="!people.length">
              <td colspan="6" class="text-medium-emphasis">No staff records yet. Add them on the Staff and leave page.</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>
    </template>

    <v-dialog v-model="newRunDialog" max-width="420" :fullscreen="$vuetify.display.xs">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">New monthly run</div>
        <v-text-field v-model="newPeriod" label="Month" type="month" hint="Everyone employed in this month with a salary is included." persistent-hint />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="newRunDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!newPeriodValid" @click="createRun">Make draft</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="payDialog" max-width="460" :fullscreen="$vuetify.display.xs">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Mark run as paid</div>
        <v-text-field
          v-model="paidReference"
          label="Bank or mobile money reference (required)"
          hint="The reference for the whole transfer. The run locks as paid."
          persistent-hint
        />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="payDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!payNow" @click="pay">Mark as paid</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="shareDialog" max-width="520" :fullscreen="$vuetify.display.xs">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Share this run</div>
        <v-select v-model="shareForm.toRoles" :items="ROLE_ITEMS" label="Send to roles" multiple chips closable-chips />
        <v-text-field v-model="shareForm.title" label="Title" />
        <v-textarea v-model="shareForm.body" label="Note" rows="3" auto-grow />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!shareValid" @click="shareRun">Send</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-dialog v-model="salaryDialog" max-width="560" :fullscreen="$vuetify.display.xs">
      <v-card class="pa-4">
        <div class="text-h6">Salary for {{ salaryFor?.staffName }}</div>
        <p class="text-caption text-medium-emphasis mb-3">Whole shillings a month. Salaries are sensitive: changes are logged without the amounts.</p>
        <v-row>
          <v-col cols="12" sm="6"><v-text-field v-model="salaryForm.basicPay" label="Basic pay (UGX)" type="number" min="0" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="salaryForm.localServiceTax" label="Local service tax (UGX)" type="number" min="0" hint="VERIFY the rate with the local government." persistent-hint /></v-col>
        </v-row>
        <div class="text-subtitle-2 mt-2 mb-1">Allowances</div>
        <div v-for="(a, i) in salaryForm.allowances" :key="i" class="d-flex flex-wrap ga-2 align-center">
          <v-text-field v-model="a.name" label="Name" density="compact" style="min-width: 160px" class="flex-grow-1" />
          <v-text-field v-model="a.amount" label="Amount (UGX)" type="number" min="0" density="compact" style="max-width: 170px" />
          <v-btn icon="mdi-delete" variant="text" size="small" aria-label="Remove allowance" @click="salaryForm.allowances.splice(i, 1)" />
        </div>
        <v-btn
          variant="text"
          size="small"
          prepend-icon="mdi-plus"
          :disabled="salaryForm.allowances.length >= MAX_ALLOWANCES"
          @click="salaryForm.allowances.push({ name: '', amount: 0 })"
        >
          Add allowance
        </v-btn>
        <div class="d-flex justify-end ga-2 mt-3">
          <v-btn variant="text" @click="salaryDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!salaryValid" @click="saveSalary">Save</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
