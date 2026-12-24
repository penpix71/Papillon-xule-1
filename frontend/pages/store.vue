<script setup lang="ts">
// School store: stock with its value, goods received at a unit cost, and requisitions from departments.
// A requisition only takes stock when the bursar or head teacher approves it (store.approve). Nobody approves their own request.
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();

const tab = ref<'stock' | 'requisitions'>('stock');
const search = ref('');
const lowOnly = ref(false);
const items = ref<any[]>([]);
const requisitions = ref<any[]>([]);
const reqStatus = ref<'pending' | 'approved' | 'rejected' | 'all'>('pending');
const error = ref('');
const info = ref('');
const busy = ref(false);
const roleItems = ROLE_ITEMS;

const reqStatusItems = [
  { title: 'Waiting for approval', value: 'pending' },
  { title: 'Approved', value: 'approved' },
  { title: 'Rejected', value: 'rejected' },
  { title: 'All', value: 'all' },
];

const itemDialog = ref(false);
const editingId = ref<string | null>(null);
const itemForm = reactive({ name: '', category: '', unit: '', reorderLevel: 0 });

const receiveDialog = ref(false);
const receiveTarget = ref<any>(null);
const receiveForm = reactive({ quantity: 1, unitCost: 0, supplier: '', deliveryNote: '', receivedOn: '' });

const adjustDialog = ref(false);
const adjustTarget = ref<any>(null);
const adjustForm = reactive({ newQuantity: 0, reason: '' });

const reqDialog = ref(false);
const reqForm = reactive({ department: '', note: '', lines: [{ itemId: '', quantity: 1 }] as { itemId: string; quantity: number }[] });

const detailDialog = ref(false);
const detail = ref<any>(null);
const decisionDialog = ref(false);
const decisionMode = ref<'approve' | 'reject'>('approve');
const decisionNote = ref('');

const shareDialog = ref(false);
const shareTarget = ref<any>(null);
const shareForm = reactive({ toRoles: [] as string[], title: '' });

const itemOptions = computed(() => items.value.map((i) => ({ title: `${i.name} · ${i.quantity} ${i.unit} in stock`, value: i.id })));
const totalValue = computed(() => items.value.reduce((s, i) => s + Number(i.value ?? 0), 0));

