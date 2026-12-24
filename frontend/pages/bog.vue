<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();
const terms = ref<any[]>([]);
const termId = ref<string | null>(null);
const pack = ref<any | null>(null);
const error = ref('');
const info = ref('');
const busy = ref(false);
const shareDialog = ref(false);
const shareForm = reactive({ toRoles: [] as string[], title: '' });
const shareValid = computed(() => shareForm.toRoles.length > 0 && shareForm.title.trim().length >= 3);
const shareRoleItems = computed(() => ROLE_ITEMS.filter((r) => r.value !== 'parent'));

const termItems = computed(() => terms.value.map((t) => ({ title: `${t.name}${t.isCurrent ? ' (current)' : ''}`, value: t.id })));

function pct(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : `${v}%`;
}

async function load() {
  error.value = '';
  info.value = '';
  try {
    pack.value = await api('/bog/pack', { query: { termId: termId.value ?? undefined } });
  } catch (e) {
    pack.value = null;
    error.value = errorMessage(e);
  }
}

async function download(kind: 'pdf' | 'csv') {
  error.value = '';
  try {
    const path = kind === 'pdf' ? '/bog/pack.pdf' : '/bog/pack.csv';
    const blob = await apiRequest<Blob>(path, { token: auth.token, query: { termId: termId.value ?? undefined }, responseType: 'blob' });
    downloadBlob(blob, kind === 'pdf' ? 'bog-pack.pdf' : 'bog-pack.csv');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openShare() {
  Object.assign(shareForm, { toRoles: [], title: '' });
  shareDialog.value = true;
}

async function shareSummary() {
  error.value = '';
  busy.value = true;
  try {
    await api('/bog/shares', {
      method: 'POST',
      body: { termId: termId.value ?? undefined, toRoles: shareForm.toRoles, title: shareForm.title.trim() },
    });
    shareDialog.value = false;
    info.value = 'The pack summary was shared to the inbox of the chosen roles. No text or email was sent.';
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

watch(termId, load);

onMounted(async () => {
  if (!auth.can('bog.view')) return;
  try {
    terms.value = await api('/school/terms');
    termId.value = terms.value.find((t: any) => t.isCurrent)?.id ?? null;
    if (!termId.value) await load();
  } catch (e) {
    error.value = errorMessage(e);
  }
});
</script>

<template>
  <Gate perm="bog.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Board of Governors pack</h1>
      <v-btn v-if="auth.can('bog.print')" variant="tonal" prepend-icon="mdi-file-pdf-box" :disabled="billing.frozen || !pack" @click="download('pdf')">
        PDF
      </v-btn>
      <v-btn v-if="auth.can('bog.save')" variant="tonal" prepend-icon="mdi-file-delimited" :disabled="billing.frozen || !pack" @click="download('csv')">
        CSV
      </v-btn>
      <v-btn v-if="auth.can('bog.share')" color="primary" prepend-icon="mdi-share-variant" :disabled="!pack" @click="openShare">Share</v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>
    <v-alert v-if="billing.frozen || pack?.frozen" type="info" variant="tonal" class="mb-3">
      Results and fee figures are held back while printing is paused. They return once the subscription is cleared.
    </v-alert>

    <v-card class="mb-3">
      <v-card-text>
        <v-select v-model="termId" :items="termItems" label="Term" hide-details />
      </v-card-text>
    </v-card>

    <template v-if="pack">
      <v-card class="mb-3">
        <v-card-title class="text-subtitle-1">Key figures</v-card-title>
        <v-list density="compact" class="py-0">
          <v-list-item v-for="(line, i) in pack.headlines" :key="i" class="text-body-2 text-wrap">
            <template #prepend>
              <v-icon size="small" class="mr-2">mdi-circle-small</v-icon>
            </template>
            {{ line }}
          </v-list-item>
        </v-list>
      </v-card>

      <v-card v-if="pack.enrolment" class="mb-3">
        <v-card-title class="text-subtitle-1">Enrolment</v-card-title>
        <v-table density="compact" class="text-body-2">
          <thead>
            <tr>
              <th>Class</th>
              <th class="text-right">Active</th>
              <th class="text-right">Female</th>
              <th class="text-right">Male</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in pack.enrolment.byClass" :key="c.classId">
              <td>{{ c.className }}</td>
              <td class="text-right">{{ c.active }}</td>
              <td class="text-right">{{ c.female }}</td>
              <td class="text-right">{{ c.male }}</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>

      <v-card v-if="pack.attendance" class="mb-3">
        <v-card-title class="text-subtitle-1">Attendance</v-card-title>
        <v-card-subtitle>School rate {{ pct(pack.attendance.rate) }} over {{ pack.attendance.daysRecorded }} recorded days</v-card-subtitle>
        <v-table density="compact" class="text-body-2">
          <thead>
            <tr>
              <th>Class</th>
              <th class="text-right">Rate</th>
              <th class="text-right">Absent</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in pack.attendance.byClass" :key="c.classId">
              <td>{{ c.className }}</td>
              <td class="text-right">{{ pct(c.rate) }}</td>
              <td class="text-right">{{ c.absent }}</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>

      <v-card v-if="pack.academics" class="mb-3">
        <v-card-title class="text-subtitle-1">Academic performance</v-card-title>
        <v-card-subtitle v-if="pack.academics.held">Held while the subscription is frozen.</v-card-subtitle>
        <template v-else>
          <v-card-subtitle>
            Pass rate {{ pct(pack.academics.passRate) }} at {{ pack.academics.passMark }}%. {{ pack.academics.draftCards }} report cards still in draft.
          </v-card-subtitle>
          <v-table density="compact" class="text-body-2">
            <thead>
              <tr>
                <th>Class</th>
                <th class="text-right">Average</th>
                <th class="text-right">Pass</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in pack.academics.byClass" :key="c.classId">
                <td>{{ c.className }}</td>
                <td class="text-right">{{ pct(c.averagePercent) }}</td>
                <td class="text-right">{{ pct(c.passRate) }}</td>
              </tr>
            </tbody>
          </v-table>
        </template>
      </v-card>

      <v-card v-if="pack.fees" class="mb-3">
        <v-card-title class="text-subtitle-1">Fees</v-card-title>
        <v-card-subtitle v-if="pack.fees.held">Held while the subscription is frozen.</v-card-subtitle>
        <template v-else>
          <v-card-subtitle>
            {{ ugx(pack.fees.amountPaid) }} collected of {{ ugx(pack.fees.amountDue) }} invoiced ({{ pct(pack.fees.collectionRate) }}).
          </v-card-subtitle>
          <v-table density="compact" class="text-body-2">
            <thead>
              <tr>
                <th>Class</th>
                <th class="text-right">Balance</th>
                <th class="text-right">Collected</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in pack.fees.byClass" :key="c.classId">
                <td>{{ c.className }}</td>
                <td class="text-right">{{ ugx(c.balance) }}</td>
                <td class="text-right">{{ pct(c.collectionRate) }}</td>
              </tr>
            </tbody>
          </v-table>
        </template>
      </v-card>

      <v-card class="mb-3">
        <v-card-title class="text-subtitle-1">Basis of the figures</v-card-title>
        <v-list density="compact" class="py-0">
          <v-list-item v-for="(line, i) in pack.basis" :key="i" class="text-body-2 text-wrap">{{ line }}</v-list-item>
        </v-list>
      </v-card>

      <p class="text-caption text-medium-emphasis">Figures as at {{ shortDate(pack.asOf) }} for {{ pack.term.name }}.</p>
    </template>

    <v-dialog v-model="shareDialog" max-width="520" :fullscreen="$vuetify.display.xs">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">Share the pack summary</div>
        <p class="text-body-2 text-medium-emphasis mb-3">The inbox of each chosen role gets the key figures you can see. The full pack is not attached.</p>
        <v-select v-model="shareForm.toRoles" :items="shareRoleItems" label="Send to roles" multiple chips closable-chips />
        <v-text-field v-model="shareForm.title" label="Title" counter="120" />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!shareValid" @click="shareSummary">Share</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
