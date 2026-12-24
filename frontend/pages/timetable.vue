<script setup lang="ts">
// The week for one class or one teacher. Lessons are placed on the grid. The server refuses a double booking
// and says who clashes, so the page shows that message as it comes back.
interface LessonForm {
  classId: string;
  learningAreaId: string;
  teacherId: string | null;
  room: string;
  weekday: number;
  periodId: string;
}

const api = useApi();
const auth = useAuthStore();
const DAYS = [
  { title: 'Monday', value: 1 },
  { title: 'Tuesday', value: 2 },
  { title: 'Wednesday', value: 3 },
  { title: 'Thursday', value: 4 },
  { title: 'Friday', value: 5 },
  { title: 'Saturday', value: 6 },
];
const roleItems = ROLE_ITEMS;

const terms = ref<any[]>([]);
const classes = ref<any[]>([]);
const areas = ref<any[]>([]);
const teachers = ref<any[]>([]);
const periods = ref<any[]>([]);
const grid = ref<any | null>(null);
const termId = ref<string | null>(null);
const mode = ref<'class' | 'teacher'>('class');
const classId = ref<string | null>(null);
const teacherId = ref<string | null>(null);
const error = ref('');
const info = ref('');
const loading = ref(false);

const canEdit = computed(() => auth.can('timetable.edit'));
const termItems = computed(() => terms.value.map((t) => ({ title: `${t.name}${t.isCurrent ? ' (current)' : ''}`, value: t.id })));
const classItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));
const areaItems = computed(() => areas.value.map((a) => ({ title: a.name, value: a.id })));
const teacherItems = computed(() => teachers.value.map((t) => ({ title: t.name, value: t.id })));
const selectionReady = computed(() => (mode.value === 'class' ? !!classId.value : !!teacherId.value));
const termName = computed(() => terms.value.find((t) => t.id === termId.value)?.name ?? '');
const subjectName = computed(() => (mode.value === 'class' ? classes.value.find((c) => c.id === classId.value)?.name : teachers.value.find((t) => t.id === teacherId.value)?.name) ?? '');
const maxRows = computed(() => Math.max(0, ...(grid.value?.days ?? []).map((d: any) => d.periods.length)));
const sortedPeriods = computed(() =>
  [...periods.value].sort((a, b) => a.weekday - b.weekday || String(a.startTime).localeCompare(String(b.startTime))),
);

function dayName(weekday: number) {
  return DAYS.find((d) => d.value === weekday)?.title ?? '';
}

// The line under a lesson: the teacher when the grid is for a class, the class when it is for a teacher.
function who(p: any) {
  if (!p.cell) return '';
  return mode.value === 'class' ? p.cell.teacher || 'No teacher' : p.cell.className;
}

// Only the scope the page is showing: one class or one teacher.
function scopeQuery() {
  return {
    termId: termId.value ?? undefined,
    classId: mode.value === 'class' ? classId.value ?? undefined : undefined,
    teacherId: mode.value === 'teacher' ? teacherId.value ?? undefined : undefined,
  };
}

async function loadTerm() {
  if (!termId.value) return;
  error.value = '';
  try {
    periods.value = await api<any[]>('/timetable/periods', { query: { termId: termId.value } });
  } catch (e) {
    error.value = errorMessage(e);
  }
  await loadGrid();
}

async function loadGrid() {
  grid.value = null;
  if (!termId.value || !selectionReady.value) return;
  loading.value = true;
  try {
    grid.value = await api<any>('/timetable/grid', { query: scopeQuery() });
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}

// The grid cell for a weekday and row (row 0 is the first period of that day).
function cellAt(day: any, row: number) {
  return day.periods[row] ?? null;
}

// ---- lesson dialog ----

const lessonDialog = ref(false);
const lessonBusy = ref(false);
const lessonError = ref('');
const editingSlotId = ref<string | null>(null);
const lesson = reactive<LessonForm>({ classId: '', learningAreaId: '', teacherId: null, room: '', weekday: 1, periodId: '' });
const periodChoices = computed(() =>
  periods.value
    .filter((p) => p.weekday === lesson.weekday)
    .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)))
    .map((p) => ({ title: `${p.name} · ${p.startTime}–${p.endTime}`, value: p.id })),
);

// When the day changes, a period from the other day no longer fits.
watch(
  () => lesson.weekday,
  () => {
    if (!periodChoices.value.some((c) => c.value === lesson.periodId)) lesson.periodId = '';
  },
);

function openNew(weekday = 1, periodId = '') {
  editingSlotId.value = null;
  Object.assign(lesson, {
    classId: mode.value === 'class' ? classId.value ?? '' : '',
    learningAreaId: '',
    teacherId: mode.value === 'teacher' ? teacherId.value : null,
    room: '',
    weekday,
    periodId,
  });
  lessonError.value = '';
  lessonDialog.value = true;
}

