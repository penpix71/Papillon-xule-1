<script setup lang="ts">
import { theme } from '~/theme/tokens';

const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();
const tab = ref<'invoices' | 'payments'>('invoices');
const terms = ref<any[]>([]);
const classes = ref<any[]>([]);
const learners = ref<Record<string, string>>({});
const termId = ref<string | null>(null);
const classId = ref<string | null>(null);
const status = ref<string | null>(null);
const invoices = ref<any[]>([]);
const payments = ref<any[]>([]);
const error = ref('');
const info = ref('');
const payDialog = ref(false);
const busy = ref(false);
const pay = reactive({ invoiceId: '', amount: 0, method: 'cash', reference: '', payerName: '' });

const termItems = computed(() => terms.value.map((t) => ({ title: `${t.name}${t.isCurrent ? ' (current)' : ''}`, value: t.id })));
const classItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));
const methods = [
  { title: 'Cash', value: 'cash' },
  { title: 'Bank slip', value: 'bank_slip' },
  { title: 'MTN Mobile Money', value: 'mtn_momo' },
  { title: 'Airtel Money', value: 'airtel_money' },
];
const statuses = [
  { title: 'All', value: null },
  { title: 'Unpaid', value: 'unpaid' },
  { title: 'Part paid', value: 'partial' },
  { title: 'Paid', value: 'paid' },
];
const needsReference = computed(() => pay.method !== 'cash');
const openInvoices = computed(() =>
  invoices.value
    .filter((i) => i.balanceHeld || balance(i) > 0)
    .map((i) => ({
      title: `${i.invoiceNo} · ${who(i.learnerId)} · ${i.balanceHeld ? 'balance held' : `balance ${ugx(balance(i))}`}`,
      value: i.id,
    })),
);

// While printing is paused the server holds the balance back (balanceHeld), so it is not worked out here.
function balance(i: any) {
  if (i.balanceHeld) return 0;
  return Number(i.amountDue) - Number(i.amountPaid);
}
function who(learnerId: string) {
  return learners.value[learnerId] ?? 'Learner';
}

