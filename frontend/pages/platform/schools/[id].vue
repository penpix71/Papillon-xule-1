<script setup lang="ts">
import { usePlatformStore } from '~/stores/platform';
import type { HandoverView } from '~/types/handover';

definePageMeta({ layout: 'platform', middleware: 'platform' });
useHead({ title: 'School · Papillon Xule' });

type BillingState = 'not_billed' | 'paid' | 'due' | 'grace' | 'frozen';

interface Status {
  state: BillingState;
  balance: number;
  oldestDueOn: string | null;
  graceEnds: string | null;
  daysLeft: number | null;
  nextDueOn: string | null;
  planAmount: number | null;
  cycleMonths: number | null;
  startsOn: string | null;
  graceExtendedUntil: string | null;
}

interface Detail {
  school: {
    id: string;
    name: string;
    emisNumber: string | null;
    createdAt: string;
    address: string | null;
    phone: string | null;
    headTeacherName: string | null;
    signupCode: string | null;
  };
  admin: { name: string; email: string; phone: string | null; mustChangePassword: boolean } | null;
  userCount: number;
  billing: {
    status: Status;
    invoices: { id: string; dueOn: string; periodMonths: number; amount: number; amountPaid: number; balance: number }[];
    payments: {
      id: string;
      amount: number;
      method: string;
      reference: string | null;
      paidOn: string;
      note: string | null;
      recordedBy: string;
      createdAt: string;
    }[];
  };
  notes: { id: string; body: string; authorName: string; createdAt: string }[];
  activity: { id: string; action: string; table: string; at: string }[];
}

const EMPTY_STATUS: Status = {
  state: 'not_billed',
  balance: 0,
  oldestDueOn: null,
  graceEnds: null,
  daysLeft: null,
  nextDueOn: null,
  planAmount: null,
  cycleMonths: null,
  startsOn: null,
  graceExtendedUntil: null,
};

const STATE_VIEW: Record<BillingState, { label: string; color: string; text: string }> = {
  not_billed: { label: 'No plan set', color: 'grey', text: 'Nothing is restricted until a plan is set.' },
  paid: { label: 'Paid up', color: 'success', text: 'Nothing is owed. Printing and exports are open.' },
  due: { label: 'Payment due', color: 'info', text: 'An invoice is owed but not yet overdue. Printing and exports are open.' },
  grace: { label: 'Overdue', color: 'warning', text: 'Overdue. Printing and exports pause when the allowance ends.' },
  frozen: {
    label: 'Printing paused',
    color: 'error',
    text: 'The 30-day allowance has run out. Printing and exports are paused. Marks and fee entries still work.',
  },
};

const CYCLES = [
  { title: 'Monthly', value: '1' },
  { title: 'Every 3 months (termly)', value: '3' },
  { title: 'Yearly', value: '12' },
];
const METHODS = [
  { title: 'Cash', value: 'cash' },
  { title: 'Bank slip', value: 'bank_slip' },
  { title: 'MTN Mobile Money', value: 'mtn_momo' },
  { title: 'Airtel Money', value: 'airtel_money' },
];
const METHOD_LABEL: Record<string, string> = Object.fromEntries(METHODS.map((m) => [m.value, m.title]));
const ACTION_LABEL: Record<string, string> = { create: 'Created', update: 'Changed', pay: 'Payment recorded' };
const TABLE_LABEL: Record<string, string> = {
  schools: 'school details',
  school_subscriptions: 'subscription',
  subscription_payments: 'payment',
  support_notes: 'note',
};

const route = useRoute();
const platform = usePlatformStore();
const schoolId = String(route.params.id);

const detail = ref<Detail | null>(null);
const loading = ref(true);
const loadError = ref('');
const pageError = ref('');
const pageInfo = ref('');

