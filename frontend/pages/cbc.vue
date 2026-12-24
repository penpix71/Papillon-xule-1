<script setup lang="ts">
// CBC for Nursery to P7: strands and sub-strands per class, subject and term, a rating for each learner on each
// sub-strand, the class teacher's term comment, and the learner's report. The rating labels come from the school's
// scale. Until the school sets one, the default labels are used and marked VERIFY on the page.
const CBC_LEVELS = ['Nursery', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'];

const api = useApi();
const auth = useAuthStore();
const roleItems = ROLE_ITEMS;

const terms = ref<any[]>([]);
const classes = ref<any[]>([]);
const areas = ref<any[]>([]);
const termId = ref<string | null>(null);
const classId = ref<string | null>(null);
const areaId = ref<string | null>(null);
const tab = ref<'ratings' | 'strands' | 'scale'>('ratings');
const error = ref('');
const info = ref('');
const busy = ref(false);
const loading = ref(false);

const termItems = computed(() => terms.value.map((t) => ({ title: `${t.name}${t.isCurrent ? ' (current)' : ''}`, value: t.id })));
const classItems = computed(() => classes.value.filter((c) => CBC_LEVELS.includes(c.level)).map((c) => ({ title: c.name, value: c.id })));
const areaItems = computed(() => areas.value.map((a) => ({ title: a.name, value: a.id })));
const scopeReady = computed(() => !!termId.value && !!classId.value && !!areaId.value);
const canRate = computed(() => auth.can('cbc.edit'));
const canEditScale = computed(() => auth.can('cbc.edit') && (auth.hasRole('head_teacher') || auth.hasRole('dos')));

// The three values every class-and-subject call needs.
function scope() {
  return { termId: termId.value ?? undefined, classId: classId.value ?? undefined, learningAreaId: areaId.value ?? undefined };
}

async function run(fn: () => Promise<void>) {
  error.value = '';
  busy.value = true;
  try {
    await fn();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

// ---- ratings ----

const sheet = ref<any | null>(null);
// Ratings typed or picked on this screen and not yet saved: learnerId -> subStrandId -> code ('' means not rated).
const draft = reactive<Record<string, Record<string, string>>>({});

const allSubs = computed(() =>
  (sheet.value?.strands ?? []).flatMap((s: any) => s.subStrands.map((x: any) => ({ id: x.id, name: x.name, strandName: s.name }))),
);
const ratingItems = computed(() => [
  { title: 'Not rated', value: '' },
  ...(sheet.value?.scale?.labels ?? []).map((l: any) => ({ title: `${l.code} · ${l.label}`, value: l.code })),
]);
const changes = computed(() => {
  const out: { learnerId: string; subStrandId: string; rating: string | null }[] = [];
  for (const l of sheet.value?.learners ?? []) {
    for (const s of allSubs.value) {
      const before: string = l.ratings?.[s.id] ?? '';
      const after: string = draft[l.id]?.[s.id] ?? before;
      if (after !== before) out.push({ learnerId: l.id, subStrandId: s.id, rating: after || null });
    }
  }
  return out;
});

function ratingOf(learnerId: string, subId: string): string {
  const typed = draft[learnerId]?.[subId];
  if (typed !== undefined) return typed;
  const learner = sheet.value?.learners.find((x: any) => x.id === learnerId);
  return learner?.ratings?.[subId] ?? '';
}

function setRating(learnerId: string, subId: string, value: string | null) {
  if (!draft[learnerId]) draft[learnerId] = {};
  draft[learnerId][subId] = value ?? '';
}

async function loadSheet() {
  sheet.value = null;
  for (const k of Object.keys(draft)) delete draft[k];
  if (!scopeReady.value) return;
  loading.value = true;
  try {
    sheet.value = await api<any>('/cbc/sheet', { query: scope() });
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}

async function saveRatings() {
  if (!changes.value.length) return;
  await run(async () => {
    const entries = changes.value;
    const res = await api<any>('/cbc/ratings', { method: 'PUT', body: { termId: termId.value, entries } });
    info.value = `Saved ${res.changed} rating${res.changed === 1 ? '' : 's'}.`;
    await loadSheet();
  });
}

// ---- term comment ----

const commentDialog = ref(false);
const commentBusy = ref(false);
const commentError = ref('');
const commentTarget = ref<any | null>(null);
const commentText = ref('');

function openComment(l: any) {
  commentTarget.value = l;
  commentText.value = l.comment ?? '';
  commentError.value = '';
  commentDialog.value = true;
}

async function saveComment() {
  commentError.value = '';
  commentBusy.value = true;
  try {
    const comment = commentText.value.trim();
    await api('/cbc/comments', { method: 'PUT', body: { termId: termId.value, learnerId: commentTarget.value.id, comment } });
    commentTarget.value.comment = comment || null;
    commentDialog.value = false;
    info.value = 'Term comment saved.';
  } catch (e) {
    commentError.value = errorMessage(e);
  } finally {
    commentBusy.value = false;
  }
}

// ---- learner report ----

const reportDialog = ref(false);
const report = ref<any | null>(null);
const reportError = ref('');
const shareRoles = ref<string[]>([]);
const shareTitle = ref('');
const shareBusyReport = ref(false);

async function openReport(l: any) {
  report.value = null;
  reportError.value = '';
  shareRoles.value = [];
  shareTitle.value = `CBC report: ${l.name}`;
  reportDialog.value = true;
  try {
    report.value = await api<any>(`/cbc/report/${l.id}`, { query: { termId: termId.value ?? undefined } });
  } catch (e) {
    reportError.value = errorMessage(e);
  }
}

async function printReport() {
  if (!report.value) return;
  reportError.value = '';
  try {
    const blob = await apiRequest<Blob>(`/cbc/report/${report.value.learner.id}/pdf`, {
      token: auth.token,
      responseType: 'blob',
      query: { termId: termId.value ?? undefined },
    });
    downloadBlob(blob, `cbc-report-${report.value.learner.name.replace(/\W+/g, '-')}.pdf`);
  } catch (e) {
    reportError.value = errorMessage(e);
  }
}

async function shareReport() {
  if (!report.value) return;
  reportError.value = '';
  shareBusyReport.value = true;
  try {
    await api(`/cbc/report/${report.value.learner.id}/share`, {
      method: 'POST',
      body: { termId: termId.value, toRoles: shareRoles.value, title: shareTitle.value.trim() },
    });
    shareRoles.value = [];
    info.value = 'Report shared to the inbox of those roles.';
  } catch (e) {
    reportError.value = errorMessage(e);
  } finally {
    shareBusyReport.value = false;
  }
}

// ---- strands ----

const strands = ref<any[]>([]);
const newStrandName = ref('');
const newSub = reactive<Record<string, string>>({});

async function loadStrands() {
  strands.value = [];
  if (!scopeReady.value) return;
  try {
    strands.value = await api<any[]>('/cbc/strands', { query: scope() });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function addStrand() {
  await run(async () => {
    await api('/cbc/strands', { method: 'POST', body: { ...scope(), name: newStrandName.value.trim() } });
    newStrandName.value = '';
    info.value = 'Strand added.';
    await loadStrands();
  });
}

async function addSub(s: any) {
  await run(async () => {
    await api(`/cbc/strands/${s.id}/sub-strands`, { method: 'POST', body: { name: (newSub[s.id] ?? '').trim() } });
    newSub[s.id] = '';
    info.value = 'Sub-strand added.';
    await loadStrands();
  });
}

async function removeSub(x: any) {
  await run(async () => {
    await api(`/cbc/sub-strands/${x.id}`, { method: 'DELETE' });
    info.value = 'Sub-strand removed.';
    await loadStrands();
  });
}

async function removeStrand(s: any) {
  if (!window.confirm(`Delete the strand "${s.name}" and its sub-strands?`)) return;
  await run(async () => {
    await api(`/cbc/strands/${s.id}`, { method: 'DELETE' });
    info.value = 'Strand removed.';
    await loadStrands();
  });
}

// ---- scale ----

const scale = ref<{ labels: { code: string; label: string }[]; isDefault: boolean } | null>(null);
const editLabels = ref<{ code: string; label: string }[]>([]);

const scaleValid = computed(() => {
  const ls = editLabels.value;
  if (ls.length < 2 || ls.length > 6) return false;
  const codes = ls.map((l) => l.code.trim().toUpperCase());
  return codes.every((c) => c.length > 0 && c.length <= 8) && new Set(codes).size === codes.length && ls.every((l) => l.label.trim().length > 0);
});

async function loadScale() {
  try {
    const res = await api<any>('/cbc/scale');
    scale.value = res;
    editLabels.value = res.labels.map((l: any) => ({ code: l.code, label: l.label }));
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function saveScale() {
  await run(async () => {
    const labels = editLabels.value.map((l) => ({ code: l.code.trim(), label: l.label.trim() }));
    const res = await api<any>('/cbc/scale', { method: 'PUT', body: { labels } });
    scale.value = res;
    editLabels.value = res.labels.map((l: any) => ({ code: l.code, label: l.label }));
    info.value = 'Rating scale saved.';
  });
}

// ---- save ----

async function saveCsv() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/cbc/export.csv', { token: auth.token, responseType: 'blob', query: scope() });
    downloadBlob(blob, 'cbc-ratings.csv');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

watch([termId, classId, areaId], async () => {
  await Promise.all([loadSheet(), loadStrands()]);
});
watch(tab, (t) => {
  if (t === 'scale' && !scale.value) loadScale();
});

onMounted(async () => {
  if (!auth.can('cbc.view')) return;
  try {
    const [t, c, a] = await Promise.all([api<any[]>('/school/terms'), api<any[]>('/school/classes'), api<any[]>('/school/learning-areas')]);
    terms.value = t;
    classes.value = c;
    areas.value = a;
    termId.value = t.find((x: any) => x.isCurrent)?.id ?? t[0]?.id ?? null;
  } catch (e) {
    error.value = errorMessage(e);
  }
});
</script>

<template>
  <Gate perm="cbc.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">CBC projects</h1>
      <v-btn v-if="auth.can('cbc.save') && scopeReady" variant="outlined" prepend-icon="mdi-content-save" @click="saveCsv">Save CSV</v-btn>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3" closable @click:close="info = ''">{{ info }}</v-alert>

    <v-card class="pa-4 mb-4">
      <div class="d-flex flex-wrap ga-3">
        <v-select v-model="termId" :items="termItems" label="Term" hide-details style="min-width: 200px" />
        <v-select v-model="classId" :items="classItems" label="Class (Nursery to P7)" clearable hide-details style="min-width: 200px" />
        <v-select v-model="areaId" :items="areaItems" label="Subject" clearable hide-details style="min-width: 200px" />
      </div>
    </v-card>

    <v-tabs v-model="tab" color="primary" class="mb-3">
      <v-tab value="ratings">Ratings</v-tab>
      <v-tab value="strands">Strands</v-tab>
      <v-tab value="scale">Rating scale</v-tab>
    </v-tabs>

    <!-- Ratings: one row per learner, one column per sub-strand on wide screens; one card per learner on phones. -->
    <template v-if="tab === 'ratings'">
      <v-card v-if="!scopeReady" class="pa-6 text-center text-medium-emphasis">Choose a class, a subject and a term to rate learners.</v-card>
      <v-card v-else-if="loading && !sheet" class="pa-6 text-center text-medium-emphasis">Loading the rating sheet…</v-card>
      <template v-else-if="sheet">
        <v-card v-if="!allSubs.length" class="pa-6 text-center text-medium-emphasis">
          No sub-strands for this subject yet. Add them under Strands first.
        </v-card>
        <template v-else>
          <div class="d-flex flex-wrap align-center ga-2 mb-3">
            <span class="text-body-2 text-medium-emphasis mr-auto">
              {{ sheet.class.name }} · {{ sheet.learningArea.name }} · {{ sheet.term.name }}
              <template v-if="changes.length"> · {{ changes.length }} unsaved</template>
            </span>
            <v-btn v-if="canRate" color="primary" :loading="busy" :disabled="!changes.length" @click="saveRatings">Save ratings</v-btn>
          </div>

          <v-card class="d-none d-md-block">
            <v-table density="compact">
              <thead>
                <tr>
                  <th>Learner</th>
                  <th v-for="s in allSubs" :key="s.id" style="min-width: 150px">
                    <div class="text-caption text-medium-emphasis">{{ s.strandName }}</div>
                    {{ s.name }}
                  </th>
                  <th />
                </tr>
              </thead>
              <tbody>
                <tr v-for="l in sheet.learners" :key="l.id">
                  <td class="text-no-wrap">{{ l.name }}</td>
                  <td v-for="s in allSubs" :key="s.id">
                    <v-select
                      :model-value="ratingOf(l.id, s.id)"
                      :items="ratingItems"
                      :disabled="!canRate"
                      density="compact"
                      variant="underlined"
                      hide-details
                      @update:model-value="setRating(l.id, s.id, $event)"
                    />
                  </td>
                  <td class="text-no-wrap">
                    <v-btn variant="text" size="small" @click="openComment(l)">{{ l.comment ? 'Comment' : 'Add comment' }}</v-btn>
                    <v-btn variant="text" size="small" @click="openReport(l)">Report</v-btn>
                  </td>
                </tr>
              </tbody>
            </v-table>
          </v-card>

          <div class="d-md-none">
            <v-card v-for="l in sheet.learners" :key="l.id" class="mb-3">
              <v-card-item>
                <v-card-title class="text-subtitle-1 text-wrap">{{ l.name }}</v-card-title>
                <v-card-subtitle>{{ l.admissionNo }}</v-card-subtitle>
              </v-card-item>
              <v-card-text>
                <v-select
                  v-for="s in allSubs"
                  :key="s.id"
                  :model-value="ratingOf(l.id, s.id)"
                  :items="ratingItems"
                  :label="`${s.strandName} · ${s.name}`"
                  :disabled="!canRate"
                  density="compact"
                  class="mb-2"
                  @update:model-value="setRating(l.id, s.id, $event)"
                />
                <div class="d-flex flex-wrap ga-2">
                  <v-btn variant="outlined" size="small" prepend-icon="mdi-comment-text-outline" @click="openComment(l)">
                    {{ l.comment ? 'Change comment' : 'Add comment' }}
                  </v-btn>
                  <v-btn variant="text" size="small" prepend-icon="mdi-file-document-outline" @click="openReport(l)">Report</v-btn>
                </div>
              </v-card-text>
            </v-card>
          </div>
        </template>
      </template>
    </template>

    <!-- Strands and sub-strands for one class, subject and term. -->
    <template v-else-if="tab === 'strands'">
      <v-card v-if="!scopeReady" class="pa-6 text-center text-medium-emphasis">Choose a class, a subject and a term first.</v-card>
      <template v-else>
        <v-card v-if="canRate" class="pa-4 mb-3">
          <div class="d-flex flex-wrap ga-2 align-center">
            <v-text-field v-model="newStrandName" label="New strand" hide-details maxlength="120" style="min-width: 240px" />
            <v-btn color="primary" :loading="busy" :disabled="newStrandName.trim().length < 2" @click="addStrand">Add strand</v-btn>
          </div>
        </v-card>
        <v-card v-for="s in strands" :key="s.id" class="pa-4 mb-3">
          <div class="d-flex align-center ga-2 mb-2">
            <div class="text-subtitle-1 mr-auto text-wrap">{{ s.name }}</div>
            <v-btn v-if="canRate" icon="mdi-delete-outline" variant="text" size="small" aria-label="Delete strand" @click="removeStrand(s)" />
          </div>
          <div class="d-flex flex-wrap ga-2 mb-3">
            <v-chip v-for="x in s.subStrands" :key="x.id" :closable="canRate" @click:close="removeSub(x)">{{ x.name }}</v-chip>
            <span v-if="!s.subStrands.length" class="text-body-2 text-medium-emphasis">No sub-strands yet.</span>
          </div>
          <div v-if="canRate" class="d-flex flex-wrap ga-2 align-center">
            <v-text-field v-model="newSub[s.id]" label="Sub-strand" hide-details density="compact" maxlength="160" style="min-width: 220px" />
            <v-btn variant="outlined" :disabled="!(newSub[s.id] ?? '').trim()" @click="addSub(s)">Add sub-strand</v-btn>
          </div>
        </v-card>
        <p v-if="!strands.length" class="text-medium-emphasis">No strands for this subject and term yet.</p>
      </template>
    </template>

    <!-- The labels on the report. The defaults are not confirmed: check them against the school's report card. -->
    <template v-else>
      <v-card class="pa-4">
        <v-alert v-if="scale?.isDefault" type="warning" variant="tonal" class="mb-4">
          These are the default labels, marked VERIFY. Check them against the school's approved report card before any CBC report is printed for parents.
        </v-alert>
        <p v-if="!canEditScale" class="text-body-2 text-medium-emphasis mb-3">Only the head teacher or the DOS can change the scale.</p>
        <div v-for="(row, i) in editLabels" :key="i" class="d-flex flex-wrap ga-2 align-center mb-2">
          <v-text-field v-model="row.code" label="Code" density="compact" hide-details maxlength="8" :disabled="!canEditScale" style="max-width: 120px" />
          <v-text-field v-model="row.label" label="Label on the report" density="compact" hide-details maxlength="40" :disabled="!canEditScale" style="min-width: 200px" />
          <v-btn
            v-if="canEditScale"
            icon="mdi-close"
            variant="text"
            size="small"
            aria-label="Remove label"
            :disabled="editLabels.length <= 2"
            @click="editLabels.splice(i, 1)"
          />
        </div>
        <div v-if="canEditScale" class="d-flex flex-wrap ga-2 mt-3">
          <v-btn variant="outlined" :disabled="editLabels.length >= 6" @click="editLabels.push({ code: '', label: '' })">Add label</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!scaleValid" @click="saveScale">Save scale</v-btn>
        </div>
      </v-card>
    </template>

    <!-- Term comment: the class teacher writes it. -->
    <v-dialog v-model="commentDialog" max-width="560">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">Term comment · {{ commentTarget?.name }}</div>
        <p class="text-body-2 text-medium-emphasis mb-3">The class teacher writes this. The DOS and head teacher can write it too.</p>
        <v-alert v-if="commentError" type="error" variant="tonal" class="mb-3">{{ commentError }}</v-alert>
        <v-textarea v-model="commentText" label="Comment" rows="4" auto-grow maxlength="1000" counter="1000" />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="commentDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="commentBusy" @click="saveComment">Save comment</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- The learner's report for the term, with print and share where the person may use them. -->
    <v-dialog v-model="reportDialog" max-width="640" scrollable>
      <v-card class="pa-4">
        <v-alert v-if="reportError" type="error" variant="tonal" class="mb-3">{{ reportError }}</v-alert>
        <div v-if="!report && !reportError" class="text-medium-emphasis">Loading the report…</div>
        <template v-if="report">
          <div class="text-h6">{{ report.learner.name }}</div>
          <div class="text-body-2 text-medium-emphasis mb-3">
            {{ report.cls.name }} · {{ report.term.name }} · Class teacher: {{ report.classTeacher ?? 'not set' }}
          </div>
          <div v-for="area in report.areas" :key="area.learningAreaId" class="mb-3">
            <div class="text-subtitle-2">{{ area.name }}</div>
            <div v-for="(strand, si) in area.strands" :key="si" class="ml-2 mb-1">
              <div class="text-body-2 font-weight-medium">{{ strand.name }}</div>
              <div v-for="(sub, bi) in strand.subStrands" :key="bi" class="d-flex justify-space-between ga-2 ml-4 text-body-2">
                <span>{{ sub.name }}</span>
                <span :class="sub.label ? '' : 'text-medium-emphasis'">{{ sub.label ?? 'Not rated' }}</span>
              </div>
            </div>
          </div>
          <div class="mb-3">
            <div class="text-subtitle-2">Class teacher comment</div>
            <div class="text-body-2">{{ report.comment ?? 'No comment yet.' }}</div>
          </div>
          <v-divider class="mb-3" />
          <div class="d-flex flex-wrap ga-2">
            <v-btn v-if="auth.can('cbc.print')" variant="outlined" prepend-icon="mdi-file-pdf-box" @click="printReport">Print PDF</v-btn>
          </div>
          <template v-if="auth.can('cbc.share')">
            <v-select v-model="shareRoles" :items="roleItems" label="Share with" multiple chips closable-chips class="mt-3" />
            <v-text-field v-model="shareTitle" label="Title" />
            <div class="d-flex justify-end">
              <v-btn color="primary" :loading="shareBusyReport" :disabled="!shareRoles.length || shareTitle.trim().length < 3" @click="shareReport">
                Share
              </v-btn>
            </div>
          </template>
        </template>
        <div class="d-flex justify-end mt-3">
          <v-btn variant="text" @click="reportDialog = false">Close</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
