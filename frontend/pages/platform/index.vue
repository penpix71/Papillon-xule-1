<script setup lang="ts">
import { usePlatformStore } from '~/stores/platform';
import type { HandoverView } from '~/types/handover';

definePageMeta({ layout: 'platform', middleware: 'platform' });
useHead({ title: 'Schools · Papillon Xule' });

// The school's subscription, summarised for the list.
interface BillingSummary {
  state: 'not_billed' | 'paid' | 'due' | 'grace' | 'frozen';
  balance: number;
  graceEnds: string | null;
  daysLeft: number | null;
  planAmount: number | null;
  cycleMonths: number | null;
}

interface SchoolRow {
  id: string;
  name: string;
  createdAt: string;
  signupCode: string | null;
  admin: { name: string; email: string; phone: string | null; mustChangePassword: boolean } | null;
  billing: BillingSummary;
}

// What the server returns for a new or reset admin account. The password is inside `message`, shown once.
interface Handover {
  subject: string;
  message: string;
  whatsappPhone: string | null;
}

const CYCLES = [
  { title: 'Monthly', value: '1' },
  { title: 'Every 3 months (termly)', value: '3' },
  { title: 'Yearly', value: '12' },
];

const platform = usePlatformStore();
const schools = ref<SchoolRow[]>([]);
const loading = ref(true);
const loadError = ref('');

function prettyDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function cycleLabel(months: number | null) {
  return CYCLES.find((c) => c.value === String(months))?.title ?? '';
}

// The chip on each school: where its subscription stands today.
function billingChip(b: BillingSummary): { color: string; text: string } {
  if (b.state === 'paid') return { color: 'success', text: 'Paid up' };
  if (b.state === 'due') return { color: 'info', text: 'Payment due' };
  if (b.state === 'grace') return { color: 'warning', text: `Overdue · ${b.daysLeft ?? 0} ${b.daysLeft === 1 ? 'day' : 'days'} left` };
  if (b.state === 'frozen') return { color: 'error', text: `Printing paused · ${ugx(b.balance)} owed` };
  return { color: 'grey', text: 'No plan set yet' };
}

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    schools.value = await platform.call<SchoolRow[]>('/platform/schools');
  } catch (e) {
    loadError.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}
onMounted(load);

// ---- Register a school ----

const EMPTY = {
  schoolName: '',
  emisNumber: '',
  address: '',
  schoolPhone: '',
  adminName: '',
  adminEmail: '',
  adminPhone: '',
  planAmount: '',
  cycleMonths: '1',
  startsOn: '',
};
type RegisterForm = typeof EMPTY;

const form = reactive<RegisterForm>({ ...EMPTY });
const fieldErrors = reactive<Partial<Record<keyof RegisterForm, string>>>({});
const showRegister = ref(false);
const registering = ref(false);
const registerError = ref('');
const phonePattern = /^\+?[\d\s-]{9,20}$/;
const phoneHint = 'Enter a phone number, for example +256 772 123 456.';

function openRegister() {
  Object.assign(form, EMPTY, { startsOn: todayIso() });
  for (const key of Object.keys(fieldErrors) as (keyof RegisterForm)[]) delete fieldErrors[key];
  registerError.value = '';
  showRegister.value = true;
}

function checkForm(): boolean {
  for (const key of Object.keys(fieldErrors) as (keyof RegisterForm)[]) delete fieldErrors[key];
  if (form.schoolName.trim().length < 3) fieldErrors.schoolName = 'Enter the school name (at least 3 characters).';
  if (form.adminName.trim().length < 3) fieldErrors.adminName = 'Enter the head teacher’s full name.';
  if (!/^\S+@\S+\.\S+$/.test(form.adminEmail.trim())) fieldErrors.adminEmail = 'Enter a valid email address.';
  if (form.schoolPhone.trim() && !phonePattern.test(form.schoolPhone.trim())) fieldErrors.schoolPhone = phoneHint;
  if (form.adminPhone.trim() && !phonePattern.test(form.adminPhone.trim())) fieldErrors.adminPhone = phoneHint;
  if (!/^[1-9]\d{0,8}$/.test(form.planAmount.trim())) fieldErrors.planAmount = 'Enter the amount the school pays each cycle, in shillings (numbers only).';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.startsOn)) fieldErrors.startsOn = 'Choose the day the subscription starts.';
  return Object.keys(fieldErrors).length === 0;
}

// Empty optional fields are left out, so the server sees only what was typed. The amount and cycle are numbers.
function registerBody() {
  const body: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(form)) {
    const clean = value.trim();
    if (clean) body[key] = clean;
  }
  body.planAmount = Number(form.planAmount.trim());
  body.cycleMonths = Number(form.cycleMonths);
  return body;
}