const status = computed<Status>(() => detail.value?.billing.status ?? EMPTY_STATUS);
const stateView = computed(() => STATE_VIEW[status.value.state]);
const hasInvoices = computed(() => (detail.value?.billing.invoices.length ?? 0) > 0);
const cycleText = computed(() => CYCLES.find((c) => c.value === String(status.value.cycleMonths))?.title ?? '');

const stateText = computed(() => {
  const s = status.value;
  if (s.state === 'grace') {
    const left = s.daysLeft === 0 ? 'today is the last day' : `${s.daysLeft} days left`;
    return `Overdue. Printing and exports pause after ${shortDate(s.graceEnds)} (${left}).`;
  }
  if (s.state === 'due') return `The next unpaid invoice falls due on ${shortDate(s.oldestDueOn)}. Printing and exports are open.`;
  return stateView.value.text;
});

function prettyDateTime(iso: string) {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// A date a number of days after today, in Kampala's calendar.
function isoPlus(days: number): string {
  const [y, m, d] = todayIso().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function activityText(a: { action: string; table: string }) {
  return `${ACTION_LABEL[a.action] ?? a.action} · ${TABLE_LABEL[a.table] ?? a.table}`;
}

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    detail.value = await platform.call<Detail>(`/platform/schools/${schoolId}`);
  } catch (e) {
    loadError.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
onMounted(load);

// ---- Edit the school ----

const editOpen = ref(false);
const editBusy = ref(false);
const editError = ref('');
const editForm = reactive({ schoolName: '', emisNumber: '', address: '', schoolPhone: '' });

function openEdit() {
  const s = detail.value?.school;
  Object.assign(editForm, {
    schoolName: s?.name ?? '',
    emisNumber: s?.emisNumber ?? '',
    address: s?.address ?? '',
    schoolPhone: s?.phone ?? '',
  });
  editError.value = '';
  editOpen.value = true;
}

async function saveEdit() {
  editError.value = '';
  if (editForm.schoolName.trim().length < 3) {
    editError.value = 'Enter the school name (at least 3 characters).';
    return;
  }
  editBusy.value = true;
  try {
    detail.value = await platform.call<Detail>(`/platform/schools/${schoolId}`, {
      method: 'PATCH',
      body: {
        schoolName: editForm.schoolName.trim(),
        emisNumber: editForm.emisNumber.trim() || null,
        address: editForm.address.trim() || null,
        schoolPhone: editForm.schoolPhone.trim() || null,
      },
    });
    editOpen.value = false;
    pageInfo.value = 'School details saved.';
  } catch (e) {
    editError.value = errorMessage(e);
  } finally {
    editBusy.value = false;
  }
}

// ---- The plan ----

const planOpen = ref(false);
const planBusy = ref(false);
const planError = ref('');
const planForm = reactive({ planAmount: '', cycleMonths: '1', startsOn: '' });

function openPlan() {
  const s = status.value;
  Object.assign(planForm, {
    planAmount: s.planAmount ? String(s.planAmount) : '',
    cycleMonths: String(s.cycleMonths ?? 1),
    startsOn: s.startsOn ?? todayIso(),
  });
  planError.value = '';
  planOpen.value = true;
}

async function savePlan() {
  planError.value = '';
  const amount = planForm.planAmount.trim();
  if (!/^[1-9]\d{0,8}$/.test(amount)) {
    planError.value = 'Enter the amount per cycle in shillings, numbers only.';
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(planForm.startsOn)) {
    planError.value = 'Choose the day the subscription starts.';
    return;
  }
  planBusy.value = true;
  try {
    await platform.call(`/platform/schools/${schoolId}/subscription`, {
      method: 'PUT',
      body: { planAmount: Number(amount), cycleMonths: Number(planForm.cycleMonths), startsOn: planForm.startsOn },
    });
    planOpen.value = false;
    pageInfo.value = 'Plan saved. Invoices are issued for every cycle that has started. Invoices already issued keep their amount.';
    await load();
  } catch (e) {
    planError.value = errorMessage(e);
  } finally {
    planBusy.value = false;
  }
}

// ---- More time ----

const graceOpen = ref(false);
const graceBusy = ref(false);
const graceError = ref('');
const graceDate = ref('');

function openGrace() {
  graceDate.value = status.value.graceExtendedUntil ?? isoPlus(7);
  graceError.value = '';
  graceOpen.value = true;
}

async function saveGrace(until: string | null) {
  graceError.value = '';
  if (until !== null && until < todayIso()) {
    graceError.value = 'The extra time must end today or later.';
    return;
  }
  graceBusy.value = true;
  try {
    await platform.call(`/platform/schools/${schoolId}/grace`, { method: 'PUT', body: { until } });
    graceOpen.value = false;
    pageInfo.value = until ? `Extra time given until ${shortDate(until)}.` : 'Extra time cleared.';
    await load();
  } catch (e) {
    graceError.value = errorMessage(e);
  } finally {
    graceBusy.value = false;
  }
}

// ---- Payments ----

const payOpen = ref(false);
const payBusy = ref(false);
const payError = ref('');
const payForm = reactive({ amount: '', method: 'cash', reference: '', paidOn: '', note: '' });
const payNeedsReference = computed(() => payForm.method !== 'cash');

function openPay() {
  Object.assign(payForm, {
    amount: status.value.balance > 0 ? String(status.value.balance) : '',
    method: 'cash',
    reference: '',
    paidOn: todayIso(),
    note: '',
  });
  payError.value = '';
  payOpen.value = true;
}

async function recordPayment() {
  payError.value = '';
  const amount = payForm.amount.trim();
  if (!/^[1-9]\d*$/.test(amount)) {
    payError.value = 'Enter the amount in shillings, numbers only.';
    return;
  }
  if (Number(amount) > status.value.balance) {
    payError.value = `The amount is more than the balance of ${ugx(status.value.balance)}.`;
    return;
  }
  if (payNeedsReference.value && payForm.reference.trim().length < 3) {
    payError.value = 'Enter the bank slip or mobile money reference.';
    return;
  }
  payBusy.value = true;
  try {
    const res = await platform.call<{ duplicate: boolean; payment: { amount: number } }>(`/platform/schools/${schoolId}/payments`, {
      method: 'POST',
      body: {
        amount: Number(amount),
        method: payForm.method,
        paidOn: payForm.paidOn || undefined,
        reference: payForm.reference.trim() || undefined,
        note: payForm.note.trim() || undefined,
      },
    });
    payOpen.value = false;
    pageInfo.value = res.duplicate
      ? 'That payment was already recorded (same method and reference). Nothing changed.'
      : `Payment of ${ugx(res.payment.amount)} recorded.`;
    await load();
  } catch (e) {
    payError.value = errorMessage(e);
  } finally {
    payBusy.value = false;
  }
}

// ---- The head teacher's password ----

const resetOpen = ref(false);
const resetBusy = ref(false);
const resetError = ref('');
const handover = ref<HandoverView | null>(null);

async function makeNewPassword() {
  const admin = detail.value?.admin;
  const schoolName = detail.value?.school.name ?? '';
  if (!admin) return;
  resetBusy.value = true;
  resetError.value = '';
  try {
    const res = await platform.call<{
      admin: { name: string; email: string; phone: string | null };
      handover: { subject: string; message: string; whatsappPhone: string | null };
    }>(`/platform/schools/${schoolId}/admin-password`, { method: 'POST' });
    resetOpen.value = false;
    handover.value = { ...res.handover, schoolName, adminName: res.admin.name, adminEmail: res.admin.email };
    await load();
  } catch (e) {
    resetError.value = errorMessage(e);
  } finally {
    resetBusy.value = false;
  }
}

// ---- Support notes ----

const noteBody = ref('');
const noteBusy = ref(false);
const noteError = ref('');

async function addNote() {
  noteError.value = '';
  const body = noteBody.value.trim();
  if (!body) {
    noteError.value = 'Write the note first.';
    return;
  }
  noteBusy.value = true;
  try {
    await platform.call(`/platform/schools/${schoolId}/notes`, { method: 'POST', body: { body } });
    noteBody.value = '';
    await load();
  } catch (e) {
    noteError.value = errorMessage(e);
  } finally {
    noteBusy.value = false;
  }
}
</script>

<template>
  <div>
    <div class="mb-3">
      <NuxtLink to="/platform" class="text-body-2">← All schools</NuxtLink>
    </div>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4" role="alert">{{ loadError }}</v-alert>
    <v-progress-linear v-if="loading" indeterminate class="mb-4" />

    <template v-if="detail">
      <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-4">
        <div>
          <h1 class="text-h5">{{ detail.school.name }}</h1>
          <p class="text-body-2 text-medium-emphasis">
            Registered {{ shortDate(detail.school.createdAt) }} · {{ detail.userCount }} accounts · sign-up code
            <code>{{ detail.school.signupCode ?? '—' }}</code>
          </p>
        </div>
        <v-btn variant="tonal" prepend-icon="mdi-pencil" @click="openEdit">Edit school</v-btn>
      </div>

      <v-alert v-if="pageError" type="error" variant="tonal" closable class="mb-4" @click:close="pageError = ''">{{ pageError }}</v-alert>
      <v-alert v-if="pageInfo" type="success" variant="tonal" closable class="mb-4" @click:close="pageInfo = ''">{{ pageInfo }}</v-alert>

      <v-row>
        <!-- Subscription -->
        <v-col cols="12" md="6">
          <v-card variant="outlined" rounded="lg" class="mb-4 h-100">
            <v-card-item>
              <v-card-title>Subscription</v-card-title>
            </v-card-item>
            <v-card-text>
              <v-chip :color="stateView.color" variant="flat" class="mb-3">{{ stateView.label }}</v-chip>
              <p class="text-body-2 mb-3">{{ stateText }}</p>
              <div class="text-body-2 mb-1">Balance owed: <strong>{{ ugx(status.balance) }}</strong></div>
              <div v-if="status.planAmount" class="text-body-2 mb-1">
                Plan: {{ ugx(status.planAmount) }} · {{ cycleText }} · starts {{ shortDate(status.startsOn) }}
              </div>
              <div v-else class="text-body-2 mb-1">No plan set yet.</div>
              <div v-if="status.nextDueOn" class="text-body-2 mb-1">Next invoice falls due: {{ shortDate(status.nextDueOn) }}</div>
              <div v-if="status.graceExtendedUntil" class="text-body-2 mb-1">
                Extra time given until: {{ shortDate(status.graceExtendedUntil) }}
              </div>
            </v-card-text>
            <v-card-actions class="flex-wrap">
              <v-btn variant="tonal" prepend-icon="mdi-cog" @click="openPlan">{{ status.planAmount ? 'Change plan' : 'Set plan' }}</v-btn>
              <v-btn variant="tonal" prepend-icon="mdi-calendar-plus" :disabled="!status.planAmount" @click="openGrace">Give more time</v-btn>
              <v-btn
                color="primary"
                variant="flat"
                prepend-icon="mdi-cash-plus"
                :disabled="!status.planAmount || status.balance <= 0"
                @click="openPay"
              >
                Record payment
              </v-btn>
            </v-card-actions>
          </v-card>
        </v-col>

        <!-- Head teacher account -->
        <v-col cols="12" md="6">
          <v-card variant="outlined" rounded="lg" class="mb-4 h-100">
            <v-card-item>
              <v-card-title>Head teacher account</v-card-title>
            </v-card-item>
            <v-card-text>
              <template v-if="detail.admin">
                <div class="text-body-1 font-weight-medium">{{ detail.admin.name }}</div>
                <div class="text-body-2">{{ detail.admin.email }}</div>
                <div v-if="detail.admin.phone" class="text-body-2">{{ detail.admin.phone }}</div>
                <v-chip v-if="detail.admin.mustChangePassword" color="warning" size="small" variant="tonal" class="mt-3" prepend-icon="mdi-key-alert">
                  Temporary password, not yet changed
                </v-chip>
                <div v-if="detail.school.address" class="text-body-2 mt-3">Address: {{ detail.school.address }}</div>
                <div v-if="detail.school.phone" class="text-body-2">School phone: {{ detail.school.phone }}</div>
                <div v-if="detail.school.emisNumber" class="text-body-2">EMIS: {{ detail.school.emisNumber }}</div>
              </template>
              <div v-else class="text-body-2 text-medium-emphasis">This school has no admin account.</div>
            </v-card-text>
            <v-card-actions v-if="detail.admin">
              <v-btn variant="tonal" prepend-icon="mdi-key-change" @click="resetOpen = true">New admin password</v-btn>
            </v-card-actions>
          </v-card>
        </v-col>
      </v-row>

      <!-- Invoices -->
      <v-card variant="outlined" rounded="lg" class="mb-4">
        <v-card-item>
          <v-card-title>Invoices</v-card-title>
          <v-card-subtitle>One for each billing cycle that has started. Newest first.</v-card-subtitle>
        </v-card-item>
        <v-table density="compact">
          <thead>
            <tr>
              <th>Due</th>
              <th>Covers</th>
              <th>Amount</th>
              <th>Paid</th>
              <th>Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="i in detail.billing.invoices" :key="i.id">
              <td>{{ shortDate(i.dueOn) }}</td>
              <td>{{ i.periodMonths }} {{ i.periodMonths === 1 ? 'month' : 'months' }}</td>
              <td>{{ ugx(i.amount) }}</td>
              <td>{{ ugx(i.amountPaid) }}</td>
              <td>{{ ugx(i.balance) }}</td>
            </tr>
            <tr v-if="!detail.billing.invoices.length">
              <td colspan="5" class="text-medium-emphasis">No invoices yet. Set the plan first.</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>

      <!-- Payments -->
      <v-card variant="outlined" rounded="lg" class="mb-4">
        <v-card-item>
          <v-card-title>Payments</v-card-title>
          <v-card-subtitle>The latest 100. Each one is applied to the oldest unpaid invoice first.</v-card-subtitle>
        </v-card-item>
        <v-table density="compact">
          <thead>
            <tr>
              <th>Paid on</th>
              <th>Amount</th>
              <th>Method</th>
              <th>Reference</th>
              <th>Note</th>
              <th>Recorded by</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in detail.billing.payments" :key="p.id">
              <td>{{ shortDate(p.paidOn) }}</td>
              <td>{{ ugx(p.amount) }}</td>
              <td>{{ METHOD_LABEL[p.method] ?? p.method }}</td>
              <td>{{ p.reference ?? '—' }}</td>
              <td>{{ p.note ?? '—' }}</td>
              <td>{{ p.recordedBy }}</td>
            </tr>
            <tr v-if="!detail.billing.payments.length">
              <td colspan="6" class="text-medium-emphasis">No payments recorded yet.</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>

      <v-row>
        <!-- Support notes -->
        <v-col cols="12" md="6">
          <v-card variant="outlined" rounded="lg" class="mb-4 h-100">
            <v-card-item>
              <v-card-title>Support notes</v-card-title>
              <v-card-subtitle>For your own record of calls and promises. Staff at the school cannot see these.</v-card-subtitle>
            </v-card-item>
            <v-card-text>
              <v-alert v-if="noteError" type="error" variant="tonal" class="mb-3" role="alert">{{ noteError }}</v-alert>
              <v-textarea v-model="noteBody" label="New note" rows="2" auto-grow counter="1000" maxlength="1000" variant="outlined" />
              <v-btn variant="tonal" :loading="noteBusy" :disabled="!noteBody.trim()" @click="addNote">Add note</v-btn>
              <v-list density="compact" class="mt-3">
                <v-list-item v-for="n in detail.notes" :key="n.id" :title="n.body" :subtitle="`${n.authorName} · ${prettyDateTime(n.createdAt)}`" class="px-0" />
                <p v-if="!detail.notes.length" class="text-body-2 text-medium-emphasis">No notes yet.</p>
              </v-list>
            </v-card-text>
          </v-card>
        </v-col>

        <!-- Recent activity -->
        <v-col cols="12" md="6">
          <v-card variant="outlined" rounded="lg" class="mb-4 h-100">
            <v-card-item>
              <v-card-title>Recent activity</v-card-title>
              <v-card-subtitle>What changed and when. The values are kept in the audit log.</v-card-subtitle>
            </v-card-item>
            <v-card-text>
              <v-list density="compact">
                <v-list-item v-for="a in detail.activity" :key="a.id" :title="activityText(a)" :subtitle="prettyDateTime(a.at)" class="px-0" />
                <p v-if="!detail.activity.length" class="text-body-2 text-medium-emphasis">Nothing recorded yet.</p>
              </v-list>
            </v-card-text>
          </v-card>
        </v-col>
      </v-row>
    </template>

    <!-- Edit the school -->
    <v-dialog v-model="editOpen" max-width="560" scrollable>
      <v-card rounded="lg">
        <v-card-item class="pa-5 pb-2">
          <h2 class="text-h6">Edit school</h2>
          <p class="text-body-2 text-medium-emphasis">Clear an optional field to remove it.</p>
        </v-card-item>
        <v-card-text class="pa-5 pt-3">
          <v-alert v-if="editError" type="error" variant="tonal" class="mb-4" role="alert">{{ editError }}</v-alert>
          <v-text-field v-model="editForm.schoolName" label="School name" variant="outlined" density="comfortable" class="mb-1" />
          <v-text-field v-model="editForm.emisNumber" label="EMIS number" variant="outlined" density="comfortable" class="mb-1" />
          <v-text-field v-model="editForm.address" label="School address" variant="outlined" density="comfortable" class="mb-1" />
          <v-text-field v-model="editForm.schoolPhone" label="School phone" variant="outlined" density="comfortable" />
        </v-card-text>
        <v-card-actions class="pa-5 pt-0 justify-end ga-2">
          <v-btn variant="text" :disabled="editBusy" @click="editOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="editBusy" @click="saveEdit">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Set or change the plan -->
    <v-dialog v-model="planOpen" max-width="560" scrollable>
      <v-card rounded="lg">
        <v-card-item class="pa-5 pb-2">
          <h2 class="text-h6">{{ status.planAmount ? 'Change plan' : 'Set plan' }}</h2>
          <p class="text-body-2 text-medium-emphasis">
            A new amount or cycle applies from the next invoice. Invoices already issued keep their amount.
          </p>
        </v-card-item>
        <v-card-text class="pa-5 pt-3">
          <v-alert v-if="planError" type="error" variant="tonal" class="mb-4" role="alert">{{ planError }}</v-alert>
          <v-text-field
            v-model="planForm.planAmount"
            label="Amount per cycle (UGX)"
            inputmode="numeric"
            variant="outlined"
            density="comfortable"
            class="mb-1"
          />
          <v-select v-model="planForm.cycleMonths" :items="CYCLES" label="Billing cycle" variant="outlined" density="comfortable" class="mb-1" />
          <v-text-field
            v-model="planForm.startsOn"
            type="date"
            label="Subscription starts on"
            :disabled="hasInvoices"
            :hint="hasInvoices ? 'Locked: invoices already exist for this school' : 'The first invoice falls due on this day'"
            persistent-hint
            variant="outlined"
            density="comfortable"
          />
        </v-card-text>
        <v-card-actions class="pa-5 pt-0 justify-end ga-2">
          <v-btn variant="text" :disabled="planBusy" @click="planOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="planBusy" @click="savePlan">Save plan</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Give more time, or clear it -->
    <v-dialog v-model="graceOpen" max-width="520">
      <v-card rounded="lg">
        <v-card-item class="pa-5 pb-2">
          <h2 class="text-h6">Give more time</h2>
          <p class="text-body-2 text-medium-emphasis">
            Printing and exports stay open until the day you choose, even when the balance is overdue. It never shortens the normal
            30 days.
          </p>
        </v-card-item>
        <v-card-text class="pa-5 pt-3">
          <v-alert v-if="graceError" type="error" variant="tonal" class="mb-4" role="alert">{{ graceError }}</v-alert>
          <v-text-field v-model="graceDate" type="date" label="Open until" :min="todayIso()" variant="outlined" density="comfortable" />
        </v-card-text>
        <v-card-actions class="pa-5 pt-0 justify-end flex-wrap ga-2">
          <v-btn v-if="status.graceExtendedUntil" variant="text" color="warning" :disabled="graceBusy" @click="saveGrace(null)">
            Clear extra time
          </v-btn>
          <v-spacer />
          <v-btn variant="text" :disabled="graceBusy" @click="graceOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="graceBusy" :disabled="!graceDate" @click="saveGrace(graceDate)">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Record a payment -->
    <v-dialog v-model="payOpen" max-width="520" scrollable>
      <v-card rounded="lg">
        <v-card-item class="pa-5 pb-2">
          <h2 class="text-h6">Record a payment</h2>
          <p class="text-body-2 text-medium-emphasis">Balance owed: {{ ugx(status.balance) }}. A payment cannot be more than this.</p>
        </v-card-item>
        <v-card-text class="pa-5 pt-3">
          <v-alert v-if="payError" type="error" variant="tonal" class="mb-4" role="alert">{{ payError }}</v-alert>
          <v-row>
            <v-col cols="12" sm="6">
              <v-text-field v-model="payForm.amount" label="Amount (UGX)" inputmode="numeric" variant="outlined" density="comfortable" />
            </v-col>
            <v-col cols="12" sm="6">
              <v-select v-model="payForm.method" :items="METHODS" label="Method" variant="outlined" density="comfortable" />
            </v-col>
          </v-row>
          <v-text-field
            v-model="payForm.reference"
            :label="payNeedsReference ? 'Reference (required)' : 'Reference (optional)'"
            hint="A repeated method and reference is recorded only once"
            persistent-hint
            variant="outlined"
            density="comfortable"
            class="mb-1"
          />
          <v-text-field v-model="payForm.paidOn" type="date" label="Paid on" :max="todayIso()" variant="outlined" density="comfortable" class="mb-1" />
          <v-text-field v-model="payForm.note" label="Note (optional)" variant="outlined" density="comfortable" />
        </v-card-text>
        <v-card-actions class="pa-5 pt-0 justify-end ga-2">
          <v-btn variant="text" :disabled="payBusy" @click="payOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="payBusy" @click="recordPayment">Record payment</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- New password for the school's admin -->
    <v-dialog v-model="resetOpen" max-width="520">
      <v-card rounded="lg">
        <v-card-item class="pa-5 pb-2">
          <h2 class="text-h6">Make a new password?</h2>
        </v-card-item>
        <v-card-text class="pa-5 pt-3">
          <p class="text-body-2 mb-3">
            This makes a new temporary password for {{ detail?.admin?.name }}. The old password stops working at once. A session that
            is already open stays signed in until it expires, up to 8 hours.
          </p>
          <v-alert v-if="resetError" type="error" variant="tonal" role="alert">{{ resetError }}</v-alert>
        </v-card-text>
        <v-card-actions class="pa-5 pt-0 justify-end ga-2">
          <v-btn variant="text" :disabled="resetBusy" @click="resetOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="resetBusy" @click="makeNewPassword">Make new password</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <HandoverDialog :handover="handover" @close="handover = null" />
  </div>
</template>
