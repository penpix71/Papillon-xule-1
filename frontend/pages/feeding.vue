<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();

const tab = ref<'servings' | 'menus'>('servings');
const error = ref('');
const info = ref('');
const saving = ref(false);
const dialogError = ref('');
const maxDate = todayIso();
const SHARE_ROLES = ROLE_ITEMS;
const MEAL_ITEMS = [
  { title: 'Breakfast', value: 'breakfast' },
  { title: 'Lunch', value: 'lunch' },
  { title: 'Supper', value: 'supper' },
];
const mealLabel = (m: string) => MEAL_ITEMS.find((x) => x.value === m)?.title ?? m;

const from = ref(todayIso().slice(0, 8) + '01');
const to = ref(todayIso());
const summary = ref<any>(null);
const servings = ref<any[]>([]);
const menus = ref<any[]>([]);

async function load() {
  error.value = '';
  if (from.value > to.value) {
    error.value = 'The from date must be on or before the to date.';
    return;
  }
  try {
    const q = { from: from.value, to: to.value };
    const [s, sv, m] = await Promise.all([
      api<any>('/feeding/summary', { query: q }),
      api<any[]>('/feeding/servings', { query: q }),
      api<any[]>('/feeding/menus', { query: q }),
    ]);
    summary.value = s;
    servings.value = sv;
    menus.value = m;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

watch(tab, () => {
  info.value = '';
});
onMounted(load);

// ---- servings ----
const servingDialog = ref(false);
const serving = reactive({ onDate: todayIso(), meal: 'lunch', platesPrepared: null as number | null, platesServed: null as number | null, note: '' });

function openServing() {
  Object.assign(serving, { onDate: todayIso(), meal: 'lunch', platesPrepared: null, platesServed: null, note: '' });
  dialogError.value = '';
  servingDialog.value = true;
}

async function saveServing() {
  saving.value = true;
  dialogError.value = '';
  try {
    await api('/feeding/servings', {
      method: 'PUT',
      body: {
        onDate: serving.onDate,
        meal: serving.meal,
        platesPrepared: Number(serving.platesPrepared),
        platesServed: Number(serving.platesServed),
        note: serving.note.trim() || undefined,
      },
    });
    servingDialog.value = false;
    info.value = 'Servings saved.';
    await load();
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

// ---- menus ----
const menuDialog = ref(false);
const menu = reactive({ onDate: todayIso(), meal: 'lunch', description: '', costPerPlate: null as number | null });

function openMenu(m?: any) {
  Object.assign(
    menu,
    m ? { onDate: m.onDate, meal: m.meal, description: m.description, costPerPlate: m.costPerPlate } : { onDate: todayIso(), meal: 'lunch', description: '', costPerPlate: null },
  );
  dialogError.value = '';
  menuDialog.value = true;
}

async function saveMenu() {
  saving.value = true;
  dialogError.value = '';
  const t = menu.costPerPlate as number | string | null;
  try {
    await api('/feeding/menus', {
      method: 'PUT',
      body: {
        onDate: menu.onDate,
        meal: menu.meal,
        description: menu.description.trim(),
        // An empty cost leaves the meal unpriced, so it counts as zero in the cost total.
        costPerPlate: t === null || t === '' ? null : Number(t),
      },
    });
    menuDialog.value = false;
    info.value = 'Menu saved.';
    await load();
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

// ---- print, save, share ----
async function printReport() {
  try {
    const blob = await api<Blob>('/feeding/report.pdf', { query: { from: from.value, to: to.value }, responseType: 'blob' });
    downloadBlob(blob, `feeding-report-${from.value}-${to.value}.pdf`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function exportCsv() {
  try {
    const blob = await api<Blob>('/feeding/export.csv', { query: { from: from.value, to: to.value }, responseType: 'blob' });
    downloadBlob(blob, `feeding-${from.value}-${to.value}.csv`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

const shareDialog = ref(false);
const share = reactive({ toRoles: ['bursar'] as string[], title: '' });

function openShare() {
  share.title = `Feeding ${from.value} to ${to.value}`;
  dialogError.value = '';
  shareDialog.value = true;
}

async function sendShare() {
  saving.value = true;
  dialogError.value = '';
  try {
    await api('/feeding/share', { method: 'POST', body: { from: from.value, to: to.value, toRoles: share.toRoles, title: share.title } });
    shareDialog.value = false;
    info.value = 'Shared with the chosen roles.';
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Gate perm="feeding.view">
    <h1 class="text-h5 mb-3">Feeding</h1>

    <v-card class="pa-3 mb-3">
      <div class="d-flex flex-wrap ga-2 align-center">
        <v-text-field v-model="from" type="date" label="From" :max="maxDate" hide-details style="min-width: 160px" @change="load" />
        <v-text-field v-model="to" type="date" label="To" :max="maxDate" hide-details style="min-width: 160px" @change="load" />
        <v-spacer />
        <v-btn variant="tonal" :disabled="!auth.can('feeding.print')" @click="printReport">Print report</v-btn>
        <v-btn variant="tonal" :disabled="!auth.can('feeding.save')" @click="exportCsv">Export CSV</v-btn>
        <v-btn variant="tonal" :disabled="!auth.can('feeding.share')" @click="openShare">Share</v-btn>
      </div>
    </v-card>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <v-row v-if="summary" dense class="mb-3">
      <v-col cols="6" sm="4" md="2"><v-card class="pa-3" variant="tonal"><div class="text-caption">Days</div><div class="text-h6">{{ summary.days }}</div></v-card></v-col>
      <v-col cols="6" sm="4" md="2"><v-card class="pa-3" variant="tonal"><div class="text-caption">Plates served</div><div class="text-h6">{{ summary.platesServed }}</div></v-card></v-col>
      <v-col cols="6" sm="4" md="2"><v-card class="pa-3" variant="tonal"><div class="text-caption">Wasted</div><div class="text-h6">{{ summary.wasted }}</div></v-card></v-col>
      <v-col cols="6" sm="4" md="2"><v-card class="pa-3" variant="tonal"><div class="text-caption">Total cost</div><div class="text-h6">{{ ugx(summary.cost) }}</div></v-card></v-col>
      <v-col cols="6" sm="4" md="2"><v-card class="pa-3" variant="tonal"><div class="text-caption">Average per plate</div><div class="text-h6">{{ ugx(summary.averagePerPlate) }}</div></v-card></v-col>
      <v-col cols="6" sm="4" md="2"><v-card class="pa-3" variant="tonal"><div class="text-caption">Unpriced meals</div><div class="text-h6">{{ summary.unpricedMeals }}</div></v-card></v-col>
    </v-row>

    <v-tabs v-model="tab" density="comfortable" class="mb-3">
      <v-tab value="servings">Servings</v-tab>
      <v-tab value="menus">Menus</v-tab>
    </v-tabs>

    <v-window v-model="tab">
      <v-window-item value="servings">
        <div class="mb-3">
          <v-btn color="primary" :disabled="!auth.can('feeding.edit')" @click="openServing">Record servings</v-btn>
        </div>
        <p v-if="!servings.length" class="text-medium-emphasis">No servings recorded in this period.</p>
        <v-card v-for="s in servings" :key="`${s.onDate}-${s.meal}`" class="pa-3 mb-2" variant="outlined">
          <div class="d-flex flex-wrap align-center ga-2">
            <div class="flex-grow-1" style="min-width: 0">
              <div class="font-weight-medium">{{ shortDate(s.onDate) }} · {{ mealLabel(s.meal) }}</div>
              <div class="text-body-2 text-medium-emphasis">{{ s.description ?? 'No menu set' }}</div>
            </div>
            <v-chip size="small" variant="tonal" :color="s.costPerPlate === null ? 'warning' : 'default'">
              {{ s.costPerPlate === null ? 'Unpriced' : ugx(s.cost) }}
            </v-chip>
          </div>
          <div class="text-body-2 mt-1">Prepared {{ s.platesPrepared }} · served {{ s.platesServed }}<span v-if="s.note"> · {{ s.note }}</span></div>
        </v-card>
      </v-window-item>

      <v-window-item value="menus">
        <div class="mb-3">
          <v-btn color="primary" :disabled="!auth.can('feeding.edit')" @click="openMenu()">Set a menu</v-btn>
        </div>
        <p v-if="!menus.length" class="text-medium-emphasis">No menus in this period.</p>
        <v-card v-for="m in menus" :key="m.id" class="pa-3 mb-2" variant="outlined">
          <div class="d-flex align-center ga-2">
            <div class="flex-grow-1" style="min-width: 0">
              <div class="font-weight-medium">{{ shortDate(m.onDate) }} · {{ mealLabel(m.meal) }}</div>
              <div class="text-body-2">{{ m.description }}</div>
              <div class="text-body-2 text-medium-emphasis">{{ m.costPerPlate === null ? 'No cost per plate' : ugx(m.costPerPlate) + ' per plate' }}</div>
            </div>
            <v-btn size="small" variant="text" :disabled="!auth.can('feeding.edit')" @click="openMenu(m)">Edit</v-btn>
          </div>
        </v-card>
      </v-window-item>
    </v-window>

    <!-- Servings -->
    <v-dialog v-model="servingDialog" max-width="480">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Record servings</div>
        <v-text-field v-model="serving.onDate" type="date" label="Date" :max="maxDate" />
        <v-select v-model="serving.meal" :items="MEAL_ITEMS" label="Meal" />
        <v-row>
          <v-col cols="12" sm="6"><v-text-field v-model.number="serving.platesPrepared" type="number" min="0" label="Plates prepared" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model.number="serving.platesServed" type="number" min="0" label="Plates served" /></v-col>
        </v-row>
        <v-text-field v-model="serving.note" label="Note (optional)" maxlength="200" />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="servingDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="serving.platesPrepared === null || serving.platesServed === null" @click="saveServing">Save</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Menu -->
    <v-dialog v-model="menuDialog" max-width="480">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Menu</div>
        <v-row>
          <v-col cols="12" sm="6"><v-text-field v-model="menu.onDate" type="date" label="Date" /></v-col>
          <v-col cols="12" sm="6"><v-select v-model="menu.meal" :items="MEAL_ITEMS" label="Meal" /></v-col>
        </v-row>
        <v-text-field v-model="menu.description" label="What is cooked" maxlength="300" />
        <v-text-field v-model.number="menu.costPerPlate" type="number" min="0" label="Cost per plate (UGX, optional)" />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="menuDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="menu.description.trim().length < 2" @click="saveMenu">Save</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Share -->
    <v-dialog v-model="shareDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Share the feeding figures</div>
        <v-select v-model="share.toRoles" :items="SHARE_ROLES" label="Share with" multiple chips closable-chips />
        <v-text-field v-model="share.title" label="Title" />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="!share.toRoles.length || share.title.trim().length < 3" @click="sendShare">Share</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
