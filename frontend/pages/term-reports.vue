<script setup lang="ts">
import { useDisplay } from 'vuetify';

// Term reports (MOT and EOT). The server checks every write; this page checks the same rules as you type.
// Each paper has its own AOI 1-3 and its own marks. The report merges the two papers' AOIs into one value per subject.
type Field = 'aoi1_p1' | 'aoi2_p1' | 'aoi3_p1' | 'aoi1_p2' | 'aoi2_p2' | 'aoi3_p2' | 'mot1' | 'mot2' | 'eot1' | 'eot2';
const FIELD_LABEL: Record<Field, string> = {
  aoi1_p1: 'P1 AOI 1',
  aoi2_p1: 'P1 AOI 2',
  aoi3_p1: 'P1 AOI 3',
  aoi1_p2: 'P2 AOI 1',
  aoi2_p2: 'P2 AOI 2',
  aoi3_p2: 'P2 AOI 3',
  mot1: 'MOT P1',
  mot2: 'MOT P2',
  eot1: 'EOT P1',
  eot2: 'EOT P2',
};
const FULL_LABEL: Record<Field, string> = {
  aoi1_p1: 'AOI 1 for P1',
  aoi2_p1: 'AOI 2 for P1',
  aoi3_p1: 'AOI 3 for P1',
  aoi1_p2: 'AOI 1 for P2',
  aoi2_p2: 'AOI 2 for P2',
  aoi3_p2: 'AOI 3 for P2',
  mot1: 'MOT for P1',
  mot2: 'MOT for P2',
  eot1: 'EOT for P1',
  eot2: 'EOT for P2',
};
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();
const display = useDisplay();
const narrow = computed(() => display.smAndDown.value);

const tab = ref('entry');
const error = ref('');
const info = ref('');
const busy = ref(false);

const classes = ref<any[]>([]);
const terms = ref<any[]>([]);
const years = ref<any[]>([]);
const assignments = ref<any[]>([]);
const termId = ref<string | null>(null);
const classId = ref<string | null>(null);
const areaId = ref<string | null>(null);
const mode = ref<'marks' | 'comments'>('marks');

// Entry tab.
const grid = ref<any>(null);
const drafts = ref<Record<string, Partial<Record<Field, string>>>>({});
const rowErrors = ref<Record<string, string>>({});

// Comments.
const commentData = ref<any>(null);
const commentDrafts = ref<Record<string, { classTeacherComment: string; headTeacherComment: string }>>({});

// Requests.
const delegations = ref<any[]>([]);
const reason = ref('');
const stage = ref<any>(null);
const reqPaper = ref<1 | 2>(1);
const reqTeacherId = ref<string | null>(null);

// Subject teachers.
const teacherList = ref<any[]>([]);
const learningAreas = ref<any[]>([]);

// Dashboard.
const dash = ref<any>(null);

// Print.
const printType = ref<'MOT' | 'EOT'>('EOT');
const scope = ref<'learner' | 'stream' | 'class' | 'all'>('stream');
const printClassId = ref<string | null>(null);
const printLearnerId = ref<string | null>(null);
const printLevel = ref<string | null>(null);
const pupils = ref<any[]>([]);
const preview = ref<any>(null);

const termItems = computed(() => terms.value.map((t) => ({ title: `${t.name}${t.isCurrent ? ' (current)' : ''}`, value: t.id })));
const classItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));
const subjectItems = computed(() => {
  const bySubject = new Map<string, { title: string; value: string; names: string[]; mine: boolean }>();
  for (const a of assignments.value.filter((x) => x.classId === classId.value)) {
    const cur = bySubject.get(a.learningAreaId) ?? { title: a.subject, value: a.learningAreaId, names: [], mine: false };
    if (a.teacherName && !cur.names.includes(a.teacherName)) cur.names.push(a.teacherName);
    if (a.teacherUserId === auth.userId) cur.mine = true;
    bySubject.set(a.learningAreaId, cur);
  }
  return [...bySubject.values()].map((s) => ({ title: `${s.title} (${s.names.join(' / ') || 'no teacher'})`, value: s.value, mine: s.mine }));
});
const reqTeacherItems = computed(() =>
  assignments.value
    .filter((a) => a.classId === classId.value && a.learningAreaId === areaId.value && a.paper === reqPaper.value)
    .map((a) => ({ title: a.teacherName || 'Teacher', value: a.teacherUserId })),
);
const teacherItems = computed(() => teacherList.value.map((t: any) => ({ title: t.fullName, value: t.id })));
const classRow = computed(() => classes.value.find((c: any) => c.id === classId.value) ?? null);
function teacherIdsOf(learningAreaId: string, paper: number): string[] {
  return assignments.value
    .filter((a) => a.classId === classId.value && a.learningAreaId === learningAreaId && a.paper === paper)
    .map((a) => a.teacherUserId);
}
// The subjects this class takes: those with a teacher, and those set up for its level.
const teacherRows = computed(() => {
  const cls = classRow.value;
  if (!cls) return [];
  const assigned = new Set(assignments.value.filter((a) => a.classId === cls.id).map((a) => a.learningAreaId));
  return learningAreas.value
    .filter((a: any) => assigned.has(a.id) || !a.levels?.length || a.levels.includes(cls.level))
    .sort((x: any, y: any) => String(x.name).localeCompare(String(y.name)))
    .map((a: any) => ({ id: a.id, name: a.name, paper1: teacherIdsOf(a.id, 1), paper2: teacherIdsOf(a.id, 2) }));
});
const levelItems = computed(() => [...new Set(classes.value.map((c) => c.level))].map((l) => ({ title: levelLabel(l), value: l })));
const printClassItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));
const pupilItems = computed(() => pupils.value.map((p) => ({ title: `${p.lastName} ${p.firstName} (${p.admissionNo})`, value: p.id })));

