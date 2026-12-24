<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();

const tab = ref<'routes' | 'riders'>('routes');
const error = ref('');
const info = ref('');
const saving = ref(false);
const dialogError = ref('');
const SHARE_ROLES = ROLE_ITEMS;

const routes = ref<any[]>([]);
const riders = ref<any[]>([]);
const riderRouteFilter = ref<string>('');

async function loadRoutes() {
  error.value = '';
  try {
    routes.value = await api<any[]>('/transport/routes');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadRiders() {
  error.value = '';
  try {
    riders.value = await api<any[]>('/transport/riders', { query: { routeId: riderRouteFilter.value || undefined } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

watch(riderRouteFilter, loadRiders);
watch(tab, (t) => {
  info.value = '';
  if (t === 'routes') loadRoutes();
  else {
    loadRoutes();
    loadRiders();
  }
});
onMounted(loadRoutes);

// ---- route ----
const routeDialog = ref(false);
const routeForm = reactive({ id: '', name: '', vehicleReg: '', driverName: '', driverPhone: '', capacity: 30, active: true });

function openRoute(r?: any) {
  Object.assign(
    routeForm,
    r
      ? { id: r.id, name: r.name, vehicleReg: r.vehicleReg, driverName: r.driverName, driverPhone: r.driverPhone ?? '', capacity: r.capacity, active: r.active }
      : { id: '', name: '', vehicleReg: '', driverName: '', driverPhone: '', capacity: 30, active: true },
  );
  dialogError.value = '';
  routeDialog.value = true;
}

async function saveRoute() {
  saving.value = true;
  dialogError.value = '';
  const body: Record<string, unknown> = {
    name: routeForm.name.trim(),
    vehicleReg: routeForm.vehicleReg.trim(),
    driverName: routeForm.driverName.trim(),
    capacity: Number(routeForm.capacity),
  };
  if (routeForm.driverPhone.trim()) body.driverPhone = routeForm.driverPhone.trim();
  try {
    if (routeForm.id) {
      await api(`/transport/routes/${routeForm.id}`, { method: 'PATCH', body: { ...body, active: routeForm.active } });
    } else {
      await api('/transport/routes', { method: 'POST', body });
    }
    routeDialog.value = false;
    info.value = 'Route saved.';
    await loadRoutes();
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

// ---- stops ----
const stopDialog = ref(false);
const stopForm = reactive({ routeId: '', name: '', sortOrder: 1, pickupTime: '' });

function openStop(r: any) {
  Object.assign(stopForm, { routeId: r.id, name: '', sortOrder: (r.stops?.length ?? 0) + 1, pickupTime: '' });
  dialogError.value = '';
  stopDialog.value = true;
}

async function saveStop() {
  saving.value = true;
  dialogError.value = '';
  const body: Record<string, unknown> = { name: stopForm.name.trim(), sortOrder: Number(stopForm.sortOrder) };
  if (stopForm.pickupTime) body.pickupTime = stopForm.pickupTime;
  try {
    await api(`/transport/routes/${stopForm.routeId}/stops`, { method: 'POST', body });
    stopDialog.value = false;
    info.value = 'Stop added.';
    await loadRoutes();
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

// ---- messages and shares ----
const messageDialog = ref(false);
const message = reactive({ routeId: '', routeName: '', body: '' });

function openMessage(r: any) {
  Object.assign(message, { routeId: r.id, routeName: r.name, body: '' });
  dialogError.value = '';
  messageDialog.value = true;
}

async function sendMessage() {
  saving.value = true;
  dialogError.value = '';
  try {
    const res = await api<any>(`/transport/routes/${message.routeId}/notify`, { method: 'POST', body: { body: message.body.trim() } });
    messageDialog.value = false;
    info.value = `Text queued for ${res.recipients} parent phone(s).`;
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

const shareDialog = ref(false);
const share = reactive({ routeId: '', toRoles: ['head_teacher'] as string[], title: '' });

function openShare(r: any) {
  Object.assign(share, { routeId: r.id, toRoles: ['head_teacher'], title: `${r.name} manifest` });
  dialogError.value = '';
  shareDialog.value = true;
}

async function sendShare() {
  saving.value = true;
  dialogError.value = '';
  try {
    await api(`/transport/routes/${share.routeId}/share`, { method: 'POST', body: { toRoles: share.toRoles, title: share.title } });
    shareDialog.value = false;
    info.value = 'Shared with the chosen roles.';
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

async function printManifest(r: any) {
  try {
    const blob = await api<Blob>(`/transport/routes/${r.id}/manifest`, { responseType: 'blob' });
    downloadBlob(blob, `manifest-${r.name}.pdf`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function exportRiders() {
  try {
    const blob = await api<Blob>('/transport/riders/export.csv', { responseType: 'blob' });
    downloadBlob(blob, 'transport-riders.csv');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

// ---- riders ----
const riderDialog = ref(false);
const learnerOptions = ref<{ title: string; value: string }[]>([]);
const rider = reactive({ learnerId: '', routeId: '', stopId: '', fromOn: todayIso() });
const stopOptions = computed(() => {
  const r = routes.value.find((x) => x.id === rider.routeId);
  return (r?.stops ?? []).map((s: any) => ({ title: s.name, value: s.id }));
});
const routeOptions = computed(() => routes.value.filter((r) => r.active).map((r) => ({ title: `${r.name} (${r.riders}/${r.capacity})`, value: r.id })));

async function openRider() {
  Object.assign(rider, { learnerId: '', routeId: '', stopId: '', fromOn: todayIso() });
  dialogError.value = '';
  riderDialog.value = true;
  try {
    const res = await api<any>('/learners', { query: { status: 'active', pageSize: 200 } });
    learnerOptions.value = res.items.map((l: any) => ({ title: `${l.firstName} ${l.lastName} (${l.admissionNo})`, value: l.id }));
  } catch (e) {
    dialogError.value = errorMessage(e);
  }
}

async function assignRider() {
  saving.value = true;
  dialogError.value = '';
  try {
    await api('/transport/riders', { method: 'POST', body: { learnerId: rider.learnerId, routeId: rider.routeId, stopId: rider.stopId, fromOn: rider.fromOn } });
    riderDialog.value = false;
    info.value = 'Rider added.';
    await Promise.all([loadRiders(), loadRoutes()]);
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}

const releaseDialog = ref(false);
const releasing = reactive({ id: '', learnerName: '', fromOn: '', releasedOn: todayIso() });

function openRelease(r: any) {
  Object.assign(releasing, { id: r.id, learnerName: r.learnerName ?? '', fromOn: r.fromOn, releasedOn: todayIso() });
  dialogError.value = '';
  releaseDialog.value = true;
}

async function releaseRider() {
  saving.value = true;
  dialogError.value = '';
  try {
    await api(`/transport/riders/${releasing.id}/release`, { method: 'POST', body: { releasedOn: releasing.releasedOn } });
    releaseDialog.value = false;
    info.value = 'Rider released.';
    await Promise.all([loadRiders(), loadRoutes()]);
  } catch (e) {
    dialogError.value = errorMessage(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Gate perm="transport.view">
    <h1 class="text-h5 mb-3">Transport</h1>

    <v-tabs v-model="tab" density="comfortable" class="mb-3">
      <v-tab value="routes">Routes and stops</v-tab>
      <v-tab value="riders">Riders</v-tab>
    </v-tabs>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <v-window v-model="tab">
      <!-- Routes -->
      <v-window-item value="routes">
        <div class="mb-3">
          <v-btn color="primary" :disabled="!auth.can('transport.edit')" @click="openRoute()">New route</v-btn>
        </div>
        <p v-if="!routes.length" class="text-medium-emphasis">No routes yet.</p>
        <v-card v-for="r in routes" :key="r.id" class="pa-3 mb-3" variant="outlined">
          <div class="d-flex flex-wrap align-center ga-2">
            <div class="flex-grow-1" style="min-width: 0">
              <div class="font-weight-medium">{{ r.name }}</div>
              <div class="text-body-2 text-medium-emphasis">{{ r.vehicleReg }} · {{ r.driverName }}<span v-if="r.driverPhone"> · {{ r.driverPhone }}</span></div>
              <div class="text-body-2">{{ r.riders }} of {{ r.capacity }} seats used</div>
            </div>
            <v-chip size="small" :color="r.active ? 'success' : 'default'" variant="tonal">{{ r.active ? 'Running' : 'Not running' }}</v-chip>
          </div>

          <div v-if="r.stops?.length" class="mt-2">
            <div v-for="s in r.stops" :key="s.id" class="text-body-2">
              {{ s.sortOrder }}. {{ s.name }}<span v-if="s.pickupTime" class="text-medium-emphasis"> · {{ s.pickupTime }}</span>
            </div>
          </div>
          <div v-else class="text-body-2 text-medium-emphasis mt-2">No stops yet.</div>

          <div class="d-flex flex-wrap ga-2 mt-2">
            <v-btn size="small" variant="text" :disabled="!auth.can('transport.edit')" @click="openRoute(r)">Edit</v-btn>
            <v-btn size="small" variant="text" :disabled="!auth.can('transport.edit')" @click="openStop(r)">Add stop</v-btn>
            <v-btn size="small" variant="tonal" :disabled="!auth.can('transport.print')" @click="printManifest(r)">Manifest</v-btn>
            <v-btn size="small" variant="text" :disabled="!auth.can('transport.message')" @click="openMessage(r)">Text parents</v-btn>
            <v-btn size="small" variant="text" :disabled="!auth.can('transport.share')" @click="openShare(r)">Share</v-btn>
          </div>
        </v-card>
      </v-window-item>

      <!-- Riders -->
      <v-window-item value="riders">
        <div class="d-flex flex-wrap ga-2 align-center mb-3">
          <v-select v-model="riderRouteFilter" :items="[{ title: 'All routes', value: '' }, ...routes.map((r) => ({ title: r.name, value: r.id }))]" label="Route" hide-details style="min-width: 220px" />
          <v-spacer />
          <v-btn variant="tonal" :disabled="!auth.can('transport.save')" @click="exportRiders">Export CSV</v-btn>
          <v-btn color="primary" :disabled="!auth.can('transport.edit') || !routes.length" @click="openRider">Add rider</v-btn>
        </div>
        <p v-if="!riders.length" class="text-medium-emphasis">No riders on this route.</p>
        <v-card v-for="p in riders" :key="p.id" class="pa-3 mb-2" variant="outlined">
          <div class="d-flex align-center ga-2">
            <div class="flex-grow-1" style="min-width: 0">
              <div class="font-weight-medium">{{ p.learnerName ?? '—' }}</div>
              <div class="text-body-2 text-medium-emphasis">{{ p.admissionNo }} · {{ p.className ?? '—' }}</div>
              <div class="text-body-2">{{ p.routeName }} · {{ p.stopName }} · from {{ shortDate(p.fromOn) }}</div>
            </div>
            <v-btn size="small" variant="text" :disabled="!auth.can('transport.edit')" @click="openRelease(p)">Release</v-btn>
          </div>
        </v-card>
      </v-window-item>
    </v-window>

    <!-- Route -->
    <v-dialog v-model="routeDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">{{ routeForm.id ? 'Edit route' : 'New route' }}</div>
        <v-text-field v-model="routeForm.name" label="Route name" />
        <v-row>
          <v-col cols="12" sm="6"><v-text-field v-model="routeForm.vehicleReg" label="Vehicle registration" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model.number="routeForm.capacity" type="number" min="1" label="Seats" /></v-col>
        </v-row>
        <v-text-field v-model="routeForm.driverName" label="Driver name" />
        <v-text-field v-model="routeForm.driverPhone" label="Driver phone (optional)" hint="07xx xxx xxx or +256" persistent-hint />
        <v-switch v-if="routeForm.id" v-model="routeForm.active" label="Running" color="primary" hide-details />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2 mt-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="routeDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" @click="saveRoute">Save</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Stop -->
    <v-dialog v-model="stopDialog" max-width="460">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Add a stop</div>
        <v-text-field v-model="stopForm.name" label="Stop name" />
        <v-row>
          <v-col cols="12" sm="6"><v-text-field v-model.number="stopForm.sortOrder" type="number" min="0" label="Order on the route" /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="stopForm.pickupTime" type="time" label="Pick-up time (optional)" /></v-col>
        </v-row>
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="stopDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="stopForm.name.trim().length < 2" @click="saveStop">Add stop</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Text parents -->
    <v-dialog v-model="messageDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">Text parents on {{ message.routeName }}</div>
        <p class="text-body-2 text-medium-emphasis mb-3">Each parent with SMS consent on a rider's place gets this text once.</p>
        <v-textarea v-model="message.body" label="Message" rows="3" auto-grow counter="400" maxlength="400" />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="messageDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="message.body.trim().length < 5" @click="sendMessage">Send</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Share -->
    <v-dialog v-model="shareDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Share the route</div>
        <v-select v-model="share.toRoles" :items="SHARE_ROLES" label="Share with" multiple chips closable-chips />
        <v-text-field v-model="share.title" label="Title" />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="!share.toRoles.length || share.title.trim().length < 3" @click="sendShare">Share</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Add rider -->
    <v-dialog v-model="riderDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Add a rider</div>
        <v-select v-model="rider.learnerId" :items="learnerOptions" label="Learner" />
        <v-select v-model="rider.routeId" :items="routeOptions" label="Route" @update:model-value="rider.stopId = ''" />
        <v-select v-model="rider.stopId" :items="stopOptions" label="Stop" :disabled="!rider.routeId" />
        <v-text-field v-model="rider.fromOn" type="date" label="From" />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="riderDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" :disabled="!rider.learnerId || !rider.routeId || !rider.stopId" @click="assignRider">Add rider</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Release rider -->
    <v-dialog v-model="releaseDialog" max-width="460">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">Release {{ releasing.learnerName }}</div>
        <v-text-field v-model="releasing.releasedOn" type="date" label="Last day on the bus" :min="releasing.fromOn" />
        <v-alert v-if="dialogError" type="error" variant="tonal" class="mb-2">{{ dialogError }}</v-alert>
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="releaseDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="saving" @click="releaseRider">Release</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
