<script setup lang="ts">
// Lab: apparatus, chemicals and consumables on the shelf, the practicals they go to, and the movement log.
// Apparatus and chemicals are issued to a planned practical and returned from it. A count sets the stock to what was counted, with a reason.
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();

const tab = ref<'stock' | 'practicals'>('stock');
const search = ref('');
const lowOnly = ref(false);
const items = ref<any[]>([]);
const practicals = ref<any[]>([]);
const classes = ref<any[]>([]);
const error = ref('');
const info = ref('');
const busy = ref(false);
const roleItems = ROLE_ITEMS;

const categories = [
  { title: 'Apparatus (returned after use)', value: 'apparatus' },
  { title: 'Chemical', value: 'chemical' },
  { title: 'Consumable (used up)', value: 'consumable' },
];

// Item form (add and edit).
const itemDialog = ref(false);
const editingId = ref<string | null>(null);
const itemForm = reactive({ name: '', category: 'apparatus', unit: '', minimumLevel: 0, openingQuantity: 0, location: '', hazard: '' });

// Receive, count, issue and return share one dialog each.
const receiveDialog = ref(false);
const receiveTarget = ref<any>(null);
const receiveForm = reactive({ quantity: 1, note: '' });

const countDialog = ref(false);
const countTarget = ref<any>(null);
const countForm = reactive({ countedQuantity: 0, note: '' });

const moveDialog = ref(false);
const moveTarget = ref<any>(null);
const moveForm = reactive({ direction: 'issue' as 'issue' | 'return', practicalId: '', quantity: 1 });

const historyDialog = ref(false);
const historyTarget = ref<any>(null);
const history = ref<any[]>([]);

// Practicals.
const practicalDialog = ref(false);
const practicalForm = reactive({ classId: '', subject: '', title: '', practicalOn: '' });
const detailDialog = ref(false);
const detail = ref<any>(null);

const shareDialog = ref(false);
const shareTarget = ref<any>(null);
const shareForm = reactive({ toRoles: [] as string[], title: '' });

const practicalItems = computed(() =>
  practicals.value.map((p) => ({ title: `${p.title} · ${p.className} · ${shortDate(p.practicalOn)} · ${p.status}`, value: p.id, disabled: p.status === 'cancelled' })),
);
const classItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));