function openCell(day: any, p: any) {
  if (!canEdit.value) return;
  if (!p.cell) return openNew(day.weekday, p.periodId);
  editingSlotId.value = p.cell.slotId;
  Object.assign(lesson, {
    classId: p.cell.classId,
    learningAreaId: p.cell.learningAreaId,
    teacherId: p.cell.teacherId,
    room: p.cell.room ?? '',
    weekday: day.weekday,
    periodId: p.periodId,
  });
  lessonError.value = '';
  lessonDialog.value = true;
}

async function saveLesson() {
  lessonError.value = '';
  lessonBusy.value = true;
  const body = {
    classId: lesson.classId,
    learningAreaId: lesson.learningAreaId,
    teacherId: lesson.teacherId || null,
    room: lesson.room.trim() || null,
    weekday: lesson.weekday,
    periodId: lesson.periodId,
  };
  try {
    if (editingSlotId.value) {
      await api(`/timetable/slots/${editingSlotId.value}`, { method: 'PATCH', body });
    } else {
      await api('/timetable/slots', { method: 'POST', body: { termId: termId.value, ...body } });
    }
    lessonDialog.value = false;
    info.value = 'Lesson saved.';
    await loadGrid();
  } catch (e) {
    lessonError.value = errorMessage(e);
  } finally {
    lessonBusy.value = false;
  }
}

async function removeLesson() {
  if (!editingSlotId.value) return;
  lessonError.value = '';
  lessonBusy.value = true;
  try {
    await api(`/timetable/slots/${editingSlotId.value}`, { method: 'DELETE' });
    lessonDialog.value = false;
    info.value = 'Lesson removed.';
    await loadGrid();
  } catch (e) {
    lessonError.value = errorMessage(e);
  } finally {
    lessonBusy.value = false;
  }
}

// ---- periods dialog ----

const periodDialog = ref(false);
const periodBusy = ref(false);
const periodError = ref('');
const newPeriod = reactive({ weekday: 1, name: '', startTime: '08:00', endTime: '08:40' });

async function addPeriod() {
  periodError.value = '';
  periodBusy.value = true;
  try {
    await api('/timetable/periods', {
      method: 'POST',
      body: { termId: termId.value, weekday: newPeriod.weekday, name: newPeriod.name.trim(), startTime: newPeriod.startTime, endTime: newPeriod.endTime },
    });
    newPeriod.name = '';
    periods.value = await api<any[]>('/timetable/periods', { query: { termId: termId.value } });
    await loadGrid();
  } catch (e) {
    periodError.value = errorMessage(e);
  } finally {
    periodBusy.value = false;
  }
}

async function removePeriod(p: any) {
  periodError.value = '';
  try {
    await api(`/timetable/periods/${p.id}`, { method: 'DELETE' });
    periods.value = await api<any[]>('/timetable/periods', { query: { termId: termId.value } });
    await loadGrid();
  } catch (e) {
    periodError.value = errorMessage(e);
  }
}

// ---- print, share, save ----