async function register() {
  registerError.value = '';
  if (!checkForm()) return;
  registering.value = true;
  try {
    const res = await platform.call<{
      school: { id: string; name: string; signupCode: string };
      admin: { name: string; email: string; phone: string | null };
      handover: Handover;
    }>('/platform/schools', { method: 'POST', body: registerBody() });
    showRegister.value = false;
    openHandover({
      ...res.handover,
      schoolName: res.school.name,
      adminName: res.admin.name,
      adminEmail: res.admin.email,
    });
    await load();
  } catch (e) {
    registerError.value = errorMessage(e);
  } finally {
    registering.value = false;
  }
}

// ---- Handover: the one message with the sign-in details ----

const handover = ref<HandoverView | null>(null);

function openHandover(view: HandoverView) {
  handover.value = view;
}

// ---- New password for a school's admin ----

const resetTarget = ref<SchoolRow | null>(null);
const resetting = ref(false);
const resetError = ref('');
const showReset = computed({
  get: () => resetTarget.value !== null,
  set: (open: boolean) => {
    if (!open) resetTarget.value = null;
  },
});

function askNewPassword(school: SchoolRow) {
  resetError.value = '';
  resetTarget.value = school;
}

async function makeNewPassword() {
  const target = resetTarget.value;
  if (!target) return;
  resetting.value = true;
  resetError.value = '';
  try {
    const res = await platform.call<{ admin: { name: string; email: string; phone: string | null }; handover: Handover }>(
      `/platform/schools/${target.id}/admin-password`,
      { method: 'POST' },
    );
    resetTarget.value = null;
    openHandover({
      ...res.handover,
      schoolName: target.name,
      adminName: res.admin.name,
      adminEmail: res.admin.email,
    });
    await load();
  } catch (e) {
    resetError.value = errorMessage(e);
  } finally {
    resetting.value = false;
  }
}
</script>

