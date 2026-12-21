<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();

const CLASS_LEVELS = ['Nursery', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6'];

const terms = ref<any[]>([]);
const termId = ref<string | null>(null);
const structures = ref<any[]>([]);
const loading = ref(false);
const error = ref('');
const notice = ref('');

const canEdit = computed(() => auth.can('fees.edit'));
const termItems = computed(() => terms.value.map((t) => ({ title: t.isCurrent ? `${t.name} (current)` : t.name, value: t.id })));
const sorted = computed(() =>
  [...structures.value].sort((a, b) => CLASS_LEVELS.indexOf(a.level) - CLASS_LEVELS.indexOf(b.level) || Number(a.boarding) - Number(b.boarding)),
);
// Levels with no day fee yet. Every day learner needs one before invoices can be made.
const missingDay = computed(() => CLASS_LEVELS.filter((l) => !structures.value.some((s) => s.level === l && !s.boarding)));

async function loadTerms() {
  terms.value = await api<any[]>('/school/terms');
  if (!termId.value) {
    termId.value = (terms.value.find((t) => t.isCurrent) ?? terms.value[0])?.id ?? null;
  }
}

async function loadStructures() {
  if (!termId.value) {
    structures.value = [];
    return;
  }
  structures.value = await api<any[]>('/fees/structures', { query: { termId: termId.value } });
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    await loadTerms();
    await loadStructures();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}

watch(termId, () => {
  loadStructures().catch((e) => (error.value = errorMessage(e)));
});

// Add or change a structure. A level and day/boarding pair has one structure per term, so saving replaces its items.
type FeeRow = { name: string; amount: string };
const dlg = reactive({
  open: false,
  busy: false,
  error: '',
  editing: false,
  level: 'S1',
  boarding: false,
  items: [] as FeeRow[],
});

const dlgTotal = computed(() => dlg.items.reduce((sum, i) => sum + (/^\d+$/.test(i.amount.trim()) ? Number(i.amount.trim()) : 0), 0));
const dlgProblem = computed(() => {
  if (!termId.value) return 'Choose a term first.';
  if (!dlg.items.length) return 'Add at least one fee.';
  for (const i of dlg.items) {
    if (i.name.trim().length < 2 || i.name.trim().length > 60) return 'Each fee needs a name between 2 and 60 characters, such as Tuition.';
    if (!/^\d+$/.test(i.amount.trim())) return `Enter the amount for ${i.name.trim() || 'each fee'} in whole shillings, such as 150000.`;
  }
  return '';
});

function openNew() {
  const firstMissing = missingDay.value[0] ?? 'S1';
  Object.assign(dlg, {
    open: true,
    busy: false,
    error: '',
    editing: false,
    level: firstMissing,
    boarding: false,
    items: [
      { name: 'Tuition', amount: '' },
      { name: 'Development fund', amount: '' },
    ],
  });
}

function openEdit(s: any) {
  Object.assign(dlg, {
    open: true,
    busy: false,
    error: '',
    editing: true,
    level: s.level,
    boarding: !!s.boarding,
    items: (s.items ?? []).map((i: any) => ({ name: i.name, amount: String(i.amount) })),
  });
}

function addItem() {
  dlg.items.push({ name: '', amount: '' });
}

function removeItem(index: number) {
  dlg.items.splice(index, 1);
}

async function saveStructure() {
  if (dlgProblem.value) {
    dlg.error = dlgProblem.value;
    return;
  }
  dlg.busy = true;
  dlg.error = '';
  try {
    await api('/fees/structures', {
      method: 'PUT',
      body: {
        termId: termId.value,
        level: dlg.level,
        boarding: dlg.boarding,
        items: dlg.items.map((i) => ({ name: i.name.trim(), amount: Number(i.amount.trim()) })),
      },
    });
    notice.value = `${dlg.level} ${dlg.boarding ? 'boarding' : 'day'} fees are saved.`;
    dlg.open = false;
    await loadStructures();
  } catch (e) {
    dlg.error = errorMessage(e);
  } finally {
    dlg.busy = false;
  }
}

onMounted(() => {
  if (auth.can('fees.view')) load();
});
</script>

<template>
  <Gate perm="fees.view">
    <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-5">
      <div>
        <h1 class="text-h5 mb-1">Fee structures</h1>
        <div class="text-body-2" style="color: var(--xule-muted)">
          What each class pays for a term. Invoices are made from these amounts, in UGX.
        </div>
      </div>
      <div class="d-flex align-center ga-3">
        <v-select
          v-model="termId"
          :items="termItems"
          label="Term"
          density="compact"
          style="min-width: 220px"
          hide-details
        />
        <v-btn v-if="canEdit && termId" color="primary" variant="flat" @click="openNew">Add fees</v-btn>
      </div>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-4" closable @click:close="error = ''">{{ error }}</v-alert>
    <v-alert v-if="notice" type="success" variant="tonal" class="mb-4" closable @click:close="notice = ''">{{ notice }}</v-alert>
    <v-alert v-if="!canEdit" type="info" variant="tonal" class="mb-4">
      You can see the fees but not change them. Ask the bursar or head teacher.
    </v-alert>
    <v-alert v-if="termId && missingDay.length && !loading" type="warning" variant="tonal" class="mb-4">
      Day fees are not set yet for {{ missingDay.join(', ') }}.
    </v-alert>

    <v-card class="pa-4">
      <v-table>
        <thead>
          <tr>
            <th>Class</th>
            <th>Learners</th>
            <th>Fees</th>
            <th class="text-right">Total</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in sorted" :key="s.id">
            <td class="font-weight-medium">{{ s.level }}</td>
            <td>
              <v-chip size="small" variant="tonal" :color="s.boarding ? 'secondary' : 'primary'">
                {{ s.boarding ? 'Boarding' : 'Day' }}
              </v-chip>
            </td>
            <td>
              <div v-for="i in s.items" :key="i.name" class="d-flex justify-space-between ga-6" style="max-width: 420px">
                <span>{{ i.name }}</span>
                <span>{{ ugx(i.amount) }}</span>
              </div>
            </td>
            <td class="text-right font-weight-bold">{{ ugx(s.total) }}</td>
            <td class="text-right">
              <v-btn v-if="canEdit" variant="text" size="small" class="text-primary" @click="openEdit(s)">Edit</v-btn>
            </td>
          </tr>
          <tr v-if="!loading && termId && !structures.length">
            <td colspan="5" class="text-medium-emphasis">No fees set for this term yet.</td>
          </tr>
          <tr v-if="!termId && !loading">
            <td colspan="5" class="text-medium-emphasis">Add a term in School setup first.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="dlg.open" max-width="600">
      <v-card class="pa-4">
        <h2 class="text-h6 mb-1">{{ dlg.editing ? `Edit ${dlg.level} ${dlg.boarding ? 'boarding' : 'day'} fees` : 'Add fees for a class' }}</h2>
        <div class="text-body-2 mb-4" style="color: var(--xule-muted)">
          {{
            dlg.editing
              ? 'Change the items or amounts. Saving replaces this class\u2019s fees for the term.'
              : 'Pick the class and whether learners board. Saving replaces any fees already set for that class in this term.'
          }}
        </div>
        <v-alert v-if="dlg.error" type="error" variant="tonal" class="mb-3">{{ dlg.error }}</v-alert>

        <div class="d-flex ga-3 flex-wrap">
          <v-select
            v-model="dlg.level"
            :items="CLASS_LEVELS"
            label="Class"
            :disabled="dlg.editing"
            style="min-width: 160px; flex: 1"
          />
          <v-select
            v-model="dlg.boarding"
            :items="[
              { title: 'Day learners', value: false },
              { title: 'Boarding learners', value: true },
            ]"
            label="Learners"
            :disabled="dlg.editing"
            style="min-width: 180px; flex: 1"
          />
        </div>

        <div class="text-subtitle-2 font-weight-bold mt-2 mb-2">Fees</div>
        <div v-for="(item, index) in dlg.items" :key="index" class="d-flex ga-3 align-center">
          <v-text-field v-model="item.name" label="Fee name" style="flex: 2" />
          <v-text-field v-model="item.amount" label="Amount (UGX)" inputmode="numeric" style="flex: 1" />
          <v-btn icon="mdi-close" variant="text" size="small" :aria-label="`Remove ${item.name || 'this fee'}`" @click="removeItem(index)" />
        </div>
        <v-btn variant="text" class="text-primary px-0" prepend-icon="mdi-plus" @click="addItem">Add a fee</v-btn>

        <div class="d-flex justify-space-between align-center mt-4 pt-3" style="border-top: 1px dashed var(--xule-border)">
          <span class="text-subtitle-2">Total</span>
          <span class="text-h6 font-weight-bold">{{ ugx(dlgTotal) }}</span>
        </div>

        <div class="d-flex justify-end ga-2 mt-4">
          <v-btn variant="text" class="text-primary" @click="dlg.open = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="dlg.busy" @click="saveStructure">Save fees</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
