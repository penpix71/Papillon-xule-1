<script setup lang="ts">
const route = useRoute();
const api = useApi();
const auth = useAuthStore();
const sync = useSyncStore();
const id = String(route.params.id);

const a = ref<any>(null);
const rows = ref<{ learnerId: string; admissionNo: string; name: string; scoreText: string; absent: boolean }[]>([]);
const error = ref('');
const info = ref('');
const saving = ref(false);
const reopenDialog = ref(false);
const reopenReason = ref('');

// Marks can only be typed while the assessment is open. Moderation and locking are separate steps.
const editable = computed(() => a.value?.status === 'open' && auth.can('marks.edit'));

function fill(res: any) {
  a.value = res;
  rows.value = res.rows.map((r: any) => ({
    learnerId: r.learnerId,
    admissionNo: r.admissionNo,
    name: r.name,
    scoreText: r.score == null ? '' : String(r.score),
    absent: !!r.absent,
  }));
}

async function load() {
  error.value = '';
  const key = `marks:${id}`;
  try {
    const res = await api(`/assessments/${id}`);
    fill(res);
    await cacheSet(key, res).catch(() => undefined);
  } catch (e: any) {
    const cached = await cacheGet<any>(key).catch(() => undefined);
    if (cached && !e?.response) {
      fill(cached.data);
      info.value = `You are offline. Showing the mark sheet saved on this device at ${shortDate(cached.savedAt)}.`;
    } else {
      error.value = errorMessage(e);
    }
  }
}

function buildEntries() {
  const max = Number(a.value?.maxScore ?? 100);
  const out: { learnerId: string; score: number | null; absent: boolean }[] = [];
  for (const r of rows.value) {
    const raw = r.scoreText.trim();
    if (r.absent || raw === '') {
      out.push({ learnerId: r.learnerId, score: null, absent: r.absent });
      continue;
    }
    const n = Number(raw);
    if (Number.isNaN(n) || n < 0 || n > max) throw new Error(`${r.name}: the mark must be between 0 and ${max}.`);
    out.push({ learnerId: r.learnerId, score: n, absent: false });
  }
  return out;
}

async function save() {
  error.value = '';
  info.value = '';
  let entries: ReturnType<typeof buildEntries>;
  try {
    entries = buildEntries();
  } catch (e) {
    error.value = errorMessage(e);
    return;
  }
  const payload = { assessmentId: id, entries };
  saving.value = true;
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) throw { offline: true };
    await api(`/assessments/${id}/marks`, { method: 'PUT', body: { entries } });
    info.value = 'Marks saved.';
    await load();
  } catch (e: any) {
    if (e?.offline || !e?.response) {
      await sync.queue({ clientId: newId(), kind: 'marks', payload, label: `Marks for ${a.value?.title ?? 'assessment'}` });
      info.value = 'No connection. The marks are saved on this device and will be sent when you are back online.';
    } else {
      error.value = errorMessage(e);
    }
  } finally {
    saving.value = false;
  }
}

async function step(action: 'moderate' | 'lock', message: string) {
  error.value = '';
  info.value = '';
  try {
    await api(`/assessments/${id}/${action}`, { method: 'POST' });
    info.value = message;
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function reopen() {
  error.value = '';
  try {
    await api(`/assessments/${id}/reopen`, { method: 'POST', body: { reason: reopenReason.value.trim() } });
    reopenDialog.value = false;
    reopenReason.value = '';
    info.value = 'Reopened. The reason is recorded in the audit log.';
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

onMounted(() => {
  if (auth.can('marks.view')) load();
});
</script>

<template>
  <Gate perm="marks.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <v-btn variant="text" icon="mdi-arrow-left" to="/marks" aria-label="Back to marks" />
      <div class="mr-auto">
        <h1 class="text-h5">{{ a?.title ?? 'Assessment' }}</h1>
        <div v-if="a" class="text-body-2 text-medium-emphasis">
          Out of {{ a.maxScore }} · weight {{ a.weight }}% ·
          <span class="text-capitalize">{{ a.status }}</span>
        </div>
      </div>
      <v-btn
        v-if="a?.status === 'open' && auth.can('marks.moderate')"
        variant="tonal"
        prepend-icon="mdi-check-decagram"
        @click="step('moderate', 'Marks moderated.')"
      >
        Moderate
      </v-btn>
      <v-btn
        v-if="a?.status === 'moderated' && auth.can('marks.lock')"
        color="primary"
        prepend-icon="mdi-lock"
        @click="step('lock', 'Marks locked. Teachers can no longer change them.')"
      >
        Lock marks
      </v-btn>
      <v-btn v-if="a?.status === 'locked' && auth.can('marks.reopen')" variant="outlined" prepend-icon="mdi-lock-open" @click="reopenDialog = true">
        Reopen
      </v-btn>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>
    <v-alert v-if="a && !editable && a.status !== 'locked' && auth.can('marks.edit')" type="info" variant="tonal" class="mb-3">
      Marks can only be typed while the assessment is open.
    </v-alert>

    <v-card>
      <v-table density="compact">
        <thead>
          <tr>
            <th>Admission no.</th>
            <th>Name</th>
            <th style="width: 140px">Score</th>
            <th>Absent</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.learnerId">
            <td>{{ r.admissionNo }}</td>
            <td>{{ r.name }}</td>
            <td>
              <v-text-field
                v-model="r.scoreText"
                type="number"
                density="compact"
                hide-details
                :disabled="!editable || r.absent"
                :aria-label="`Score for ${r.name}`"
              />
            </td>
            <td>
              <v-checkbox-btn v-model="r.absent" :disabled="!editable" :aria-label="`${r.name} was absent`" />
            </td>
          </tr>
          <tr v-if="!rows.length">
            <td colspan="4" class="text-medium-emphasis">No active learners in this class.</td>
          </tr>
        </tbody>
      </v-table>
      <div v-if="editable" class="d-flex justify-end pa-3">
        <v-btn color="primary" :loading="saving" @click="save">Save marks</v-btn>
      </div>
    </v-card>

    <v-dialog v-model="reopenDialog" max-width="480">
      <v-card class="pa-4">
        <div class="text-h6 mb-2">Reopen marks</div>
        <div class="text-body-2 text-medium-emphasis mb-3">
          Reopening is logged. Give the reason so the audit log explains the change.
        </div>
        <v-textarea v-model="reopenReason" label="Reason (at least 10 characters)" rows="3" />
        <div class="d-flex justify-end ga-2">
          <v-btn variant="text" @click="reopenDialog = false">Cancel</v-btn>
          <v-btn color="primary" :disabled="reopenReason.trim().length < 10" @click="reopen">Reopen</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
