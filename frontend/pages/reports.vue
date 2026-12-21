<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();
const classes = ref<any[]>([]);
const terms = ref<any[]>([]);
const learners = ref<Record<string, { name: string; admissionNo: string }>>({});
const classId = ref<string | null>(null);
const termId = ref<string | null>(null);
const cards = ref<any[]>([]);
const error = ref('');
const info = ref('');
const remarkDialog = ref(false);
const remarkCard = ref<any>(null);
const remarkText = ref('');

const classItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));
const termItems = computed(() => terms.value.map((t) => ({ title: `${t.name}${t.isCurrent ? ' (current)' : ''}`, value: t.id })));

function who(learnerId: string) {
  return learners.value[learnerId]?.name ?? 'Learner';
}

async function load() {
  error.value = '';
  if (!classId.value || !termId.value) return;
  try {
    const [list, pupils] = await Promise.all([
      api<any[]>('/results/cards', { query: { classId: classId.value, termId: termId.value } }),
      api<any>('/learners', { query: { classId: classId.value, pageSize: 200 } }),
    ]);
    cards.value = [...list].sort((x, y) => (x.position ?? 0) - (y.position ?? 0));
    learners.value = Object.fromEntries(
      pupils.items.map((p: any) => [p.id, { name: `${p.lastName} ${p.firstName}`, admissionNo: p.admissionNo }]),
    );
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function generate() {
  error.value = '';
  info.value = '';
  try {
    await api('/results/generate', { method: 'POST', body: { classId: classId.value, termId: termId.value } });
    info.value = 'Report cards generated. Approved cards were left as they were.';
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function approve(card: any) {
  error.value = '';
  try {
    await api(`/results/cards/${card.id}/approve`, { method: 'POST', body: {} });
    info.value = `Approved the report card for ${who(card.learnerId)}.`;
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function download(card: any) {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>(`/results/cards/${card.id}/pdf`, { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, `report-${who(card.learnerId).replace(/\s+/g, '-').toLowerCase()}.pdf`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openRemark(card: any) {
  remarkCard.value = card;
  remarkText.value = card.classTeacherRemark ?? '';
  remarkDialog.value = true;
}

async function saveRemark() {
  error.value = '';
  try {
    await api(`/results/cards/${remarkCard.value.id}/remarks`, {
      method: 'PATCH',
      body: { classTeacherRemark: remarkText.value.trim() || undefined },
    });
    remarkDialog.value = false;
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

watch([classId, termId], load);

onMounted(async () => {
  if (!auth.can('reports.view')) return;
  try {
    [classes.value, terms.value] = await Promise.all([api('/school/classes'), api('/school/terms')]);
    termId.value = terms.value.find((t: any) => t.isCurrent)?.id ?? null;
  } catch (e) {
    error.value = errorMessage(e);
  }
});
</script>

<template>
  <Gate perm="reports.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Report cards</h1>
      <v-btn v-if="auth.can('reports.generate')" color="primary" prepend-icon="mdi-file-plus" :disabled="!classId || !termId" @click="generate">
        Generate for class
      </v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>
    <v-alert v-if="billing.frozen" type="info" variant="tonal" class="mb-3">
      Marks, positions and grades are held back while printing is paused. Remarks can still be written. They return once the subscription is cleared.
    </v-alert>
    <v-card>
      <v-card-text class="d-flex flex-wrap ga-3">
        <v-select v-model="classId" :items="classItems" label="Class" hide-details style="min-width: 200px" />
        <v-select v-model="termId" :items="termItems" label="Term" hide-details style="min-width: 220px" />
      </v-card-text>
      <v-table>
        <thead>
          <tr>
            <th>Position</th>
            <th>Learner</th>
            <th>Overall</th>
            <th>Grade</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in cards" :key="c.id">
            <td>{{ c.resultsHeld ? 'Held' : `${c.position} of ${c.outOf}` }}</td>
            <td>{{ who(c.learnerId) }}</td>
            <td>{{ c.resultsHeld ? '—' : `${Number(c.overallPercent).toFixed(1)}%` }}</td>
            <td>{{ c.resultsHeld ? '—' : c.overallGrade }}</td>
            <td>
              <v-chip size="small" :color="c.status === 'approved' ? 'success' : 'warning'" variant="tonal" class="text-capitalize">
                {{ c.status }}
              </v-chip>
            </td>
            <td class="text-right">
              <v-btn v-if="c.status === 'draft' && auth.can('reports.edit')" variant="text" size="small" @click="openRemark(c)">Remark</v-btn>
              <v-btn v-if="c.status === 'draft' && auth.can('reports.approve')" variant="text" size="small" color="primary" @click="approve(c)">Approve</v-btn>
              <v-btn
                v-if="auth.can('reports.print')"
                variant="text"
                size="small"
                prepend-icon="mdi-file-pdf-box"
                :disabled="billing.frozen"
                @click="download(c)"
              >
                PDF
              </v-btn>
            </td>
          </tr>
          <tr v-if="!cards.length">
            <td colspan="6" class="text-medium-emphasis">No report cards for this class and term yet.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-dialog v-model="remarkDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-2">Class teacher remark</div>
        <v-textarea v-model="remarkText" label="Remark" rows="4" counter="400" />
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="remarkDialog = false">Cancel</v-btn>
          <v-btn color="primary" @click="saveRemark">Save remark</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