<template>
  <div>
    <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-5">
      <div>
        <h1 class="text-h5">Schools</h1>
        <p class="text-body-2 text-medium-emphasis">
          Register a school to create its head teacher account and set its subscription. Then send the sign-in details in one message.
        </p>
      </div>
      <v-btn color="primary" prepend-icon="mdi-plus" @click="openRegister">Register a school</v-btn>
    </div>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4" role="alert">{{ loadError }}</v-alert>
    <v-progress-linear v-if="loading" indeterminate class="mb-4" />

    <v-card v-if="!loading && !loadError && schools.length === 0" class="pa-6 text-center" variant="outlined" rounded="lg">
      <p class="text-body-1 mb-1">No schools yet.</p>
      <p class="text-body-2 text-medium-emphasis">Register the first school to get started.</p>
    </v-card>

    <v-card v-for="s in schools" :key="s.id" class="mb-4" variant="outlined" rounded="lg">
      <v-card-item>
        <v-card-title class="text-wrap">
          <NuxtLink :to="`/platform/schools/${s.id}`" class="school-link">{{ s.name }}</NuxtLink>
        </v-card-title>
        <v-card-subtitle>Registered {{ prettyDate(s.createdAt) }}</v-card-subtitle>
      </v-card-item>
      <v-card-text>
        <v-chip :color="billingChip(s.billing).color" variant="tonal" size="small" class="mb-3">
          {{ billingChip(s.billing).text }}
        </v-chip>
        <div v-if="s.billing.planAmount" class="text-body-2 mb-3">
          Plan: {{ ugx(s.billing.planAmount) }} · {{ cycleLabel(s.billing.cycleMonths) }}
        </div>
        <div v-if="s.admin" class="mb-3">
          <div class="text-body-1 font-weight-medium">{{ s.admin.name }}</div>
          <div class="text-body-2">{{ s.admin.email }}</div>
          <div v-if="s.admin.phone" class="text-body-2">{{ s.admin.phone }}</div>
          <v-chip
            v-if="s.admin.mustChangePassword"
            color="warning"
            size="small"
            variant="tonal"
            class="mt-2"
            prepend-icon="mdi-key-alert"
          >
            Temporary password, not yet changed
          </v-chip>
        </div>
        <div v-else class="text-body-2 text-medium-emphasis mb-3">This school has no admin account.</div>
        <div class="text-body-2">Staff sign-up code: <code>{{ s.signupCode ?? '—' }}</code></div>
      </v-card-text>
      <v-card-actions class="flex-wrap">
        <v-btn variant="text" prepend-icon="mdi-open-in-new" :to="`/platform/schools/${s.id}`">Open</v-btn>
        <v-btn v-if="s.admin" variant="text" prepend-icon="mdi-key-change" @click="askNewPassword(s)">New admin password</v-btn>
      </v-card-actions>
    </v-card>

    <!-- Register a school -->
    <v-dialog v-model="showRegister" max-width="620" scrollable>
      <v-card rounded="lg">
        <v-card-item class="pa-5 pb-2">
          <h2 class="text-h6">Register a school</h2>
          <p class="text-body-2 text-medium-emphasis">
            The head teacher gets a temporary password and must choose their own at first sign-in.
          </p>
        </v-card-item>
        <v-card-text class="pa-5 pt-3">
          <v-alert v-if="registerError" type="error" variant="tonal" class="mb-4" role="alert">{{ registerError }}</v-alert>
          <v-text-field
            v-model="form.schoolName"
            label="School name"
            :error-messages="fieldErrors.schoolName"
            variant="outlined"
            density="comfortable"
            class="mb-1"
          />
          <v-text-field v-model="form.emisNumber" label="EMIS number (optional)" variant="outlined" density="comfortable" class="mb-1" />
          <v-text-field v-model="form.address" label="School address (optional)" variant="outlined" density="comfortable" class="mb-1" />
          <v-text-field
            v-model="form.schoolPhone"
            label="School phone (optional)"
            :error-messages="fieldErrors.schoolPhone"
            variant="outlined"
            density="comfortable"
            class="mb-4"
          />
          <div class="text-subtitle-2 mb-2">Head teacher (school admin)</div>
          <v-text-field
            v-model="form.adminName"
            label="Full name"
            :error-messages="fieldErrors.adminName"
            variant="outlined"
            density="comfortable"
            class="mb-1"
          />
          <v-text-field
            v-model="form.adminEmail"
            label="Email"
            type="email"
            :error-messages="fieldErrors.adminEmail"
            variant="outlined"
            density="comfortable"
            class="mb-1"
          />
          <v-text-field
            v-model="form.adminPhone"
            label="WhatsApp phone (optional)"
            hint="Opens WhatsApp straight to this number"
            persistent-hint
            :error-messages="fieldErrors.adminPhone"
            variant="outlined"
            density="comfortable"
            class="mb-4"
          />
          <div class="text-subtitle-2 mb-1">Subscription</div>
          <p class="text-body-2 text-medium-emphasis mb-3">
            If an invoice is still unpaid 30 days after it falls due, printing and exports pause. Marks and fees keep working.
          </p>
          <v-text-field
            v-model="form.planAmount"
            label="Amount per cycle (UGX)"
            inputmode="numeric"
            hint="For example 150000"
            persistent-hint
            :error-messages="fieldErrors.planAmount"
            variant="outlined"
            density="comfortable"
            class="mb-1"
          />
          <v-select v-model="form.cycleMonths" :items="CYCLES" label="Billing cycle" variant="outlined" density="comfortable" class="mb-1" />
          <v-text-field
            v-model="form.startsOn"
            type="date"
            label="Subscription starts on"
            hint="The first invoice falls due on this day"
            persistent-hint
            :error-messages="fieldErrors.startsOn"
            variant="outlined"
            density="comfortable"
          />
        </v-card-text>
        <v-card-actions class="pa-5 pt-0 justify-end ga-2">
          <v-btn variant="text" :disabled="registering" @click="showRegister = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="registering" @click="register">Register school</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <HandoverDialog :handover="handover" @close="handover = null" />

    <!-- New password for the school's admin -->
    <v-dialog v-model="showReset" max-width="520">
      <v-card v-if="resetTarget" rounded="lg">
        <v-card-item class="pa-5 pb-2">
          <h2 class="text-h6">Make a new password?</h2>
        </v-card-item>
        <v-card-text class="pa-5 pt-3">
          <p class="text-body-2 mb-3">
            This makes a new temporary password for {{ resetTarget.admin?.name }} at {{ resetTarget.name }}. The old password
            stops working at once. A session that is already open stays signed in until it expires, up to 8 hours.
          </p>
          <v-alert v-if="resetError" type="error" variant="tonal" role="alert">{{ resetError }}</v-alert>
        </v-card-text>
        <v-card-actions class="pa-5 pt-0 justify-end ga-2">
          <v-btn variant="text" :disabled="resetting" @click="resetTarget = null">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="resetting" @click="makeNewPassword">Make new password</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
.school-link {
  color: inherit;
  text-decoration: none;
}
.school-link:hover {
  text-decoration: underline;
}
</style>