async function loadItems() {
  error.value = '';
  try {
    items.value = await api<any[]>('/lab/items', { query: { q: search.value.trim() || undefined, low: lowOnly.value ? 'true' : undefined } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadPracticals() {
  try {
    practicals.value = await api<any[]>('/lab/practicals');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openNewItem() {
  editingId.value = null;
  Object.assign(itemForm, { name: '', category: 'apparatus', unit: '', minimumLevel: 0, openingQuantity: 0, location: '', hazard: '' });
  itemDialog.value = true;
}

function openEditItem(i: any) {
  editingId.value = i.id;
  Object.assign(itemForm, { name: i.name, category: i.category, unit: i.unit, minimumLevel: i.minimumLevel, openingQuantity: 0, location: i.location ?? '', hazard: i.hazard ?? '' });
  itemDialog.value = true;
}

async function saveItem() {
  error.value = '';
  busy.value = true;
  const common = {
    name: itemForm.name.trim(),
    category: itemForm.category,
    unit: itemForm.unit.trim(),
    minimumLevel: Number(itemForm.minimumLevel) || 0,
    location: itemForm.location.trim() || undefined,
    hazard: itemForm.hazard.trim() || undefined,
  };
  try {
    if (editingId.value) await api(`/lab/items/${editingId.value}`, { method: 'PATCH', body: common });
    else await api('/lab/items', { method: 'POST', body: { ...common, openingQuantity: Number(itemForm.openingQuantity) || 0 } });
    itemDialog.value = false;
    info.value = 'Item saved.';
    await loadItems();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

function openReceive(i: any) {
  receiveTarget.value = i;
  Object.assign(receiveForm, { quantity: 1, note: '' });
  receiveDialog.value = true;
}

async function receive() {
  error.value = '';
  busy.value = true;
  try {
    await api(`/lab/items/${receiveTarget.value.id}/receive`, {
      method: 'POST',
      body: { quantity: Number(receiveForm.quantity), note: receiveForm.note.trim() || undefined },
    });
    receiveDialog.value = false;
    info.value = 'Stock received.';
    await loadItems();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

function openCount(i: any) {
  countTarget.value = i;
  Object.assign(countForm, { countedQuantity: i.quantity, note: '' });
  countDialog.value = true;
}

async function count() {
  error.value = '';
  busy.value = true;
  try {
    await api(`/lab/items/${countTarget.value.id}/count`, {
      method: 'POST',
      body: { countedQuantity: Number(countForm.countedQuantity), note: countForm.note.trim() },
    });
    countDialog.value = false;
    info.value = 'Count recorded.';
    await loadItems();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

function openMove(i: any, direction: 'issue' | 'return') {
  moveTarget.value = i;
  Object.assign(moveForm, { direction, practicalId: '', quantity: 1 });
  moveDialog.value = true;
}

async function move() {
  error.value = '';
  busy.value = true;
  const path = moveForm.direction === 'issue' ? 'issue' : 'return';
  try {
    await api(`/lab/items/${moveTarget.value.id}/${path}`, {
      method: 'POST',
      body: { practicalId: moveForm.practicalId, quantity: Number(moveForm.quantity) },
    });
    moveDialog.value = false;
    info.value = moveForm.direction === 'issue' ? 'Issued to the practical.' : 'Returned from the practical.';
    await loadItems();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function openHistory(i: any) {
  historyTarget.value = i;
  try {
    history.value = await api<any[]>('/lab/movements', { query: { itemId: i.id } });
    historyDialog.value = true;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function signed(n: number) {
  return n > 0 ? `+${n}` : `${n}`;
}

function openPractical() {
  Object.assign(practicalForm, { classId: '', subject: '', title: '', practicalOn: daysFromToday(0) });
  practicalDialog.value = true;
}

async function savePractical() {
  error.value = '';
  busy.value = true;
  try {
    await api('/lab/practicals', {
      method: 'POST',
      body: {
        classId: practicalForm.classId,
        subject: practicalForm.subject.trim(),
        title: practicalForm.title.trim(),
        practicalOn: practicalForm.practicalOn,
      },
    });
    practicalDialog.value = false;
    info.value = 'Practical planned.';
    await loadPracticals();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function openDetail(p: any) {
  error.value = '';
  try {
    detail.value = await api(`/lab/practicals/${p.id}`);
    detailDialog.value = true;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

// Marks a planned practical as done or cancelled. Once it is done, no more items can be issued to it.
async function setPracticalStatus(p: any, status: 'done' | 'cancelled') {
  error.value = '';
  try {
    await api(`/lab/practicals/${p.id}`, { method: 'PATCH', body: { status } });
    info.value = `Practical marked ${status}.`;
    await loadPracticals();
    if (detail.value?.id === p.id) await openDetail(p);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openShare(p: any) {
  shareTarget.value = p;
  Object.assign(shareForm, { toRoles: [], title: `Practical: ${p.title}` });
  shareDialog.value = true;
}

async function sharePractical() {
  error.value = '';
  busy.value = true;
  try {
    await api(`/lab/practicals/${shareTarget.value.id}/share`, {
      method: 'POST',
      body: { toRoles: shareForm.toRoles, title: shareForm.title.trim() },
    });
    shareDialog.value = false;
    info.value = 'Shared with the chosen roles. It appears in their inbox.';
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function printStock() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/lab/stock.pdf', { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, 'lab-stock.pdf');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function exportCsv() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/lab/items/export.csv', { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, 'lab-stock.csv');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function daysFromToday(n: number): string {
  const d = new Date(Date.now() + n * 86_400_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

let searchTimer: ReturnType<typeof setTimeout> | undefined;
watch(search, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadItems, 300);
});
watch(lowOnly, loadItems);

onMounted(async () => {
  if (!auth.can('lab.view')) return;
  try {
    classes.value = await api('/school/classes');
  } catch {
    // Classes are only needed for planning a practical.
  }
  await Promise.all([loadItems(), loadPracticals()]);
});
</script>

<template>
  <Gate perm="lab.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Lab</h1>
      <v-btn v-if="auth.can('lab.edit') && tab === 'stock'" variant="outlined" prepend-icon="mdi-plus" @click="openNewItem">Add item</v-btn>
      <v-btn v-if="auth.can('lab.edit') && tab === 'practicals'" color="primary" prepend-icon="mdi-flask-plus" @click="openPractical">Plan practical</v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3" closable @click:close="info = ''">{{ info }}</v-alert>

    <v-tabs v-model="tab" color="primary" class="mb-2">
      <v-tab value="stock">Stock</v-tab>
      <v-tab value="practicals">Practicals</v-tab>
    </v-tabs>

    <v-card v-if="tab === 'stock'">
      <v-card-text class="d-flex flex-wrap ga-3 align-center">
        <v-text-field v-model="search" label="Search items" prepend-inner-icon="mdi-magnify" hide-details clearable style="min-width: 200px" />
        <v-switch v-model="lowOnly" label="Low stock only" hide-details color="primary" />
        <v-spacer />
        <v-btn v-if="auth.can('lab.print')" variant="text" prepend-icon="mdi-file-pdf-box" :disabled="billing.frozen" @click="printStock">Stock sheet</v-btn>
        <v-btn v-if="auth.can('lab.save')" variant="text" prepend-icon="mdi-file-delimited" :disabled="billing.frozen" @click="exportCsv">CSV</v-btn>
      </v-card-text>
      <v-table>
        <thead>
          <tr>
            <th>Item</th>
            <th class="d-none d-sm-table-cell">Category</th>
            <th>In stock</th>
            <th class="d-none d-sm-table-cell">Minimum</th>
            <th class="d-none d-md-table-cell">Location</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="i in items" :key="i.id">
            <td>
              {{ i.name }}
              <v-chip v-if="i.low" size="x-small" color="warning" variant="tonal" class="ml-1">Low</v-chip>
              <div v-if="i.hazard" class="text-caption text-error">{{ i.hazard }}</div>
            </td>
            <td class="d-none d-sm-table-cell text-capitalize">{{ i.category }}</td>
            <td>{{ i.quantity }} {{ i.unit }}</td>
            <td class="d-none d-sm-table-cell">{{ i.minimumLevel }}</td>
            <td class="d-none d-md-table-cell">{{ i.location ?? '—' }}</td>
            <td class="text-right text-no-wrap">
              <template v-if="auth.can('lab.edit')">
                <v-btn variant="text" size="small" @click="openReceive(i)">Receive</v-btn>
                <v-btn variant="text" size="small" @click="openMove(i, 'issue')">Issue</v-btn>
                <v-btn variant="text" size="small" @click="openMove(i, 'return')">Return</v-btn>
                <v-btn variant="text" size="small" @click="openCount(i)">Count</v-btn>
                <v-btn icon="mdi-pencil" variant="text" size="small" aria-label="Edit item" @click="openEditItem(i)" />
              </template>
              <v-btn icon="mdi-history" variant="text" size="small" aria-label="Movement history" @click="openHistory(i)" />
            </td>
          </tr>
          <tr v-if="!items.length">
            <td colspan="6" class="text-medium-emphasis">No items yet. Add the first item to the lab stock.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-card v-else>
      <v-table>
        <thead>
          <tr>
            <th>Practical</th>
            <th class="d-none d-sm-table-cell">Class</th>
            <th>Date</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in practicals" :key="p.id">
            <td>
              {{ p.title }}
              <div class="text-caption text-medium-emphasis">{{ p.subject }}</div>
            </td>
            <td class="d-none d-sm-table-cell">{{ p.className }}</td>
            <td>{{ shortDate(p.practicalOn) }}</td>
            <td class="text-capitalize">{{ p.status }}</td>
            <td class="text-right text-no-wrap">
              <v-btn variant="text" size="small" @click="openDetail(p)">Open</v-btn>
              <v-btn v-if="auth.can('lab.edit') && p.status === 'planned'" variant="text" size="small" color="primary" @click="setPracticalStatus(p, 'done')">Mark done</v-btn>
              <v-btn v-if="auth.can('lab.share')" icon="mdi-share-variant" variant="text" size="small" aria-label="Share practical" @click="openShare(p)" />
            </td>
          </tr>
          <tr v-if="!practicals.length">
            <td colspan="5" class="text-medium-emphasis">No practicals planned yet.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="itemDialog" max-width="520">
      <v-card>
        <v-card-title>{{ editingId ? 'Edit item' : 'Add item' }}</v-card-title>
        <v-card-text>
          <v-text-field v-model="itemForm.name" label="Name" />
          <v-row dense>
            <v-col cols="6"><v-select v-model="itemForm.category" :items="categories" label="Category" /></v-col>
            <v-col cols="6"><v-text-field v-model="itemForm.unit" label="Unit" hint="pcs, ml, g, box" persistent-hint /></v-col>
          </v-row>
          <v-row dense>
            <v-col cols="6"><v-text-field v-model.number="itemForm.minimumLevel" type="number" min="0" label="Minimum level" /></v-col>
            <v-col v-if="!editingId" cols="6"><v-text-field v-model.number="itemForm.openingQuantity" type="number" min="0" label="Opening stock" /></v-col>
          </v-row>
          <v-text-field v-model="itemForm.location" label="Location (optional)" />
          <v-text-field v-model="itemForm.hazard" label="Safety note (optional)" hint="For example: Corrosive, wear goggles" persistent-hint />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="itemDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="itemForm.name.trim().length < 2 || !itemForm.unit.trim()" @click="saveItem">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="receiveDialog" max-width="420">
      <v-card>
        <v-card-title>Receive {{ receiveTarget?.name }}</v-card-title>
        <v-card-text>
          <v-text-field v-model.number="receiveForm.quantity" type="number" min="1" :label="`Quantity (${receiveTarget?.unit ?? ''})`" />
          <v-text-field v-model="receiveForm.note" label="Note (optional)" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="receiveDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!(receiveForm.quantity >= 1)" @click="receive">Receive</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="countDialog" max-width="420">
      <v-card>
        <v-card-title>Count {{ countTarget?.name }}</v-card-title>
        <v-card-text>
          <p class="text-body-2 mb-2">The book says {{ countTarget?.quantity }} {{ countTarget?.unit }}. Enter what is on the shelf.</p>
          <v-text-field v-model.number="countForm.countedQuantity" type="number" min="0" label="Counted" />
          <v-text-field v-model="countForm.note" label="Reason for any difference" hint="At least 3 characters" persistent-hint />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="countDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="typeof countForm.countedQuantity !== 'number' || countForm.note.trim().length < 3" @click="count">Save count</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="moveDialog" max-width="460">
      <v-card>
        <v-card-title>{{ moveForm.direction === 'issue' ? 'Issue' : 'Return' }} {{ moveTarget?.name }}</v-card-title>
        <v-card-text>
          <v-select v-model="moveForm.practicalId" :items="practicalItems" label="Practical" />
          <v-text-field v-model.number="moveForm.quantity" type="number" min="1" :label="`Quantity (${moveTarget?.unit ?? ''})`" />
          <p v-if="moveForm.direction === 'issue'" class="text-caption text-medium-emphasis">Only a planned practical can take items.</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="moveDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!moveForm.practicalId || !(moveForm.quantity >= 1)" @click="move">
            {{ moveForm.direction === 'issue' ? 'Issue' : 'Return' }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="historyDialog" max-width="560">
      <v-card>
        <v-card-title>History: {{ historyTarget?.name }}</v-card-title>
        <v-card-text>
          <v-list density="compact">
            <v-list-item v-for="m in history" :key="m.id" :title="`${m.kind} ${signed(m.quantity)} → ${m.balanceAfter} ${historyTarget?.unit ?? ''}`" :subtitle="`${shortDate(m.movedOn)} · ${m.byName}${m.note ? ` · ${m.note}` : ''}`" />
            <v-list-item v-if="!history.length" title="No movements yet." />
          </v-list>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="historyDialog = false">Close</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="practicalDialog" max-width="520">
      <v-card>
        <v-card-title>Plan a practical</v-card-title>
        <v-card-text>
          <v-select v-model="practicalForm.classId" :items="classItems" label="Class" />
          <v-row dense>
            <v-col cols="6"><v-text-field v-model="practicalForm.subject" label="Subject" /></v-col>
            <v-col cols="6"><v-text-field v-model="practicalForm.practicalOn" type="date" label="Date" /></v-col>
          </v-row>
          <v-text-field v-model="practicalForm.title" label="Title of the practical" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="practicalDialog = false">Cancel</v-btn>
          <v-btn
            color="primary"
            :loading="busy"
            :disabled="!practicalForm.classId || practicalForm.subject.trim().length < 2 || practicalForm.title.trim().length < 3"
            @click="savePractical"
          >
            Plan
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="detailDialog" max-width="560">
      <v-card v-if="detail">
        <v-card-title>{{ detail.title }}</v-card-title>
        <v-card-subtitle>{{ detail.className }} · {{ shortDate(detail.practicalOn) }} · <span class="text-capitalize">{{ detail.status }}</span></v-card-subtitle>
        <v-card-text>
          <v-table density="compact">
            <thead>
              <tr>
                <th>Item</th>
                <th>Issued</th>
                <th>Returned</th>
                <th>Still out</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in detail.lines" :key="l.itemId">
                <td>{{ l.name }}</td>
                <td>{{ l.issued }} {{ l.unit }}</td>
                <td>{{ l.returned }} {{ l.unit }}</td>
                <td>{{ l.outstanding }} {{ l.unit }}</td>
              </tr>
              <tr v-if="!detail.lines.length">
                <td colspan="4" class="text-medium-emphasis">Nothing issued yet.</td>
              </tr>
            </tbody>
          </v-table>
          <p v-if="detail.notes" class="text-body-2 mt-3">{{ detail.notes }}</p>
        </v-card-text>
        <v-card-actions>
          <v-btn v-if="auth.can('lab.edit') && detail.status === 'planned'" variant="text" color="error" @click="setPracticalStatus(detail, 'cancelled')">Cancel practical</v-btn>
          <v-spacer />
          <v-btn variant="text" @click="detailDialog = false">Close</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="shareDialog" max-width="520">
      <v-card>
        <v-card-title>Share practical</v-card-title>
        <v-card-text>
          <v-select v-model="shareForm.toRoles" :items="roleItems" label="Share with" multiple chips closable-chips />
          <v-text-field v-model="shareForm.title" label="Title" />
          <p class="text-caption text-medium-emphasis">The practical and what was issued to it go to the chosen roles' inbox.</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!shareForm.toRoles.length || shareForm.title.trim().length < 3" @click="sharePractical">Share</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </Gate>
</template>