const stageNow = computed(() => grid.value?.stage ?? 'mot');
// Both papers get columns. A paper's columns are editable only for the teachers assigned to that paper (grid.editable),
// so the other paper shows read only. Per paper: AOI 1 and 2, AOI 3 once EOT has started, the MOT mark, and the EOT mark.
function fieldsOfPaper(p: 1 | 2): Field[] {
  const cols: Field[] = [p === 1 ? 'aoi1_p1' : 'aoi1_p2', p === 1 ? 'aoi2_p1' : 'aoi2_p2'];
  if (stageNow.value !== 'mot') cols.push(p === 1 ? 'aoi3_p1' : 'aoi3_p2');
  cols.push(p === 1 ? 'mot1' : 'mot2');
  if (stageNow.value !== 'mot') cols.push(p === 1 ? 'eot1' : 'eot2');
  return cols;
}
const showCols = computed<Field[]>(() => [...fieldsOfPaper(1), ...fieldsOfPaper(2)]);
const unlockedAny = computed(() => (grid.value?.papers ?? []).some((p: any) => p.unlocked));
// The paper a field belongs to. Every AOI and mark belongs to one paper.
function paperOf(f: Field): 1 | 2 {
  return f.endsWith('_p2') || f === 'mot2' || f === 'eot2' ? 2 : 1;
}
function paperInitialsOf(f: Field): string {
  const p = paperOf(f);
  return (grid.value?.papers ?? []).find((x: any) => x.paper === p)?.initials ?? '';
}
const editableSet = computed(() => new Set<string>(grid.value?.canEnter ? grid.value.editable : []));
const canEdit = (f: Field) => editableSet.value.has(f);
const dirty = computed(() => Object.keys(drafts.value).some((id) => Object.keys(drafts.value[id] ?? {}).length));
const hasErrors = computed(() => Object.keys(rowErrors.value).length > 0);

function levelLabel(level: string): string {
  const m = /^([A-Za-z]+)(\d+)$/.exec(level);
  return m ? `${m[1]}.${m[2]}` : level;
}

// The same rules as the server, applied as the teacher types.
function checkValue(field: Field, raw: string): { value: number | null; error: string } {
  const text = (raw ?? '').trim();
  if (text === '') return { value: null, error: '' };
  const n = Number(text);
  if (!Number.isFinite(n)) return { value: null, error: 'Enter a number' };
  if (Math.abs(n * 10 - Math.round(n * 10)) > 1e-9) return { value: n, error: 'One decimal place at most' };
  if (field.startsWith('aoi')) {
    if (n < 0 || n > 3) return { value: n, error: `${FULL_LABEL[field]} must be between 0 and 3` };
    return { value: n, error: '' };
  }
  if (n > 100) return { value: n, error: `${FULL_LABEL[field]} is above 100` };
  if (n < 0) return { value: n, error: 'Must be 0 to 100' };
  return { value: n, error: '' };
}

function setDraft(learnerId: string, field: Field, raw: string) {
  const original = grid.value.rows.find((r: any) => r.learnerId === learnerId)?.marks[field];
  const originalText = original === null || original === undefined ? '' : String(original);
  const bucket = { ...(drafts.value[learnerId] ?? {}) };
  if (raw.trim() === originalText) delete bucket[field];
  else bucket[field] = raw;
  if (Object.keys(bucket).length) drafts.value[learnerId] = bucket;
  else delete drafts.value[learnerId];
  // Every message is kept, so the teacher sees each problem and not only the first.
  const all: Record<string, string> = {};
  for (const [id, fields] of Object.entries(drafts.value)) {
    for (const [f, v] of Object.entries(fields ?? {})) {
      const msg = checkValue(f as Field, v as string).error;
      if (msg) all[id] = all[id] ? `${all[id]}; ${msg}` : msg;
    }
  }
  rowErrors.value = all;
}

function undoChanges() {
  drafts.value = {};
  rowErrors.value = {};
}

function cellValue(learnerId: string, field: Field): string {
  const d = drafts.value[learnerId]?.[field];
  if (d !== undefined) return d;
  const v = grid.value?.rows.find((r: any) => r.learnerId === learnerId)?.marks[field];
  return v === null || v === undefined ? '' : String(v);
}

