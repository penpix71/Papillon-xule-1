<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();
const terms = ref<any[]>([]);
const termId = ref<string | null>(null);
const ov = ref<any | null>(null);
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
    ov.value = await api('/analytics/overview', { query: { termId: termId.value ?? undefined } });
  } catch (e) {
    ov.value = null;
    error.value = errorMessage(e);
  }
}

async function download(kind: 'pdf' | 'csv') {
  error.value = '';
  try {
    const path = kind === 'pdf' ? '/analytics/overview.pdf' : '/analytics/export.csv';
    const blob = await apiRequest<Blob>(path, { token: auth.token, query: { termId: termId.value ?? undefined }, responseType: 'blob' });
    downloadBlob(blob, kind === 'pdf' ? 'analytics.pdf' : 'analytics.csv');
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
    await api('/analytics/shares', {
      method: 'POST',
      body: { termId: termId.value ?? undefined, toRoles: shareForm.toRoles, title: shareForm.title.trim() },
    });
    shareDialog.value = false;
    info.value = 'Summary shared to the inbox of the chosen roles. No text or email was sent.';
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

watch(termId, load);

onMounted(async () => {
  if (!auth.can('analytics.view')) return;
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
  <Gate perm="analytics.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Analytics</h1>
      <v-btn v-if="auth.can('analytics.print')" variant="tonal" prepend-icon="mdi-file-pdf-box" :disabled="billing.frozen || !ov" @click="download('pdf')">
        PDF
      </v-btn>
      <v-btn v-if="auth.can('analytics.save')" variant="tonal" prepend-icon="mdi-file-delimited" :disabled="billing.frozen || !ov" @click="download('csv')">
        CSV
      </v-btn>
      <v-btn v-if="auth.can('analytics.share')" color="primary" prepend-icon="mdi-share-variant" :disabled="!ov" @click="openShare">Share</v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>
    <v-alert v-if="billing.frozen || ov?.frozen" type="info" variant="tonal" class="mb-3">
      Results and fee figures are held back while printing is paused. Enrolment and attendance still show. They return once the subscription is cleared.
    </v-alert>

    <v-card class="mb-3">
      <v-card-text>
        <v-select v-model="termId" :items="termItems" label="Term" hide-details />
      </v-card-text>
    </v-card>

    <template v-if="ov">
      <v-row dense class="mb-2">
        <v-col v-if="ov.enrolment" cols="6" md="3">
          <v-card variant="tonal" class="pa-3 h-100">
            <div class="text-caption text-medium-emphasis">Active learners</div>
            <div class="text-h6">{{ ov.enrolment.activeLearners }}</div>
          </v-card>
        </v-col>
        <v-col v-if="ov.attendance" cols="6" md="3">
          <v-card variant="tonal" class="pa-3 h-100">
            <div class="text-caption text-medium-emphasis">Attendance rate</div>
            <div class="text-h6">{{ pct(ov.attendance.rate) }}</div>
          </v-card>
        </v-col>
        <v-col v-if="ov.academics" cols="6" md="3">
          <v-card variant="tonal" class="pa-3 h-100">
            <div class="text-caption text-medium-emphasis">Pass rate</div>
            <div class="text-h6">{{ ov.academics.held ? 'Held' : pct(ov.academics.passRate) }}</div>
          </v-card>
        </v-col>
        <v-col v-if="ov.fees" cols="6" md="3">
          <v-card variant="tonal" class="pa-3 h-100">
            <div class="text-caption text-medium-emphasis">Fees collected</div>
            <div class="text-h6">{{ ov.fees.held ? 'Held' : pct(ov.fees.collectionRate) }}</div>
          </v-card>
        </v-col>
      </v-row>

      <v-card v-if="ov.enrolment" class="mb-3">
        <v-card-title class="text-subtitle-1">Enrolment by class</v-card-title>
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
            <tr v-for="c in ov.enrolment.byClass" :key="c.classId">
              <td>{{ c.className }}</td>
              <td class="text-right">{{ c.active }}</td>
              <td class="text-right">{{ c.female }}</td>
              <td class="text-right">{{ c.male }}</td>
            </tr>
            <tr class="font-weight-bold">
              <td>School</td>
              <td class="text-right">{{ ov.enrolment.activeLearners }}</td>
              <td class="text-right">{{ ov.enrolment.female }}</td>
              <td class="text-right">{{ ov.enrolment.male }}</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>

      <v-card v-if="ov.attendance" class="mb-3">
        <v-card-title class="text-subtitle-1">Attendance by class</v-card-title>
        <v-card-subtitle>{{ ov.attendance.daysRecorded }} recorded school days</v-card-subtitle>
        <v-table density="compact" class="text-body-2">
          <thead>
            <tr>
              <th>Class</th>
              <th class="text-right">Rate</th>
              <th class="text-right">Present</th>
              <th class="text-right">Absent</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in ov.attendance.byClass" :key="c.classId">
              <td>{{ c.className }}</td>
              <td class="text-right">{{ pct(c.rate) }}</td>
              <td class="text-right">{{ c.present }}</td>
              <td class="text-right">{{ c.absent }}</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>

      <v-card v-if="ov.academics" class="mb-3">
        <v-card-title class="text-subtitle-1">Academic performance</v-card-title>
        <v-card-subtitle v-if="ov.academics.held">Held while the subscription is frozen.</v-card-subtitle>
        <template v-else>
          <v-card-subtitle>
            {{ ov.academics.approvedCards }} approved, {{ ov.academics.draftCards }} in draft. Pass mark {{ ov.academics.passMark }}%.
          </v-card-subtitle>
          <v-table density="compact" class="text-body-2">
            <thead>
              <tr>
                <th>Class</th>
                <th class="text-right">Cards</th>
                <th class="text-right">Average</th>
                <th class="text-right">Pass</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in ov.academics.byClass" :key="c.classId">
                <td>{{ c.className }}</td>
                <td class="text-right">{{ c.approved }}</td>
                <td class="text-right">{{ pct(c.averagePercent) }}</td>
                <td class="text-right">{{ pct(c.passRate) }}</td>
              </tr>
            </tbody>
          </v-table>
          <v-card-title v-if="ov.academics.byArea.length" class="text-subtitle-2 pt-4">By learning area</v-card-title>
          <v-table v-if="ov.academics.byArea.length" density="compact" class="text-body-2">
            <thead>
              <tr>
                <th>Learning area</th>
                <th class="text-right">Average</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in ov.academics.byArea" :key="a.code">
                <td class="text-truncate" style="max-width: 200px">{{ a.name }} ({{ a.code }})</td>
                <td class="text-right">{{ pct(a.averagePercent) }}</td>
              </tr>
            </tbody>
          </v-table>
        </template>
      </v-card>

      <v-card v-if="ov.fees" class="mb-3">
        <v-card-title class="text-subtitle-1">Fees for the term</v-card-title>
        <v-card-subtitle v-if="ov.fees.held">Held while the subscription is frozen.</v-card-subtitle>
        <template v-else>
          <v-card-subtitle>
            {{ ugx(ov.fees.amountPaid) }} collected of {{ ugx(ov.fees.amountDue) }} invoiced. {{ ov.fees.unpaid }} unpaid, {{ ov.fees.partPaid }} part paid.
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
              <tr v-for="c in ov.fees.byClass" :key="c.classId">
                <td>{{ c.className }}</td>
                <td class="text-right">{{ ugx(c.balance) }}</td>
                <td class="text-right">{{ pct(c.collectionRate) }}</td>
              </tr>
            </tbody>
          </v-table>
        </template>
      </v-card>

      <p class="text-caption text-medium-emphasis">Figures as at {{ shortDate(ov.asOf) }}. Excused days and draft report cards are not counted.</p>
    </template>

    <v-dialog v-model="shareDialog" max-width="520" :fullscreen="$vuetify.display.xs">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">Share the summary</div>
        <p class="text-body-2 text-medium-emphasis mb-3">The inbox of each chosen role gets the headline figures you can see. Nothing is sent by SMS or email.</p>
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