async function printWeek() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/timetable/print', { token: auth.token, responseType: 'blob', query: scopeQuery() });
    downloadBlob(blob, `timetable-${subjectName.value.replace(/\W+/g, '-') || 'week'}.pdf`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function saveCsv() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/timetable/export.csv', { token: auth.token, responseType: 'blob', query: { termId: termId.value ?? undefined } });
    downloadBlob(blob, 'timetable.csv');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

const shareDialog = ref(false);
const shareBusy = ref(false);
const shareError = ref('');
const share = reactive({ toRoles: [] as string[], title: '' });

async function sendShare() {
  shareError.value = '';
  shareBusy.value = true;
  try {
    await api('/timetable/share', {
      method: 'POST',
      body: { ...scopeQuery(), toRoles: share.toRoles, title: share.title.trim() },
    });
    shareDialog.value = false;
    share.toRoles = [];
    share.title = '';
    info.value = 'Shared to the inbox of those roles.';
  } catch (e) {
    shareError.value = errorMessage(e);
  } finally {
    shareBusy.value = false;
  }
}

watch(termId, loadTerm);
watch([mode, classId, teacherId], loadGrid);

onMounted(async () => {
  if (!auth.can('timetable.view')) return;
  try {
    const [t, c, a, tc] = await Promise.all([
      api<any[]>('/school/terms'),
      api<any[]>('/school/classes'),
      api<any[]>('/school/learning-areas'),
      api<any[]>('/timetable/teachers'),
    ]);
    terms.value = t;
    classes.value = c;
    areas.value = a;
    teachers.value = tc;
    termId.value = t.find((x: any) => x.isCurrent)?.id ?? t[0]?.id ?? null;
  } catch (e) {
    error.value = errorMessage(e);
  }
});
</script>

<template>
  <Gate perm="timetable.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Timetable</h1>
      <v-btn v-if="canEdit" variant="outlined" prepend-icon="mdi-clock-plus-outline" @click="periodDialog = true">Periods</v-btn>
      <v-btn v-if="canEdit && selectionReady" color="primary" prepend-icon="mdi-plus" @click="openNew()">Add lesson</v-btn>
      <v-btn v-if="auth.can('timetable.print') && selectionReady" variant="outlined" prepend-icon="mdi-file-pdf-box" :disabled="!grid" @click="printWeek">
        Print
      </v-btn>
      <v-btn v-if="auth.can('timetable.share') && selectionReady" variant="outlined" prepend-icon="mdi-share-variant" @click="shareDialog = true">
        Share
      </v-btn>
      <v-btn v-if="auth.can('timetable.save')" variant="outlined" prepend-icon="mdi-content-save" @click="saveCsv">Save CSV</v-btn>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3" closable @click:close="info = ''">{{ info }}</v-alert>

    <v-card class="pa-4 mb-4">
      <div class="d-flex flex-wrap ga-3 align-center">
        <v-select v-model="termId" :items="termItems" label="Term" hide-details style="min-width: 200px" />
        <v-btn-toggle v-model="mode" mandatory variant="outlined" density="comfortable" divided>
          <v-btn value="class">By class</v-btn>
          <v-btn value="teacher">By teacher</v-btn>
        </v-btn-toggle>
        <v-select v-if="mode === 'class'" v-model="classId" :items="classItems" label="Class" clearable hide-details style="min-width: 180px" />
        <v-select v-else v-model="teacherId" :items="teacherItems" label="Teacher" clearable hide-details style="min-width: 220px" />
      </div>
    </v-card>

    <v-card v-if="!selectionReady" class="pa-6 text-center text-medium-emphasis">
      Choose a {{ mode === 'class' ? 'class' : 'teacher' }} to see the week.
    </v-card>

    <v-card v-else-if="loading && !grid" class="pa-6 text-center text-medium-emphasis">Loading the week…</v-card>

    <template v-else-if="grid">
      <v-card v-if="!grid.days.length" class="pa-6 text-center text-medium-emphasis">
        No periods are set for {{ termName }} yet.
        <div v-if="canEdit" class="mt-3">
          <v-btn variant="outlined" prepend-icon="mdi-clock-plus-outline" @click="periodDialog = true">Set up the periods</v-btn>
        </div>
      </v-card>

      <!-- Wide screens: days across, periods down. -->
      <v-card v-else class="d-none d-md-block">
        <v-card-title class="text-subtitle-1">{{ subjectName }} · {{ termName }}</v-card-title>
        <v-table density="compact">
          <thead>
            <tr>
              <th v-for="day in grid.days" :key="day.weekday">{{ day.label }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in maxRows" :key="row">
              <td v-for="day in grid.days" :key="day.weekday" style="vertical-align: top; min-width: 150px">
                <div
                  v-if="cellAt(day, row - 1)"
                  class="pa-2 rounded border"
                  :style="canEdit ? 'cursor: pointer' : ''"
                  @click="openCell(day, cellAt(day, row - 1))"
                >
                  <div class="text-caption text-medium-emphasis">{{ cellAt(day, row - 1).name }} · {{ cellAt(day, row - 1).startTime }}–{{ cellAt(day, row - 1).endTime }}</div>
                  <template v-if="cellAt(day, row - 1).cell">
                    <div class="font-weight-medium">{{ cellAt(day, row - 1).cell.subject }}</div>
                    <div class="text-body-2">{{ who(cellAt(day, row - 1)) }}</div>
                    <div v-if="cellAt(day, row - 1).cell.room" class="text-caption">Room {{ cellAt(day, row - 1).cell.room }}</div>
                  </template>
                  <div v-else class="text-medium-emphasis">Free</div>
                </div>
              </td>
            </tr>
          </tbody>
        </v-table>
      </v-card>

      <!-- Phones: one card per day, so nothing needs sideways scrolling. -->
      <div class="d-md-none">
        <v-card v-for="day in grid.days" :key="day.weekday" class="mb-3">
          <v-card-title class="text-subtitle-1">{{ day.label }}</v-card-title>
          <v-card-text class="pt-0">
            <div v-for="p in day.periods" :key="p.periodId" class="pa-3 mb-2 rounded border" :style="canEdit ? 'cursor: pointer' : ''" @click="openCell(day, p)">
              <div class="text-caption text-medium-emphasis">{{ p.name }} · {{ p.startTime }}–{{ p.endTime }}</div>
              <template v-if="p.cell">
                <div class="font-weight-medium">{{ p.cell.subject }}</div>
                <div class="text-body-2">{{ who(p) }}</div>
                <div v-if="p.cell.room" class="text-caption">Room {{ p.cell.room }}</div>
              </template>
              <div v-else class="text-medium-emphasis">Free</div>
            </div>
          </v-card-text>
        </v-card>
      </div>
    </template>

    <!-- Add or change a lesson. The server answers a clash with the name of the lesson it clashes with. -->
    <v-dialog v-model="lessonDialog" max-width="560">
      <v-card class="pa-4">
        <div class="text-h6 mb-3">{{ editingSlotId ? 'Change lesson' : 'Add lesson' }}</div>
        <v-alert v-if="lessonError" type="error" variant="tonal" class="mb-3">{{ lessonError }}</v-alert>
        <v-row dense>
          <v-col cols="12" sm="6"><v-select v-model="lesson.classId" :items="classItems" label="Class" /></v-col>
          <v-col cols="12" sm="6"><v-select v-model="lesson.learningAreaId" :items="areaItems" label="Subject" /></v-col>
          <v-col cols="12" sm="6"><v-select v-model="lesson.teacherId" :items="teacherItems" label="Teacher" clearable /></v-col>
          <v-col cols="12" sm="6"><v-text-field v-model="lesson.room" label="Room (optional)" /></v-col>
          <v-col cols="12" sm="6"><v-select v-model="lesson.weekday" :items="DAYS" label="Day" /></v-col>
          <v-col cols="12" sm="6"><v-select v-model="lesson.periodId" :items="periodChoices" label="Period" /></v-col>
        </v-row>
        <div class="d-flex flex-wrap align-center ga-2 mt-2">
          <v-btn v-if="editingSlotId" color="error" variant="text" :loading="lessonBusy" @click="removeLesson">Remove</v-btn>
          <v-spacer />
          <v-btn variant="text" @click="lessonDialog = false">Cancel</v-btn>
          <v-btn
            color="primary"
            :loading="lessonBusy"
            :disabled="!lesson.classId || !lesson.learningAreaId || !lesson.periodId"
            @click="saveLesson"
          >
            Save
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Periods of the term. A period cannot overlap another on the same day. -->
    <v-dialog v-model="periodDialog" max-width="560">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">Periods · {{ termName }}</div>
        <p class="text-body-2 text-medium-emphasis mb-3">A period cannot overlap another on the same day.</p>
        <v-alert v-if="periodError" type="error" variant="tonal" class="mb-3">{{ periodError }}</v-alert>
        <v-list v-if="sortedPeriods.length" density="compact" class="mb-2">
          <v-list-item
            v-for="p in sortedPeriods"
            :key="p.id"
            :title="`${dayName(p.weekday)} · ${p.name}`"
            :subtitle="`${p.startTime}–${p.endTime}`"
          >
            <template v-if="canEdit" #append>
              <v-btn icon="mdi-delete-outline" variant="text" size="small" aria-label="Remove period" @click="removePeriod(p)" />
            </template>
          </v-list-item>
        </v-list>
        <p v-else class="text-medium-emphasis mb-2">No periods yet.</p>
        <template v-if="canEdit">
          <v-divider class="my-3" />
          <v-row dense>
            <v-col cols="12" sm="4"><v-select v-model="newPeriod.weekday" :items="DAYS" label="Day" /></v-col>
            <v-col cols="12" sm="8"><v-text-field v-model="newPeriod.name" label="Name, for example P1" /></v-col>
            <v-col cols="6"><v-text-field v-model="newPeriod.startTime" type="time" label="Starts" /></v-col>
            <v-col cols="6"><v-text-field v-model="newPeriod.endTime" type="time" label="Ends" /></v-col>
          </v-row>
          <div class="d-flex justify-end mt-2">
            <v-btn color="primary" :loading="periodBusy" :disabled="!newPeriod.name.trim()" @click="addPeriod">Add period</v-btn>
          </div>
        </template>
        <div class="d-flex justify-end mt-3">
          <v-btn variant="text" @click="periodDialog = false">Close</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Share the week to other roles. They see it in their inbox. -->
    <v-dialog v-model="shareDialog" max-width="520">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">Share this timetable</div>
        <p class="text-body-2 text-medium-emphasis mb-3">Recipients see it in their inbox. They do not get access to this page.</p>
        <v-alert v-if="shareError" type="error" variant="tonal" class="mb-3">{{ shareError }}</v-alert>
        <v-select v-model="share.toRoles" :items="roleItems" label="Share with" multiple chips closable-chips />
        <v-text-field v-model="share.title" label="Title" />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="shareBusy" :disabled="!share.toRoles.length || share.title.trim().length < 3" @click="sendShare">Share</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