function cellError(learnerId: string, field: Field): string {
  const d = drafts.value[learnerId]?.[field];
  if (d === undefined) return '';
  return checkValue(field, d).error;
}

function enteredLine(r: any): string {
  if (!r.enteredBy) return 'Not entered yet';
  const by = r.onBehalfOf ? `${r.enteredBy} (for ${r.onBehalfOf})` : r.enteredBy;
  return r.approvedBy ? `Entered by: ${by} | Approved by HT: ${r.approvedBy}` : `Entered by: ${by}`;
}

async function loadBase() {
  [classes.value, terms.value, years.value] = await Promise.all([api('/school/classes'), api('/school/terms'), api('/school/years')]);
  if (!termId.value) termId.value = terms.value.find((t: any) => t.isCurrent)?.id ?? terms.value[0]?.id ?? null;
}

async function loadAssignments() {
  assignments.value = await api('/term-reports/assignments');
  if (!reqTeacherItems.value.some((t) => t.value === reqTeacherId.value)) reqTeacherId.value = reqTeacherItems.value[0]?.value ?? null;
}

async function loadTeachersTab() {
  error.value = '';
  if (!auth.can('marks.setup')) return;
  try {
    [teacherList.value, learningAreas.value] = await Promise.all([api('/term-reports/teachers'), api('/school/learning-areas')]);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

// Saves the whole list of teachers for one paper. The screen then reloads, so it always shows what the server holds.
async function setPaperTeachers(learningAreaId: string, paper: 1 | 2, teacherUserIds: string[]) {
  error.value = '';
  info.value = '';
  try {
    await api('/term-reports/assignments', { method: 'PUT', body: { classId: classId.value, learningAreaId, paper, teacherUserIds } });
    info.value = 'Subject teachers saved.';
  } catch (e) {
    error.value = errorMessage(e);
  }
  await loadAssignments();
}

function pickDefaultSubject() {
  if (areaId.value && subjectItems.value.some((s) => s.value === areaId.value)) return;
  const mine = subjectItems.value.find((s) => s.mine) ?? subjectItems.value[0];
  areaId.value = mine?.value ?? null;
}

async function loadGrid() {
  error.value = '';
  drafts.value = {};
  rowErrors.value = {};
  grid.value = null;
  if (!classId.value || !areaId.value || !termId.value) return;
  try {
    grid.value = await api('/term-reports/grid', { query: { classId: classId.value, learningAreaId: areaId.value, termId: termId.value } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function saveMarks() {
  error.value = '';
  info.value = '';
  if (hasErrors.value) return;
  const rows = Object.entries(drafts.value).map(([learnerId, fields]) => {
    const row: Record<string, unknown> = { learnerId };
    for (const [f, raw] of Object.entries(fields ?? {})) row[f] = checkValue(f as Field, raw as string).value;
    return row;
  });
  if (!rows.length) return;
  busy.value = true;
  try {
    const out = await api('/term-reports/marks', {
      method: 'PUT',
      body: { classId: classId.value, learningAreaId: areaId.value, termId: termId.value, rows },
    });
    info.value = `Saved ${out.saved} learner${out.saved === 1 ? '' : 's'}.`;
    await loadGrid();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function loadComments() {
  error.value = '';
  commentData.value = null;
  if (!classId.value || !termId.value) return;
  try {
    commentData.value = await api('/term-reports/comments', { query: { classId: classId.value, termId: termId.value } });
    commentDrafts.value = Object.fromEntries(
      commentData.value.rows.map((r: any) => [r.learnerId, { classTeacherComment: r.classTeacherComment ?? '', headTeacherComment: r.headTeacherComment ?? '' }]),
    );
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function saveComment(learnerId: string, field: 'classTeacherComment' | 'headTeacherComment') {
  error.value = '';
  info.value = '';
  try {
    const text = commentDrafts.value[learnerId][field];
    await api('/term-reports/comments', { method: 'PUT', body: { learnerId, termId: termId.value, [field]: text } });
    info.value = 'Comment saved.';
    await loadComments();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadDelegations() {
  delegations.value = await api('/term-reports/delegations');
}

async function loadStage() {
  stage.value = null;
  if (!classId.value || !termId.value || !auth.can('marks.report')) return;
  stage.value = await api('/term-reports/stages', { query: { classId: classId.value, termId: termId.value } });
}

const requestTarget = computed(() => {
  const who = reqTeacherItems.value.find((t) => t.value === reqTeacherId.value);
  const subject = assignments.value.find((a) => a.learningAreaId === areaId.value)?.subject;
  const cls = classes.value.find((c: any) => c.id === classId.value)?.name;
  return who && subject && cls ? `${who.title} - ${subject} - paper ${reqPaper.value} - ${cls}` : '';
});

async function requestEntry() {
  error.value = '';
  info.value = '';
  try {
    await api('/term-reports/delegations', {
      method: 'POST',
      body: { classId: classId.value, learningAreaId: areaId.value, termId: termId.value, paper: reqPaper.value, teacherUserId: reqTeacherId.value, reason: reason.value.trim() },
    });
    info.value = 'Request sent to the head teacher.';
    reason.value = '';
    await loadDelegations();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function requestUnlock() {
  error.value = '';
  info.value = '';
  try {
    await api('/term-reports/delegations/unlock', {
      method: 'POST',
      body: { classId: classId.value, learningAreaId: areaId.value, termId: termId.value, paper: reqPaper.value, teacherUserId: reqTeacherId.value, reason: reason.value.trim() },
    });
    info.value = 'Unlock request sent to the head teacher.';
    reason.value = '';
    await loadDelegations();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function decide(id: string, action: 'approve' | 'reject' | 'revoke') {
  error.value = '';
  info.value = '';
  try {
    await api(`/term-reports/delegations/${id}/${action}`, { method: 'POST', body: {} });
    info.value = action === 'approve' ? 'Approved for seven days.' : action === 'reject' ? 'Request rejected.' : 'Approval revoked.';
    await loadDelegations();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadDashboard() {
  error.value = '';
  dash.value = null;
  if (!termId.value) return;
  try {
    dash.value = await api('/term-reports/dashboard', { query: { termId: termId.value } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function eotStage(classRow: any, action: 'open' | 'close') {
  error.value = '';
  info.value = '';
  try {
    await api(`/term-reports/stages/eot/${action}`, { method: 'POST', body: { classId: classRow.classId, termId: termId.value } });
    info.value = `EOT ${action === 'open' ? 'opened' : 'closed'} for ${classRow.className}.`;
    await loadDashboard();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadPupils() {
  pupils.value = [];
  printLearnerId.value = null;
  preview.value = null;
  if (!printClassId.value) return;
  try {
    const list = await api('/learners', { query: { classId: printClassId.value, pageSize: 200 } });
    pupils.value = list.items.filter((p: any) => p.status === 'active');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadPreview() {
  preview.value = null;
  if (scope.value !== 'learner' || !printLearnerId.value || !termId.value) return;
  try {
    preview.value = await api(`/term-reports/learners/${printLearnerId.value}/report`, { query: { termId: termId.value, reportType: printType.value } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

// File names follow the same rule as the server: spaces become underscores, unsafe characters go.
function safeName(s: string): string {
  return s.trim().replace(/\s+/g, '_').replace(/[\\/:*?"<>|]/g, '');
}

function printNames(): { filename: string } {
  const term = terms.value.find((t: any) => t.id === termId.value);
  const yearRow = years.value.find((y: any) => y.id === term?.yearId);
  const yearNo = yearRow && /^\d{4}$/.test(yearRow.name) ? yearRow.name : String(term?.startsOn ?? '').slice(0, 4);
  const roman = ROMAN[term?.ordinal ?? 0] ?? String(term?.ordinal);
  const cls = classes.value.find((c: any) => c.id === printClassId.value);
  if (scope.value === 'learner') {
    const pupil = pupils.value.find((p: any) => p.id === printLearnerId.value);
    return { filename: `${safeName(cls?.name ?? '')}_${printType.value}_Term-${roman}_${yearNo}_${safeName(pupil?.admissionNo ?? '')}.pdf` };
  }
  if (scope.value === 'stream') return { filename: `${printType.value}_Term-${roman}_${yearNo}_${safeName(cls?.name ?? '')}.zip` };
  if (scope.value === 'class') return { filename: `${printType.value}_Term-${roman}_${yearNo}_${safeName(levelLabel(printLevel.value ?? ''))}.zip` };
  return { filename: `${printType.value}_Term-${roman}_${yearNo}_All_classes.zip` };
}

const printReady = computed(() => {
  if (scope.value === 'learner') return !!printLearnerId.value;
  if (scope.value === 'stream') return !!printClassId.value;
  if (scope.value === 'class') return !!printLevel.value;
  return true;
});

async function download() {
  error.value = '';
  info.value = '';
  busy.value = true;
  try {
    const body: Record<string, unknown> = { termId: termId.value, reportType: printType.value, scope: scope.value };
    if (scope.value === 'learner') body.learnerId = printLearnerId.value;
    if (scope.value === 'stream') body.classId = printClassId.value;
    if (scope.value === 'class') body.level = printLevel.value;
    const blob = await api<Blob>('/term-reports/print', { method: 'POST', body, responseType: 'blob' });
    downloadBlob(blob, printNames().filename);
    info.value = 'Download started.';
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

watch(tab, async (t) => {
  error.value = '';
  info.value = '';
  if (t === 'entry' && classId.value && areaId.value) await loadGrid();
  if (t === 'entry' && mode.value === 'comments') await loadComments();
  if (t === 'requests') {
    await loadDelegations();
    await loadStage();
  }
  if (t === 'dashboard') await loadDashboard();
  if (t === 'teachers') await loadTeachersTab();
});

// The teacher for a request follows the subject, class and paper. It defaults to the first teacher of that paper.
watch([areaId, reqPaper, classId], () => {
  reqTeacherId.value = reqTeacherItems.value[0]?.value ?? null;
});

watch(mode, async (m) => {
  if (m === 'comments') await loadComments();
  else await loadGrid();
});

watch(classId, async () => {
  areaId.value = null;
  pickDefaultSubject();
  await loadGrid();
  await loadComments();
  await loadStage();
});
watch(areaId, loadGrid);
watch(termId, async () => {
  await loadGrid();
  await loadComments();
  await loadStage();
  if (tab.value === 'dashboard') await loadDashboard();
});
watch(printClassId, loadPupils);
watch(printLearnerId, loadPreview);
watch([printType, scope], loadPreview);

onMounted(async () => {
  if (!auth.can('marks.view')) return;
  try {
    await loadBase();
    await loadAssignments();
    if (!classId.value) {
      const mine = assignments.value.find((a) => a.teacherUserId === auth.userId);
      classId.value = mine?.classId ?? classes.value[0]?.id ?? null;
    }
    // Print from the same class the page opens on, so a teacher's own class is ready to print.
    if (!printClassId.value) printClassId.value = classId.value;
    pickDefaultSubject();
    await loadGrid();
  } catch (e) {
    error.value = errorMessage(e);
  }
});
</script>

<template>
  <Gate perm="marks.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Term reports</h1>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="success" variant="tonal" class="mb-3">{{ info }}</v-alert>
    <v-alert v-if="billing.frozen && auth.can('marks.report')" type="info" variant="tonal" class="mb-3">
      Printing is paused until the school's subscription balance is cleared. Marks can still be entered.
    </v-alert>

    <v-tabs v-model="tab" color="primary" class="mb-2" show-arrows>
      <v-tab value="entry">Entry</v-tab>
      <v-tab value="requests">Requests</v-tab>
      <v-tab value="dashboard">Dashboard</v-tab>
      <v-tab v-if="auth.can('marks.setup')" value="teachers">Subject teachers</v-tab>
      <v-tab v-if="auth.can('marks.report')" value="print">Print</v-tab>
    </v-tabs>

    <!-- Shared selectors -->
    <v-card v-if="tab !== 'print'" class="pa-3 mb-3">
      <div class="d-flex flex-wrap ga-3">
        <v-select v-if="tab !== 'teachers'" v-model="termId" :items="termItems" label="Term" hide-details density="comfortable" style="min-width: 200px; max-width: 100%" />
        <v-select v-if="tab === 'entry' || tab === 'requests' || tab === 'teachers'" v-model="classId" :items="classItems" label="Class" hide-details density="comfortable" style="min-width: 180px; max-width: 100%" />
        <v-select
          v-if="tab === 'entry' && mode === 'marks'"
          v-model="areaId"
          :items="subjectItems"
          label="Subject"
          hide-details
          density="comfortable"
          style="min-width: 240px; max-width: 100%"
        />
      </div>
    </v-card>

    <!-- ENTRY -->
    <div v-if="tab === 'entry'">
      <v-btn-toggle v-model="mode" mandatory density="comfortable" color="primary" variant="outlined" class="mb-3">
        <v-btn value="marks">Marks</v-btn>
        <v-btn value="comments">Comments</v-btn>
      </v-btn-toggle>

      <template v-if="mode === 'marks'">
        <v-card v-if="!grid" class="pa-4 text-medium-emphasis">Choose a class and subject.</v-card>
        <template v-else>
          <v-alert v-if="!grid.canEnter" type="info" variant="tonal" class="mb-3">
            {{ grid.canEnterReason || 'You can view these marks but not enter them.' }}
          </v-alert>
          <v-alert v-else-if="grid.stage !== 'mot'" type="info" variant="tonal" class="mb-3">
            EOT is {{ grid.stage === 'eot' ? 'open' : 'closed' }}. The MOT AOIs and marks are read only{{ unlockedAny ? ', except a paper the head teacher has unlocked' : '' }}.
          </v-alert>
          <v-card class="pa-3 mb-3">
            <div class="text-subtitle-2">
              {{ grid.className }} · {{ grid.subject }} · {{ grid.termName }}
              <span v-for="p in grid.papers" :key="p.paper" class="text-medium-emphasis"> · Paper {{ p.paper }}: {{ p.teachers.length ? p.teachers.map((t: any) => t.name).join(' / ') : 'no teacher' }}</span>
            </div>
            <div class="text-body-2 text-medium-emphasis mt-1">
              {{ grid.stage === 'mot' ? 'MOT entry' : grid.stage === 'eot' ? 'EOT entry' : 'EOT closed' }} · {{ grid.pending }} entries pending
            </div>
          </v-card>

          <!-- Wide screens: a table -->
          <v-card v-if="!narrow" class="mb-3">
            <v-table density="compact">
              <thead>
                <tr>
                  <th style="min-width: 200px">Learner</th>
                  <th v-for="f in showCols" :key="f" class="text-center">
                    {{ FIELD_LABEL[f] }}
                    <div class="text-caption font-weight-regular text-medium-emphasis">{{ paperInitialsOf(f) }}</div>
                  </th>
                  <th class="text-center">Pending</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in grid.rows" :key="r.learnerId">
                  <td>
                    <div>{{ r.name }}</div>
                    <div class="text-caption text-medium-emphasis">{{ r.admissionNo }} · {{ enteredLine(r) }}</div>
                  </td>
                  <td v-for="f in showCols" :key="f" style="min-width: 92px">
                    <v-text-field
                      :model-value="cellValue(r.learnerId, f)"
                      :disabled="!canEdit(f)"
                      :readonly="!canEdit(f)"
                      density="compact"
                      variant="outlined"
                      hide-details="auto"
                      inputmode="decimal"
                      :error-messages="cellError(r.learnerId, f) ? [cellError(r.learnerId, f)] : []"
                      :aria-label="`${r.name} ${FULL_LABEL[f]}`"
                      @update:model-value="(v: string) => setDraft(r.learnerId, f, v)"
                    />
                  </td>
                  <td class="text-center">
                    <v-chip v-if="r.missing" size="small" color="warning" variant="tonal">{{ r.missing }}</v-chip>
                    <v-icon v-else color="success">mdi-check-circle</v-icon>
                  </td>
                </tr>
                <tr v-if="!grid.rows.length">
                  <td :colspan="showCols.length + 2" class="text-medium-emphasis">No active learners in this class.</td>
                </tr>
              </tbody>
            </v-table>
          </v-card>

          <!-- Phones: one card per learner, so nothing scrolls sideways -->
          <div v-else class="mb-3">
            <v-card v-for="r in grid.rows" :key="r.learnerId" class="pa-3 mb-2">
              <div class="d-flex align-center mb-1">
                <div class="font-weight-medium mr-auto">{{ r.name }}</div>
                <v-chip v-if="r.missing" size="x-small" color="warning" variant="tonal">{{ r.missing }} pending</v-chip>
              </div>
              <div class="text-caption text-medium-emphasis mb-2">{{ r.admissionNo }} · {{ enteredLine(r) }}</div>
              <div class="mark-grid">
                <v-text-field
                  v-for="f in showCols"
                  :key="f"
                  :label="FIELD_LABEL[f]"
                  :model-value="cellValue(r.learnerId, f)"
                  :disabled="!canEdit(f)"
                  :readonly="!canEdit(f)"
                  density="compact"
                  variant="outlined"
                  hide-details="auto"
                  inputmode="decimal"
                  :error-messages="cellError(r.learnerId, f) ? [cellError(r.learnerId, f)] : []"
                  @update:model-value="(v: string) => setDraft(r.learnerId, f, v)"
                />
              </div>
            </v-card>
          </div>

          <div class="d-flex justify-end ga-2 mb-2">
            <v-btn variant="text" :disabled="!dirty" @click="undoChanges">Undo changes</v-btn>
            <v-btn color="primary" :loading="busy" :disabled="!dirty || hasErrors || !grid.canEnter" @click="saveMarks">Save marks</v-btn>
          </div>
          <v-alert v-if="hasErrors" type="warning" variant="tonal" class="mb-2">
            Fix the marks shown in red before you save.
          </v-alert>
        </template>
      </template>

      <!-- Comments -->
      <template v-else>
        <v-card v-if="!commentData" class="pa-4 text-medium-emphasis">Choose a class.</v-card>
        <template v-else>
          <v-alert type="info" variant="tonal" class="mb-3">
            The class teacher writes the class teacher comment. The head teacher writes the head teacher comment.
          </v-alert>
          <v-card v-for="r in commentData.rows" :key="r.learnerId" class="pa-3 mb-2">
            <div class="font-weight-medium mb-2">{{ r.name }} <span class="text-caption text-medium-emphasis">{{ r.admissionNo }}</span></div>
            <v-textarea
              v-model="commentDrafts[r.learnerId].classTeacherComment"
              label="Class teacher comment"
              rows="1"
              auto-grow
              counter="400"
              maxlength="400"
              density="compact"
              :readonly="!commentData.canWriteClassTeacher"
              :disabled="!commentData.canWriteClassTeacher"
              hide-details="auto"
              class="mb-2"
              :append-inner-icon="commentData.canWriteClassTeacher ? 'mdi-content-save' : undefined"
              @click:append-inner="saveComment(r.learnerId, 'classTeacherComment')"
            />
            <v-textarea
              v-model="commentDrafts[r.learnerId].headTeacherComment"
              label="Head teacher comment"
              rows="1"
              auto-grow
              counter="400"
              maxlength="400"
              density="compact"
              :readonly="!commentData.canWriteHead"
              :disabled="!commentData.canWriteHead"
              hide-details="auto"
              :append-inner-icon="commentData.canWriteHead ? 'mdi-content-save' : undefined"
              @click:append-inner="saveComment(r.learnerId, 'headTeacherComment')"
            />
          </v-card>
        </template>
      </template>
    </div>

    <!-- REQUESTS -->
    <div v-else-if="tab === 'requests'">
      <v-card v-if="auth.can('marks.delegate')" class="pa-4 mb-3">
        <div class="text-subtitle-1 font-weight-medium mb-1">Enter marks in place of a teacher</div>
        <div class="text-body-2 text-medium-emphasis mb-3">
          {{ requestTarget ? `Request to enter marks on behalf of ${requestTarget}` : 'Choose a class and subject on the Entry tab first.' }}
        </div>
        <div class="d-flex flex-wrap ga-3 mb-3">
          <v-select
            v-model="reqPaper"
            :items="[{ title: 'Paper 1', value: 1 }, { title: 'Paper 2', value: 2 }]"
            label="Paper"
            hide-details
            density="comfortable"
            style="min-width: 140px; max-width: 100%"
          />
          <v-select
            v-model="reqTeacherId"
            :items="reqTeacherItems"
            label="Teacher of this paper"
            hide-details
            density="comfortable"
            no-data-text="No teacher is assigned to this paper"
            style="min-width: 240px; max-width: 100%"
          />
        </div>
        <v-textarea v-model="reason" label="Reason" rows="2" counter="300" maxlength="300" hide-details="auto" class="mb-2" />
        <div class="d-flex flex-wrap ga-2">
          <v-btn color="primary" prepend-icon="mdi-account-arrow-right" :disabled="!reqTeacherId || reason.trim().length < 5" @click="requestEntry">
            Request to enter marks
          </v-btn>
          <v-btn
            v-if="stage && stage.stage !== 'mot'"
            variant="outlined"
            prepend-icon="mdi-lock-open-variant"
            :disabled="!reqTeacherId || reason.trim().length < 5"
            @click="requestUnlock"
          >
            Request to change MOT marks
          </v-btn>
        </div>
      </v-card>

      <v-card>
        <v-table density="comfortable">
          <thead>
            <tr>
              <th>Request</th>
              <th>Status</th>
              <th>Requested by</th>
              <th>Decision</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="d in delegations" :key="d.id">
              <td>
                <div>{{ d.kind === 'unlock_mot' ? 'Change MOT marks' : 'Enter marks' }}: {{ d.subject }}, paper {{ d.paper }}</div>
                <div class="text-caption text-medium-emphasis">{{ d.teacherName }} · {{ d.className }}</div>
                <div class="text-caption">{{ d.reason }}</div>
              </td>
              <td>
                <v-chip size="small" variant="tonal" :color="d.status === 'approved' ? (d.active ? 'success' : 'grey') : d.status === 'pending' ? 'warning' : 'grey'">
                  {{ d.status === 'approved' && !d.active ? 'expired' : d.status }}
                </v-chip>
                <div v-if="d.expiresAt && d.active" class="text-caption mt-1">Until {{ shortDate(d.expiresAt) }}</div>
              </td>
              <td>{{ d.requestedByName }}</td>
              <td class="text-caption">
                <template v-if="d.approvedByName">Approved by HT: {{ d.approvedByName }}<br /></template>
                <template v-if="d.decidedByName && d.status !== 'approved'">{{ d.status }} by {{ d.decidedByName }}<br /></template>
                {{ shortDate(d.createdAt) }}
              </td>
              <td class="text-right">
                <template v-if="auth.can('marks.approve')">
                  <v-btn v-if="d.status === 'pending'" size="small" variant="text" color="primary" @click="decide(d.id, 'approve')">Approve</v-btn>
                  <v-btn v-if="d.status === 'pending'" size="small" variant="text" color="error" @click="decide(d.id, 'reject')">Reject</v-btn>
                  <v-btn v-if="d.status === 'approved'" size="small" variant="text" color="error" @click="decide(d.id, 'revoke')">Revoke</v-btn>
                </template>
              </td>
            </tr>
            <tr v-if="!delegations.length">
              <td colspan="5" class="text-medium-emphasis">No requests yet.</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>
    </div>

    <!-- DASHBOARD -->
    <div v-else-if="tab === 'dashboard'">
      <v-card v-if="!dash" class="pa-4 text-medium-emphasis">Loading.</v-card>
      <template v-else>
        <v-card v-for="c in dash.classes" :key="c.classId" class="pa-3 mb-3">
          <div class="d-flex flex-wrap align-center ga-2 mb-2">
            <div class="text-subtitle-1 font-weight-medium mr-auto">
              {{ c.className }}
              <span class="text-body-2 text-medium-emphasis">· {{ c.inClass }} in class · {{ c.stage === 'mot' ? 'MOT' : c.stage === 'eot' ? 'EOT open' : 'EOT closed' }}</span>
            </div>
            <v-btn v-if="auth.can('marks.report') && c.stage !== 'eot'" size="small" variant="outlined" prepend-icon="mdi-play" @click="eotStage(c, 'open')">Open EOT</v-btn>
            <v-btn v-if="auth.can('marks.report') && c.stage === 'eot'" size="small" variant="outlined" prepend-icon="mdi-stop" @click="eotStage(c, 'close')">Close EOT</v-btn>
          </div>
          <v-table density="compact">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Paper 1</th>
                <th class="text-center">Pending P1</th>
                <th>Paper 2</th>
                <th class="text-center">Pending P2</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="s in c.subjects" :key="s.learningAreaId">
                <td>{{ s.subject }}</td>
                <td>{{ s.papers[0].initials }}</td>
                <td class="text-center">{{ s.papers[0].pending }}</td>
                <td>{{ s.papers[1].initials }}</td>
                <td class="text-center">{{ s.papers[1].pending }}</td>
                <td>
                  <v-chip size="small" variant="tonal" :color="s.status === 'Complete' ? 'success' : s.status === 'Pending' ? 'warning' : 'grey'">
                    {{ s.status }}
                  </v-chip>
                </td>
              </tr>
            </tbody>
          </v-table>
        </v-card>
      </template>
    </div>

    <!-- SUBJECT TEACHERS (marks.setup): two paper columns per subject, each a list of staff -->
    <div v-else-if="tab === 'teachers'">
      <v-alert type="info" variant="tonal" class="mb-3">
        A paper can have one teacher or several. A teacher enters the AOIs and marks of the papers they are assigned to. Each paper has its own AOI 1 to 3, and the report shows each AOI as the average of the two papers once both are in.
      </v-alert>
      <v-card v-if="!classId" class="pa-4 text-medium-emphasis">Choose a class.</v-card>
      <v-card v-else-if="!teacherRows.length" class="pa-4 text-medium-emphasis">No subjects are set up for this class yet.</v-card>
      <template v-else>
        <v-card v-for="row in teacherRows" :key="row.id" class="pa-3 mb-2">
          <div class="font-weight-medium mb-2">{{ row.name }}</div>
          <div class="teacher-papers">
            <v-select
              :model-value="row.paper1"
              :items="teacherItems"
              label="Paper 1 teachers"
              multiple
              chips
              closable-chips
              density="comfortable"
              variant="outlined"
              hide-details
              @update:model-value="(v: string[]) => setPaperTeachers(row.id, 1, v)"
            />
            <v-select
              :model-value="row.paper2"
              :items="teacherItems"
              label="Paper 2 teachers"
              multiple
              chips
              closable-chips
              density="comfortable"
              variant="outlined"
              hide-details
              @update:model-value="(v: string[]) => setPaperTeachers(row.id, 2, v)"
            />
          </div>
        </v-card>
      </template>
    </div>

    <!-- PRINT (DOS only) -->
    <div v-else-if="tab === 'print'">
      <v-card class="pa-4">
        <div class="text-subtitle-1 font-weight-medium mb-3">Print term reports</div>
        <v-btn-toggle v-model="printType" mandatory color="primary" variant="outlined" density="comfortable" class="print-type mb-3 w-100 flex-column flex-sm-row">
          <v-btn value="MOT">Visitation day (MOT)</v-btn>
          <v-btn value="EOT">End of term (EOT)</v-btn>
        </v-btn-toggle>
        <v-select
          v-model="scope"
          :items="[
            { title: 'One learner (one page)', value: 'learner' },
            { title: 'One stream (one PDF, one page per learner, in a ZIP)', value: 'stream' },
            { title: 'One class, all its streams (ZIP)', value: 'class' },
            { title: 'All classes (ZIP)', value: 'all' },
          ]"
          label="What to print"
          hide-details
          class="mb-3"
        />
        <v-select
          v-if="scope === 'class'"
          v-model="printLevel"
          :items="levelItems"
          label="Level"
          hide-details
          class="mb-3"
        />
        <v-select
          v-if="scope === 'learner' || scope === 'stream'"
          v-model="printClassId"
          :items="printClassItems"
          label="Stream"
          hide-details
          class="mb-3"
        />
        <v-select
          v-if="scope === 'learner'"
          v-model="printLearnerId"
          :items="pupilItems"
          label="Learner"
          hide-details
          class="mb-3"
        />

        <v-card v-if="preview" variant="outlined" class="pa-3 mb-3">
          <div class="font-weight-medium">{{ preview.learner.name }} · {{ preview.learner.className }}</div>
          <div class="text-body-2">Total {{ preview.total }} · Average {{ preview.average }} · Position {{ preview.position }}</div>
          <div class="text-body-2">Fees balance {{ preview.feesLine }}</div>
          <div v-if="preview.pendingEntries" class="text-body-2 text-warning">{{ preview.pendingEntries }} entries are still missing. Totals show Pending until they are in.</div>
        </v-card>

        <v-btn
          color="primary"
          prepend-icon="mdi-file-pdf-box"
          :loading="busy"
          :disabled="!printReady || busy || billing.frozen"
          @click="download"
        >
          Download {{ scope === 'learner' ? 'PDF' : 'ZIP' }}
        </v-btn>
      </v-card>
    </div>
  </Gate>
</template>

<style scoped>
.mark-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
@media (min-width: 380px) {
  .mark-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
.print-type {
  height: auto;
}
.print-type :deep(.v-btn) {
  height: auto;
  min-height: 36px;
  padding-top: 6px;
  padding-bottom: 6px;
  white-space: normal;
}
.teacher-papers {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
@media (min-width: 600px) {
  .teacher-papers {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
}
</style>