function daysFromToday(n: number): string {
  const d = new Date(Date.now() + n * 86_400_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

async function loadItems() {
  error.value = '';
  try {
    items.value = await api<any[]>('/store/items', { query: { q: search.value.trim() || undefined, low: lowOnly.value ? 'true' : undefined } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadRequisitions() {
  try {
    requisitions.value = await api<any[]>('/store/requisitions', { query: { status: reqStatus.value } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openNewItem() {
  editingId.value = null;
  Object.assign(itemForm, { name: '', category: '', unit: '', reorderLevel: 0 });
  itemDialog.value = true;
}

function openEditItem(i: any) {
  editingId.value = i.id;
  Object.assign(itemForm, { name: i.name, category: i.category ?? '', unit: i.unit, reorderLevel: i.reorderLevel });
  itemDialog.value = true;
}

async function saveItem() {
  error.value = '';
  busy.value = true;
  const body = {
    name: itemForm.name.trim(),
    category: itemForm.category.trim() || undefined,
    unit: itemForm.unit.trim(),
    reorderLevel: Number(itemForm.reorderLevel) || 0,
  };
  try {
    if (editingId.value) await api(`/store/items/${editingId.value}`, { method: 'PATCH', body });
    else await api('/store/items', { method: 'POST', body });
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
  Object.assign(receiveForm, { quantity: 1, unitCost: 0, supplier: '', deliveryNote: '', receivedOn: daysFromToday(0) });
  receiveDialog.value = true;
}

async function receive() {
  error.value = '';
  busy.value = true;
  try {
    await api(`/store/items/${receiveTarget.value.id}/receive`, {
      method: 'POST',
      body: {
        quantity: Number(receiveForm.quantity),
        unitCost: Math.round(Number(receiveForm.unitCost)),
        supplier: receiveForm.supplier.trim(),
        deliveryNote: receiveForm.deliveryNote.trim() || undefined,
        receivedOn: receiveForm.receivedOn || undefined,
      },
    });
    receiveDialog.value = false;
    info.value = 'Goods received. The unit cost is now the average of the stock held.';
    await loadItems();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

function openAdjust(i: any) {
  adjustTarget.value = i;
  Object.assign(adjustForm, { newQuantity: i.quantity, reason: '' });
  adjustDialog.value = true;
}

async function adjust() {
  error.value = '';
  busy.value = true;
  try {
    await api(`/store/items/${adjustTarget.value.id}/adjust`, {
      method: 'POST',
      body: { newQuantity: Number(adjustForm.newQuantity), reason: adjustForm.reason.trim() },
    });
    adjustDialog.value = false;
    info.value = 'Stock corrected and logged.';
    await loadItems();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

function addLine() {
  reqForm.lines.push({ itemId: '', quantity: 1 });
}

function removeLine(index: number) {
  if (reqForm.lines.length > 1) reqForm.lines.splice(index, 1);
}

function openNewRequisition() {
  Object.assign(reqForm, { department: '', note: '', lines: [{ itemId: '', quantity: 1 }] });
  reqDialog.value = true;
}

async function raiseRequisition() {
  error.value = '';
  busy.value = true;
  try {
    const res = await api<any>('/store/requisitions', {
      method: 'POST',
      body: {
        department: reqForm.department.trim(),
        note: reqForm.note.trim() || undefined,
        lines: reqForm.lines.map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity) })),
      },
    });
    reqDialog.value = false;
    info.value = `Requisition ${res.requisitionNo} raised. It waits for approval.`;
    tab.value = 'requisitions';
    reqStatus.value = 'pending';
    await loadRequisitions();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function openDetail(r: any) {
  error.value = '';
  try {
    detail.value = await api(`/store/requisitions/${r.id}`);
    detailDialog.value = true;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openDecision(mode: 'approve' | 'reject') {
  decisionMode.value = mode;
  decisionNote.value = '';
  decisionDialog.value = true;
}

async function decide() {
  error.value = '';
  busy.value = true;
  const id = detail.value.id;
  try {
    if (decisionMode.value === 'approve') {
      await api(`/store/requisitions/${id}/approve`, { method: 'POST', body: { note: decisionNote.value.trim() || undefined } });
      info.value = 'Requisition approved. The goods are issued and the stock is down.';
    } else {
      await api(`/store/requisitions/${id}/reject`, { method: 'POST', body: { reason: decisionNote.value.trim() } });
      info.value = 'Requisition rejected.';
    }
    decisionDialog.value = false;
    detailDialog.value = false;
    await Promise.all([loadItems(), loadRequisitions()]);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function printSlip(r: any) {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>(`/store/requisitions/${r.id}/slip.pdf`, { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, `${r.requisitionNo.replace(/\//g, '-')}.pdf`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function printStock() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/store/stock.pdf', { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, 'store-stock.pdf');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function exportCsv() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/store/items/export.csv', { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, 'store-stock.csv');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openShare(r: any) {
  shareTarget.value = r;
  Object.assign(shareForm, { toRoles: [], title: `Requisition ${r.requisitionNo}` });
  shareDialog.value = true;
}

async function shareRequisition() {
  error.value = '';
  busy.value = true;
  try {
    await api(`/store/requisitions/${shareTarget.value.id}/share`, {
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

let searchTimer: ReturnType<typeof setTimeout> | undefined;
watch(search, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadItems, 300);
});
watch(lowOnly, loadItems);
watch(reqStatus, loadRequisitions);

onMounted(async () => {
  if (!auth.can('store.view')) return;
  await Promise.all([loadItems(), loadRequisitions()]);
});
</script>

<template>
  <Gate perm="store.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Store</h1>
      <v-btn v-if="auth.can('store.edit') && tab === 'stock'" variant="outlined" prepend-icon="mdi-plus" @click="openNewItem">Add item</v-btn>
      <v-btn v-if="auth.can('store.edit') && tab === 'requisitions'" color="primary" prepend-icon="mdi-clipboard-plus" :disabled="!items.length" @click="openNewRequisition">
        New requisition
      </v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3" closable @click:close="info = ''">{{ info }}</v-alert>
    <v-alert v-if="billing.frozen" type="info" variant="tonal" class="mb-3">
      Printing and CSV exports are paused until the school's subscription balance is cleared.
    </v-alert>

    <v-tabs v-model="tab" color="primary" class="mb-2">
      <v-tab value="stock">Stock</v-tab>
      <v-tab value="requisitions">Requisitions</v-tab>
    </v-tabs>

    <v-card v-if="tab === 'stock'">
      <v-card-text class="d-flex flex-wrap ga-3 align-center">
        <v-text-field v-model="search" label="Search items" prepend-inner-icon="mdi-magnify" hide-details clearable style="min-width: 200px" />
        <v-switch v-model="lowOnly" label="Low stock only" hide-details color="primary" />
        <v-spacer />
        <span class="text-body-2 text-medium-emphasis">Stock value {{ ugx(totalValue) }}</span>
        <v-btn v-if="auth.can('store.print')" variant="text" prepend-icon="mdi-file-pdf-box" :disabled="billing.frozen" @click="printStock">Stock sheet</v-btn>
        <v-btn v-if="auth.can('store.save')" variant="text" prepend-icon="mdi-file-delimited" :disabled="billing.frozen" @click="exportCsv">CSV</v-btn>
      </v-card-text>
      <v-table>
        <thead>
          <tr>
            <th>Item</th>
            <th class="d-none d-sm-table-cell">Category</th>
            <th>In stock</th>
            <th class="d-none d-sm-table-cell">Unit cost</th>
            <th class="d-none d-md-table-cell">Value</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="i in items" :key="i.id">
            <td>
              {{ i.name }}
              <v-chip v-if="i.low" size="x-small" color="warning" variant="tonal" class="ml-1">Re-order</v-chip>
            </td>
            <td class="d-none d-sm-table-cell">{{ i.category ?? '—' }}</td>
            <td>{{ i.quantity }} {{ i.unit }}</td>
            <td class="d-none d-sm-table-cell">{{ ugx(i.unitCost) }}</td>
            <td class="d-none d-md-table-cell">{{ ugx(i.value) }}</td>
            <td class="text-right text-no-wrap">
              <v-btn v-if="auth.can('store.edit')" variant="text" size="small" @click="openReceive(i)">Receive</v-btn>
              <v-btn v-if="auth.can('store.approve')" variant="text" size="small" @click="openAdjust(i)">Correct</v-btn>
              <v-btn v-if="auth.can('store.edit')" icon="mdi-pencil" variant="text" size="small" aria-label="Edit item" @click="openEditItem(i)" />
            </td>
          </tr>
          <tr v-if="!items.length">
            <td colspan="6" class="text-medium-emphasis">No items yet. Add the first item to the store.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-card v-else>
      <v-card-text class="d-flex flex-wrap ga-3 align-center">
        <v-select v-model="reqStatus" :items="reqStatusItems" label="Show" hide-details style="min-width: 220px" />
      </v-card-text>
      <v-table>
        <thead>
          <tr>
            <th>Requisition</th>
            <th>Department</th>
            <th class="d-none d-sm-table-cell">Raised</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in requisitions" :key="r.id">
            <td>
              {{ r.requisitionNo }}
              <div class="text-caption text-medium-emphasis">{{ r.lines.length }} item{{ r.lines.length === 1 ? '' : 's' }}</div>
            </td>
            <td>{{ r.department }}</td>
            <td class="d-none d-sm-table-cell">{{ shortDate(r.requestedOn) }} · {{ r.requestedByName }}</td>
            <td class="text-capitalize">
              <v-chip size="small" variant="tonal" :color="r.status === 'pending' ? 'warning' : r.status === 'approved' ? 'primary' : 'error'">{{ r.status }}</v-chip>
            </td>
            <td class="text-right text-no-wrap">
              <v-btn variant="text" size="small" @click="openDetail(r)">Open</v-btn>
              <v-btn v-if="auth.can('store.share')" icon="mdi-share-variant" variant="text" size="small" aria-label="Share requisition" @click="openShare(r)" />
            </td>
          </tr>
          <tr v-if="!requisitions.length">
            <td colspan="5" class="text-medium-emphasis">No requisitions for this filter.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="itemDialog" max-width="480">
      <v-card>
        <v-card-title>{{ editingId ? 'Edit item' : 'Add item' }}</v-card-title>
        <v-card-text>
          <v-text-field v-model="itemForm.name" label="Name" />
          <v-row dense>
            <v-col cols="6"><v-text-field v-model="itemForm.category" label="Category (optional)" /></v-col>
            <v-col cols="6"><v-text-field v-model="itemForm.unit" label="Unit" hint="ream, box, kg" persistent-hint /></v-col>
          </v-row>
          <v-text-field v-model.number="itemForm.reorderLevel" type="number" min="0" label="Re-order level" hint="Flagged at or below this quantity" persistent-hint />
          <p v-if="!editingId" class="text-caption text-medium-emphasis">New items start at zero. Use Receive to bring stock in.</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="itemDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="itemForm.name.trim().length < 2 || !itemForm.unit.trim()" @click="saveItem">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="receiveDialog" max-width="480">
      <v-card>
        <v-card-title>Receive {{ receiveTarget?.name }}</v-card-title>
        <v-card-text>
          <v-row dense>
            <v-col cols="6"><v-text-field v-model.number="receiveForm.quantity" type="number" min="1" :label="`Quantity (${receiveTarget?.unit ?? ''})`" /></v-col>
            <v-col cols="6"><v-text-field v-model.number="receiveForm.unitCost" type="number" min="0" label="Unit cost (UGX)" /></v-col>
          </v-row>
          <v-text-field v-model="receiveForm.supplier" label="Supplier" />
          <v-row dense>
            <v-col cols="6"><v-text-field v-model="receiveForm.deliveryNote" label="Delivery note no." /></v-col>
            <v-col cols="6"><v-text-field v-model="receiveForm.receivedOn" type="date" label="Received on" /></v-col>
          </v-row>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="receiveDialog = false">Cancel</v-btn>
          <v-btn
            color="primary"
            :loading="busy"
            :disabled="!(receiveForm.quantity >= 1) || typeof receiveForm.unitCost !== 'number' || receiveForm.unitCost < 0 || receiveForm.supplier.trim().length < 2"
            @click="receive"
          >
            Receive
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="adjustDialog" max-width="420">
      <v-card>
        <v-card-title>Correct stock: {{ adjustTarget?.name }}</v-card-title>
        <v-card-text>
          <p class="text-body-2 mb-2">The book says {{ adjustTarget?.quantity }} {{ adjustTarget?.unit }}. This needs your approval and is logged with the reason.</p>
          <v-text-field v-model.number="adjustForm.newQuantity" type="number" min="0" label="Counted quantity" />
          <v-text-field v-model="adjustForm.reason" label="Reason" hint="At least 3 characters" persistent-hint />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="adjustDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="adjustForm.reason.trim().length < 3" @click="adjust">Save correction</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="reqDialog" max-width="560">
      <v-card>
        <v-card-title>New requisition</v-card-title>
        <v-card-text>
          <v-text-field v-model="reqForm.department" label="Department" />
          <div v-for="(line, idx) in reqForm.lines" :key="idx" class="d-flex flex-wrap ga-2 align-center">
            <v-select v-model="line.itemId" :items="itemOptions" label="Item" style="min-width: 220px; flex: 1 1 220px" />
            <v-text-field v-model.number="line.quantity" type="number" min="1" label="Qty" style="max-width: 110px" />
            <v-btn icon="mdi-close" variant="text" size="small" aria-label="Remove line" :disabled="reqForm.lines.length === 1" @click="removeLine(idx)" />
          </div>
          <v-btn variant="text" prepend-icon="mdi-plus" class="mt-2" @click="addLine">Add item</v-btn>
          <v-text-field v-model="reqForm.note" label="Note (optional)" class="mt-2" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="reqDialog = false">Cancel</v-btn>
          <v-btn
            color="primary"
            :loading="busy"
            :disabled="reqForm.department.trim().length < 2 || reqForm.lines.some((l) => !l.itemId || !(l.quantity >= 1))"
            @click="raiseRequisition"
          >
            Raise requisition
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="detailDialog" max-width="560">
      <v-card v-if="detail">
        <v-card-title>{{ detail.requisitionNo }}</v-card-title>
        <v-card-subtitle>
          {{ detail.department }} · raised by {{ detail.requestedByName }} on {{ shortDate(detail.requestedOn) }} · <span class="text-capitalize">{{ detail.status }}</span>
        </v-card-subtitle>
        <v-card-text>
          <v-table density="compact">
            <thead>
              <tr>
                <th>Item</th>
                <th>Quantity</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in detail.lines" :key="l.itemId">
                <td>{{ l.name }}</td>
                <td>{{ l.quantity }} {{ l.unit }}</td>
              </tr>
            </tbody>
          </v-table>
          <p v-if="detail.note" class="text-body-2 mt-3">{{ detail.note }}</p>
          <p v-if="detail.decidedByName" class="text-body-2 mt-3">
            {{ detail.status === 'approved' ? 'Approved' : 'Decided' }} by {{ detail.decidedByName }} on {{ shortDate(detail.decidedOn) }}
            <span v-if="detail.decisionNote"> · {{ detail.decisionNote }}</span>
          </p>
        </v-card-text>
        <v-card-actions class="flex-wrap">
          <v-btn v-if="auth.can('store.print')" variant="text" prepend-icon="mdi-file-pdf-box" :disabled="billing.frozen" @click="printSlip(detail)">Slip</v-btn>
          <v-spacer />
          <template v-if="auth.can('store.approve') && detail.status === 'pending'">
            <v-btn variant="text" color="error" @click="openDecision('reject')">Reject</v-btn>
            <v-btn color="primary" @click="openDecision('approve')">Approve and issue</v-btn>
          </template>
          <v-btn variant="text" @click="detailDialog = false">Close</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="decisionDialog" max-width="420">
      <v-card>
        <v-card-title>{{ decisionMode === 'approve' ? 'Approve and issue' : 'Reject requisition' }}</v-card-title>
        <v-card-text>
          <p v-if="decisionMode === 'approve'" class="text-body-2 mb-2">Approving takes the goods from the stock now. It cannot be undone from this page.</p>
          <v-text-field
            v-model="decisionNote"
            :label="decisionMode === 'approve' ? 'Note (optional)' : 'Reason'"
            :hint="decisionMode === 'reject' ? 'At least 3 characters' : ''"
            persistent-hint
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="decisionDialog = false">Cancel</v-btn>
          <v-btn
            :color="decisionMode === 'approve' ? 'primary' : 'error'"
            :loading="busy"
            :disabled="decisionMode === 'reject' && decisionNote.trim().length < 3"
            @click="decide"
          >
            {{ decisionMode === 'approve' ? 'Approve' : 'Reject' }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="shareDialog" max-width="520">
      <v-card>
        <v-card-title>Share requisition</v-card-title>
        <v-card-text>
          <v-select v-model="shareForm.toRoles" :items="roleItems" label="Share with" multiple chips closable-chips />
          <v-text-field v-model="shareForm.title" label="Title" />
          <p class="text-caption text-medium-emphasis">The requisition, its items and its decision go to the chosen roles' inbox.</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!shareForm.toRoles.length || shareForm.title.trim().length < 3" @click="shareRequisition">Share</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </Gate>
</template>