async function loadAll() {
  error.value = '';
  try {
    const [inv, pays, pupils] = await Promise.all([
      api<any[]>('/fees/invoices', { query: { termId: termId.value ?? undefined, classId: classId.value ?? undefined, status: status.value ?? undefined } }),
      api<any[]>('/fees/payments', { query: { termId: termId.value ?? undefined } }),
      api<any>('/learners', { query: { pageSize: 200 } }),
    ]);
    invoices.value = inv;
    payments.value = pays;
    learners.value = Object.fromEntries(pupils.items.map((l: any) => [l.id, `${l.lastName} ${l.firstName}`]));
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openPay(invoice?: any) {
  Object.assign(pay, {
    invoiceId: invoice?.id ?? '',
    amount: invoice ? balance(invoice) : 0,
    method: 'cash',
    reference: '',
    payerName: '',
  });
  payDialog.value = true;
}

async function recordPayment() {
  error.value = '';
  busy.value = true;
  try {
    const res = await api('/fees/payments', {
      method: 'POST',
      body: {
        invoiceId: pay.invoiceId,
        amount: Number(pay.amount),
        method: pay.method,
        reference: pay.reference.trim() || undefined,
        payerName: pay.payerName.trim() || undefined,
      },
    });
    payDialog.value = false;
    info.value = `Recorded payment ${res.receiptNo}.`;
    await loadAll();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function receipt(p: any) {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>(`/fees/payments/${p.id}/receipt`, { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, `receipt-${p.receiptNo.replace(/\//g, '-')}.pdf`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function generate() {
  error.value = '';
  info.value = '';
  try {
    const res = await api<any>('/fees/invoices/generate', {
      method: 'POST',
      body: { termId: termId.value, classId: classId.value },
    });
    info.value = res?.message ?? `Created ${res?.created ?? 0} invoices.`;
    await loadAll();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

// Summary tiles for the figures on screen. They add up what is already loaded; no extra requests.
const stats = computed(() => {
  if (tab.value === 'invoices') {
    const live = invoices.value.filter((i) => !i.balanceHeld);
    return [
      { label: 'Invoices', value: String(invoices.value.length), icon: 'mdi-file-document-multiple', tone: theme.colors.secondary },
      { label: 'Paid', value: ugx(live.reduce((n, i) => n + Number(i.amountPaid), 0)), icon: 'mdi-cash-check', tone: theme.colors.success },
      { label: 'Outstanding', value: ugx(live.reduce((n, i) => n + balance(i), 0)), icon: 'mdi-cash-clock', tone: theme.colors.warning },
    ];
  }
  return [
    { label: 'Payments', value: String(payments.value.length), icon: 'mdi-receipt-text', tone: theme.colors.secondary },
    { label: 'Received', value: ugx(payments.value.reduce((n, p) => n + Number(p.amount), 0)), icon: 'mdi-cash-plus', tone: theme.colors.success },
  ];
});

// Label and colour for an invoice's status chip. The words match the table's earlier wording.
function statusChip(i: any): { label: string; color?: string } {
  if (i.balanceHeld) return { label: 'Held', color: 'info' };
  if (i.status === 'partial') return { label: 'Part paid', color: 'warning' };
  if (i.status === 'paid') return { label: 'Paid', color: 'success' };
  if (i.status === 'unpaid') return { label: 'Unpaid', color: 'error' };
  return { label: i.status };
}

watch([termId, classId, status], loadAll);

onMounted(async () => {
  if (!auth.can('fees.view')) return;
  try {
    [terms.value, classes.value] = await Promise.all([api('/school/terms'), api('/school/classes')]);
    // Use the current term when one is set; otherwise the most recent term in the list, so the page is never stuck without a term.
    termId.value = (terms.value.find((t: any) => t.isCurrent) ?? terms.value[0])?.id ?? null;
  } catch (e) {
    error.value = errorMessage(e);
  }
});
</script>

<template>
  <Gate perm="fees.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Fees</h1>
      <v-tooltip :disabled="!!classId && !!termId" location="bottom" text="Choose a term and a class first">
        <template #activator="{ props: tip }">
          <span v-if="auth.can('fees.edit')" v-bind="tip">
            <v-btn
              variant="outlined"
              prepend-icon="mdi-file-document-plus"
              :disabled="!classId || !termId"
              @click="generate"
            >
              Generate invoices for class
            </v-btn>
          </span>
        </template>
      </v-tooltip>
      <v-btn v-if="auth.can('fees.record')" color="primary" prepend-icon="mdi-cash-plus" @click="openPay()">
        Record payment
      </v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <v-card class="mb-4">
      <v-card-text class="d-flex flex-wrap ga-3 xule-filterbar">
        <v-select v-model="termId" :items="termItems" label="Term" hide-details style="min-width: 220px" />
        <v-select v-model="classId" :items="classItems" label="Class" clearable hide-details style="min-width: 180px" />
        <v-select v-if="tab === 'invoices'" v-model="status" :items="statuses" label="Status" hide-details style="min-width: 160px" />
      </v-card-text>
    </v-card>

    <div class="xule-stat-row mb-4" style="--xule-stat-min: 240px">
      <div v-for="s in stats" :key="s.label" class="xule-stat" :style="{ '--xule-stat-tone': s.tone }">
        <div class="xule-icon-tile" aria-hidden="true"><v-icon :icon="s.icon" color="white" /></div>
        <div>
          <div class="xule-stat-label">{{ s.label }}</div>
          <div class="xule-stat-value">{{ s.value }}</div>
        </div>
      </div>
    </div>

    <v-tabs v-model="tab" color="primary" class="mb-2">
      <v-tab value="invoices">Invoices</v-tab>
      <v-tab value="payments">Payments</v-tab>
    </v-tabs>

    <v-alert v-if="billing.frozen" type="info" variant="tonal" class="mb-3">
      Balances are held back while printing is paused. Fee postings and payments still work, and balances return once the subscription is cleared.
    </v-alert>
    <v-card>
      <v-table v-if="tab === 'invoices'" class="xule-table">
        <thead>
          <tr>
            <th>Invoice</th>
            <th>Learner</th>
            <th>Due</th>
            <th>Paid</th>
            <th>Balance</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="i in invoices" :key="i.id">
            <td>{{ i.invoiceNo }}</td>
            <td>{{ who(i.learnerId) }}</td>
            <td>{{ ugx(i.amountDue) }}</td>
            <td>{{ i.balanceHeld ? '—' : ugx(i.amountPaid) }}</td>
            <td>{{ i.balanceHeld ? 'Held' : ugx(balance(i)) }}</td>
            <td>
              <v-chip size="small" variant="tonal" :color="statusChip(i).color" class="text-capitalize">{{ statusChip(i).label }}</v-chip>
            </td>
            <td class="text-right">
              <v-btn
                v-if="(i.balanceHeld || balance(i) > 0) && auth.can('fees.record')"
                variant="text"
                size="small"
                color="primary"
                @click="openPay(i)"
              >
                Take payment
              </v-btn>
            </td>
          </tr>
          <tr v-if="!invoices.length">
            <td colspan="7" class="text-medium-emphasis">No invoices for these filters.</td>
          </tr>
        </tbody>
      </v-table>

      <v-table v-else class="xule-table">
        <thead>
          <tr>
            <th>Receipt</th>
            <th>Learner</th>
            <th>Amount</th>
            <th>Method</th>
            <th>Reference</th>
            <th>Date</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in payments" :key="p.id">
            <td>{{ p.receiptNo }}</td>
            <td>{{ who(p.learnerId) }}</td>
            <td>{{ ugx(p.amount) }}</td>
            <td class="text-capitalize">{{ p.method.replace('_', ' ') }}</td>
            <td>{{ p.reference ?? '—' }}</td>
            <td>{{ shortDate(p.createdAt) }}</td>
            <td class="text-right">
              <v-btn
                v-if="auth.can('fees.print')"
                variant="text"
                size="small"
                prepend-icon="mdi-file-pdf-box"
                :disabled="billing.frozen"
                @click="receipt(p)"
              >
                Receipt
              </v-btn>
            </td>
          </tr>
          <tr v-if="!payments.length">
            <td colspan="7" class="text-medium-emphasis">No payments recorded for this term.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="payDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Record payment</div>
        <v-select v-model="pay.invoiceId" :items="openInvoices" label="Invoice" />
        <v-row>
          <v-col cols="12" sm="6"><v-text-field v-model="pay.amount" label="Amount (UGX)" type="number" /></v-col>
          <v-col cols="12" sm="6"><v-select v-model="pay.method" :items="methods" label="Method" /></v-col>
        </v-row>
        <v-text-field
          v-model="pay.reference"
          :label="needsReference ? 'Reference (required)' : 'Reference (optional)'"
          :hint="needsReference ? 'The mobile money or bank slip reference. A repeated reference is recorded once.' : ''"
          persistent-hint
        />
        <v-text-field v-model="pay.payerName" label="Paid by (optional)" />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="payDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!pay.invoiceId || (needsReference && pay.reference.trim().length < 3)" @click="recordPayment">
            Record
          </v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
