<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();

const CLASS_LEVELS = ['Nursery', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6'];
const CURRICULA = ['UCE', 'UACE', 'PLE', 'CBC'];
const termOrdinals = [
  { title: 'First term of the year', value: 1 },
  { title: 'Second term of the year', value: 2 },
  { title: 'Third term of the year', value: 3 },
];

const tab = ref('school');
const school = ref<any>(null);
const years = ref<any[]>([]);
const terms = ref<any[]>([]);
const classes = ref<any[]>([]);
const areas = ref<any[]>([]);
const staff = ref<any[]>([]);
const loading = ref(false);
const error = ref('');
const notice = ref('');

const canEdit = computed(() => auth.can('school.edit'));
// Opening and closing years and terms is the head teacher's job (school.close).
const canClose = computed(() => auth.can('school.close'));
const canSeeStaff = computed(() => auth.can('users.view'));
const yearName = (id: string) => years.value.find((y) => y.id === id)?.name ?? '';
const yearItems = computed(() => years.value.map((y) => ({ title: y.name, value: y.id })));
const teacherItems = computed(() => staff.value.filter((u) => u.status === 'active').map((u) => ({ title: u.fullName, value: u.id })));
const teacherName = (id: string | null) => {
  if (!id) return 'Not set';
  if (!canSeeStaff.value) return 'Set';
  return staff.value.find((u) => u.id === id)?.fullName ?? 'Not found';
};
const sortedClasses = computed(() =>
  [...classes.value].sort((a, b) => CLASS_LEVELS.indexOf(a.level) - CLASS_LEVELS.indexOf(b.level) || a.name.localeCompare(b.name)),
);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [s, y, t, c, a] = await Promise.all([
      api<any>('/school'),
      api<any[]>('/school/years'),
      api<any[]>('/school/terms'),
      api<any[]>('/school/classes'),
      api<any[]>('/school/learning-areas'),
    ]);
    school.value = s;
    years.value = y;
    terms.value = t;
    classes.value = c;
    areas.value = a;
    if (canSeeStaff.value) staff.value = await api<any[]>('/users');
    fillSchoolForm();
    fillBands();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}

// School details
const savingSchool = ref(false);
const schoolForm = reactive({ name: '', emisNumber: '', address: '', phone: '', headTeacherName: '', receiptPrefix: '' });

function fillSchoolForm() {
  if (!school.value) return;
  Object.assign(schoolForm, {
    name: school.value.name ?? '',
    emisNumber: school.value.emisNumber ?? '',
    address: school.value.settings?.address ?? '',
    phone: school.value.settings?.phone ?? '',
    headTeacherName: school.value.settings?.headTeacherName ?? '',
    receiptPrefix: school.value.settings?.receiptPrefix ?? '',
  });
}

async function saveSchool() {
  if (schoolForm.name.trim().length < 2) {
    error.value = 'The school name needs at least 2 characters.';
    return;
  }
  savingSchool.value = true;
  error.value = '';
  notice.value = '';
  try {
    const body: Record<string, string> = {
      name: schoolForm.name.trim(),
      emisNumber: schoolForm.emisNumber.trim(),
      address: schoolForm.address.trim(),
      phone: schoolForm.phone.trim(),
      headTeacherName: schoolForm.headTeacherName.trim(),
    };
    if (schoolForm.receiptPrefix.trim()) body.receiptPrefix = schoolForm.receiptPrefix.trim();
    await api('/school', { method: 'PATCH', body });
    notice.value = 'School details saved.';
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    savingSchool.value = false;
  }
}

// Grade bands: a mark gets the grade of the highest band it reaches. The backend requires a band that starts at 0.
type BandRow = { min: string; grade: string; label: string };
const bands = ref<BandRow[]>([]);
const savingBands = ref(false);

function fillBands() {
  bands.value = [...(school.value?.gradeBands ?? [])]
    .sort((a: any, b: any) => b.min - a.min)
    .map((b: any) => ({ min: String(b.min), grade: b.grade, label: b.label }));
}

const bandsProblem = computed(() => {
  if (!bands.value.length) return 'Add at least one grade band.';
  if (bands.value.length > 20) return 'Use at most 20 grade bands.';
  for (const b of bands.value) {
    const min = Number(b.min);
    if (!/^\d+(\.\d+)?$/.test(b.min.trim()) || min > 100) return 'Each band needs a mark from 0 to 100.';
    if (!b.grade.trim() || b.grade.trim().length > 4) return 'Each grade needs a code of up to 4 characters, such as D1.';
    if (!b.label.trim() || b.label.trim().length > 30) return 'Each band needs a label, such as Credit.';
  }
  const mins = bands.value.map((b) => Number(b.min));
  if (new Set(mins).size !== mins.length) return 'Two bands start at the same mark.';
  if (!mins.includes(0)) return 'The lowest band must start at 0.';
  return '';
});

function addBand() {
  bands.value.push({ min: '', grade: '', label: '' });
}

function removeBand(index: number) {
  bands.value.splice(index, 1);
}

async function saveBands() {
  if (bandsProblem.value) {
    error.value = bandsProblem.value;
    return;
  }
  savingBands.value = true;
  error.value = '';
  notice.value = '';
  try {
    await api('/school/grade-bands', {
      method: 'PATCH',
      body: { bands: bands.value.map((b) => ({ min: Number(b.min), grade: b.grade.trim(), label: b.label.trim() })) },
    });
    notice.value = 'Grade bands saved.';
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    savingBands.value = false;
  }
}

// Academic years
const yearDialog = reactive({ open: false, busy: false, error: '', name: '', startsOn: '', endsOn: '' });
const yearProblem = computed(() => {
  if (yearDialog.name.trim().length < 4) return 'Enter the year, such as 2027 or 2026/2027.';
  if (!yearDialog.startsOn || !yearDialog.endsOn) return 'Choose the start and end dates.';
  if (yearDialog.endsOn < yearDialog.startsOn) return 'The end date comes before the start date.';
  return '';
});

function openYear() {
  Object.assign(yearDialog, { open: true, busy: false, error: '', name: '', startsOn: '', endsOn: '' });
}

async function saveYear() {
  if (yearProblem.value) {
    yearDialog.error = yearProblem.value;
    return;
  }
  yearDialog.busy = true;
  yearDialog.error = '';
  try {
    await api('/school/years', {
      method: 'POST',
      body: { name: yearDialog.name.trim(), startsOn: yearDialog.startsOn, endsOn: yearDialog.endsOn },
    });
    notice.value = `The ${yearDialog.name.trim()} year is added.`;
    yearDialog.open = false;
    await load();
  } catch (e) {
    yearDialog.error = errorMessage(e);
  } finally {
    yearDialog.busy = false;
  }
}

// Terms
const termDialog = reactive({ open: false, busy: false, error: '', yearId: '', name: '', ordinal: 1, startsOn: '', endsOn: '' });
const termProblem = computed(() => {
  if (!termDialog.yearId) return 'Choose the year this term belongs to.';
  if (termDialog.name.trim().length < 3) return 'Enter the term name, such as Term 1.';
  if (!termDialog.startsOn || !termDialog.endsOn) return 'Choose the start and end dates.';
  if (termDialog.endsOn < termDialog.startsOn) return 'The end date comes before the start date.';
  return '';
});

function openTerm() {
  Object.assign(termDialog, {
    open: true,
    busy: false,
    error: '',
    yearId: years.value[0]?.id ?? '',
    name: '',
    ordinal: 1,
    startsOn: '',
    endsOn: '',
  });
}

async function saveTerm() {
  if (termProblem.value) {
    termDialog.error = termProblem.value;
    return;
  }
  termDialog.busy = true;
  termDialog.error = '';
  try {
    await api('/school/terms', {
      method: 'POST',
      body: {
        yearId: termDialog.yearId,
        name: termDialog.name.trim(),
        ordinal: termDialog.ordinal,
        startsOn: termDialog.startsOn,
        endsOn: termDialog.endsOn,
      },
    });
    notice.value = `${termDialog.name.trim()} is added.`;
    termDialog.open = false;
    await load();
  } catch (e) {
    termDialog.error = errorMessage(e);
  } finally {
    termDialog.busy = false;
  }
}

async function makeCurrent(t: any) {
  error.value = '';
  notice.value = '';
  try {
    await api(`/school/terms/${t.id}/make-current`, { method: 'POST' });
    notice.value = `${t.name} is now the current term. Attendance, marks and fees use it by default.`;
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

// Classes
const classDialog = reactive({
  open: false,
  busy: false,
  error: '',
  mode: 'create' as 'create' | 'edit',
  id: '',
  level: 'S1',
  stream: '',
  name: '',
  classTeacherId: null as string | null,
});
const classProblem = computed(() => (classDialog.name.trim().length < 2 ? 'Enter the class name, such as S1 East.' : ''));

function openClass() {
  Object.assign(classDialog, { open: true, busy: false, error: '', mode: 'create', id: '', level: 'S1', stream: '', name: '', classTeacherId: null });
}

function openClassEdit(c: any) {
  Object.assign(classDialog, {
    open: true,
    busy: false,
    error: '',
    mode: 'edit',
    id: c.id,
    level: c.level,
    stream: c.stream ?? '',
    name: c.name,
    classTeacherId: c.classTeacherId ?? null,
  });
}

async function saveClass() {
  if (classProblem.value) {
    classDialog.error = classProblem.value;
    return;
  }
  classDialog.busy = true;
  classDialog.error = '';
  try {
    const name = classDialog.name.trim();
    if (classDialog.mode === 'create') {
      await api('/school/classes', {
        method: 'POST',
        body: {
          level: classDialog.level,
          stream: classDialog.stream.trim() || undefined,
          name,
          classTeacherId: classDialog.classTeacherId || undefined,
        },
      });
      notice.value = `${name} is added.`;
    } else {
      await api(`/school/classes/${classDialog.id}`, {
        method: 'PATCH',
        body: {
          name,
          level: classDialog.level,
          stream: classDialog.stream.trim(),
          classTeacherId: classDialog.classTeacherId,
        },
      });
      notice.value = `${name} is updated.`;
    }
    classDialog.open = false;
    await load();
  } catch (e) {
    classDialog.error = errorMessage(e);
  } finally {
    classDialog.busy = false;
  }
}

// Learning areas
const areaDialog = reactive({
  open: false,
  busy: false,
  error: '',
  mode: 'create' as 'create' | 'edit',
  id: '',
  code: '',
  name: '',
  department: '',
  curriculum: 'UCE',
  levels: [] as string[],
});
const areaProblem = computed(() => {
  if (areaDialog.code.trim().length < 2) return 'Enter a short code, such as ENG.';
  if (areaDialog.name.trim().length < 2) return 'Enter the subject name.';
  return '';
});

function openArea() {
  Object.assign(areaDialog, { open: true, busy: false, error: '', mode: 'create', id: '', code: '', name: '', department: '', curriculum: 'UCE', levels: [] });
}

function openAreaEdit(a: any) {
  Object.assign(areaDialog, {
    open: true,
    busy: false,
    error: '',
    mode: 'edit',
    id: a.id,
    code: a.code,
    name: a.name,
    department: a.department ?? '',
    curriculum: a.curriculum,
    levels: [...(a.levels ?? [])],
  });
}

async function saveArea() {
  if (areaProblem.value) {
    areaDialog.error = areaProblem.value;
    return;
  }
  areaDialog.busy = true;
  areaDialog.error = '';
  try {
    const body = {
      code: areaDialog.code.trim().toUpperCase(),
      name: areaDialog.name.trim(),
      department: areaDialog.department.trim(),
      curriculum: areaDialog.curriculum,
    };
    if (areaDialog.mode === 'create') {
      await api('/school/learning-areas', {
        method: 'POST',
        body: { ...body, department: body.department || undefined, levels: areaDialog.levels.length ? areaDialog.levels : undefined },
      });
      notice.value = `${areaDialog.name.trim()} is added.`;
    } else {
      await api(`/school/learning-areas/${areaDialog.id}`, {
        method: 'PATCH',
        body: { ...body, levels: areaDialog.levels.length ? areaDialog.levels : null },
      });
      notice.value = `${areaDialog.name.trim()} is updated.`;
    }
    areaDialog.open = false;
    await load();
  } catch (e) {
    areaDialog.error = errorMessage(e);
  } finally {
    areaDialog.busy = false;
  }
}

// Years and terms: edit the details, and open or close them.
const yearEdit = reactive({ open: false, busy: false, error: '', id: '', name: '', startsOn: '', endsOn: '' });
const yearEditProblem = computed(() => {
  if (yearEdit.name.trim().length < 4) return 'Enter the year, such as 2027 or 2026/2027.';
  if (!yearEdit.startsOn || !yearEdit.endsOn) return 'Choose the start and end dates.';
  if (yearEdit.endsOn < yearEdit.startsOn) return 'The end date comes before the start date.';
  return '';
});

function openYearEdit(y: any) {
  Object.assign(yearEdit, { open: true, busy: false, error: '', id: y.id, name: y.name, startsOn: y.startsOn, endsOn: y.endsOn });
}

async function saveYearEdit() {
  if (yearEditProblem.value) {
    yearEdit.error = yearEditProblem.value;
    return;
  }
  yearEdit.busy = true;
  yearEdit.error = '';
  try {
    await api(`/school/years/${yearEdit.id}`, {
      method: 'PATCH',
      body: { name: yearEdit.name.trim(), startsOn: yearEdit.startsOn, endsOn: yearEdit.endsOn },
    });
    notice.value = `${yearEdit.name.trim()} is updated.`;
    yearEdit.open = false;
    await load();
  } catch (e) {
    yearEdit.error = errorMessage(e);
  } finally {
    yearEdit.busy = false;
  }
}

const termEdit = reactive({ open: false, busy: false, error: '', id: '', yearName: '', name: '', ordinal: 1, startsOn: '', endsOn: '' });
const termEditProblem = computed(() => {
  if (termEdit.name.trim().length < 3) return 'Enter the term name, such as Term 1.';
  if (!termEdit.startsOn || !termEdit.endsOn) return 'Choose the start and end dates.';
  if (termEdit.endsOn < termEdit.startsOn) return 'The end date comes before the start date.';
  return '';
});

function openTermEdit(t: any) {
  Object.assign(termEdit, {
    open: true,
    busy: false,
    error: '',
    id: t.id,
    yearName: yearName(t.yearId),
    name: t.name,
    ordinal: t.ordinal,
    startsOn: t.startsOn,
    endsOn: t.endsOn,
  });
}

async function saveTermEdit() {
  if (termEditProblem.value) {
    termEdit.error = termEditProblem.value;
    return;
  }
  termEdit.busy = true;
  termEdit.error = '';
  try {
    await api(`/school/terms/${termEdit.id}`, {
      method: 'PATCH',
      body: { name: termEdit.name.trim(), ordinal: termEdit.ordinal, startsOn: termEdit.startsOn, endsOn: termEdit.endsOn },
    });
    notice.value = `${termEdit.name.trim()} is updated.`;
    termEdit.open = false;
    await load();
  } catch (e) {
    termEdit.error = errorMessage(e);
  } finally {
    termEdit.busy = false;
  }
}

async function toggleYear(y: any) {
  const closing = !y.isClosed;
  const message = closing
    ? `Close ${y.name}? Its terms will close too. Attendance and marks in those terms will be locked. Invoices and payments stay open.`
    : `Open ${y.name}? Its terms stay closed until you open each one.`;
  if (!window.confirm(message)) return;
  error.value = '';
  notice.value = '';
  try {
    await api(`/school/years/${y.id}/${closing ? 'close' : 'open'}`, { method: 'POST' });
    notice.value = `${y.name} is ${closing ? 'closed' : 'open'}.`;
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function toggleTerm(t: any) {
  const closing = !t.isClosed;
  const message = closing
    ? `Close ${t.name}? Attendance and marks for it will be locked. Invoices and payments stay open, so arrears can still be cleared.`
    : `Open ${t.name}? Attendance and marks can be changed again.`;
  if (!window.confirm(message)) return;
  error.value = '';
  notice.value = '';
  try {
    await api(`/school/terms/${t.id}/${closing ? 'close' : 'open'}`, { method: 'POST' });
    notice.value = `${t.name} is ${closing ? 'closed' : 'open'}.`;
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

const levelsText = (levels: string[] | null | undefined) => (levels?.length ? levels.join(', ') : 'All levels');

onMounted(() => {
  if (auth.can('school.view')) load();
});
</script>

<template>
  <Gate perm="school.view">
    <div class="mb-5">
      <h1 class="text-h5 mb-1">School setup</h1>
      <div class="text-body-2" style="color: var(--xule-muted)">
        The school's details, academic years and terms, classes, and learning areas. Everything else in the app reads from here.
      </div>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-4" closable @click:close="error = ''">{{ error }}</v-alert>
    <v-alert v-if="notice" type="success" variant="tonal" class="mb-4" closable @click:close="notice = ''">{{ notice }}</v-alert>
    <v-alert v-if="!canEdit" type="info" variant="tonal" class="mb-4">
      You can read the setup but not change it. Ask the head teacher or IT admin.
    </v-alert>

    <v-tabs v-model="tab" color="secondary" class="mb-4" show-arrows>
      <v-tab value="school">School details</v-tab>
      <v-tab value="terms">Years and terms</v-tab>
      <v-tab value="classes">Classes</v-tab>
      <v-tab value="areas">Learning areas</v-tab>
    </v-tabs>

    <v-window v-model="tab">
      <!-- School details -->
      <v-window-item value="school">
        <v-card class="pa-4" style="max-width: 720px">
          <v-text-field v-model="schoolForm.name" label="School name" :disabled="!canEdit" />
          <v-text-field v-model="schoolForm.emisNumber" label="EMIS number" :disabled="!canEdit" />
          <v-text-field v-model="schoolForm.address" label="Address" :disabled="!canEdit" />
          <v-text-field v-model="schoolForm.phone" label="Phone" :disabled="!canEdit" />
          <v-text-field v-model="schoolForm.headTeacherName" label="Head teacher's name" :disabled="!canEdit" />
          <v-text-field
            v-model="schoolForm.receiptPrefix"
            label="Receipt prefix"
            hint="A short code printed on fee receipts, such as PX"
            persistent-hint
            :disabled="!canEdit"
          />
          <div v-if="canEdit" class="d-flex justify-end mt-2">
            <v-btn color="primary" variant="flat" :loading="savingSchool" @click="saveSchool">Save school details</v-btn>
          </div>
        </v-card>

        <v-card class="pa-4 mt-4" style="max-width: 720px">
          <div class="d-flex align-center mb-1">
            <h2 class="text-subtitle-1 font-weight-bold">Grade bands</h2>
            <v-spacer />
            <v-btn v-if="canEdit" variant="text" size="small" class="text-primary" prepend-icon="mdi-plus" @click="addBand">Add band</v-btn>
          </div>
          <div class="text-body-2 mb-3" style="color: var(--xule-muted)">
            A mark gets the grade of the highest band it reaches. Marks from 0 to 100. The lowest band must start at 0.
          </div>
          <v-row v-for="(b, i) in bands" :key="i" dense align="center">
            <v-col cols="3"><v-text-field v-model="b.min" label="From mark" inputmode="numeric" :disabled="!canEdit" /></v-col>
            <v-col cols="3"><v-text-field v-model="b.grade" label="Grade" :disabled="!canEdit" /></v-col>
            <v-col cols="5"><v-text-field v-model="b.label" label="Label" :disabled="!canEdit" /></v-col>
            <v-col cols="1" class="text-right">
              <v-btn
                v-if="canEdit"
                icon="mdi-close"
                variant="text"
                size="small"
                :aria-label="`Remove band from ${b.min || 'no'} mark`"
                @click="removeBand(i)"
              />
            </v-col>
          </v-row>
          <div v-if="!bands.length" class="text-medium-emphasis">No grade bands yet.</div>
          <div v-if="canEdit" class="d-flex justify-end mt-2">
            <v-btn color="primary" variant="flat" :loading="savingBands" @click="saveBands">Save grade bands</v-btn>
          </div>
        </v-card>
      </v-window-item>

      <!-- Years and terms -->
      <v-window-item value="terms">
        <v-card class="pa-4 mb-4">
          <div class="d-flex align-center mb-3">
            <h2 class="text-subtitle-1 font-weight-bold">Academic years</h2>
            <v-spacer />
            <v-btn v-if="canEdit" color="primary" variant="flat" size="small" @click="openYear">Add year</v-btn>
          </div>
          <v-table>
            <thead>
              <tr>
                <th>Year</th>
                <th>Starts</th>
                <th>Ends</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="y in years" :key="y.id">
                <td class="font-weight-medium">{{ y.name }}</td>
                <td>{{ shortDate(y.startsOn) }}</td>
                <td>{{ shortDate(y.endsOn) }}</td>
                <td>
                  <v-chip size="x-small" :color="y.isClosed ? 'grey' : 'success'" variant="tonal">{{ y.isClosed ? 'Closed' : 'Open' }}</v-chip>
                </td>
                <td class="text-right text-no-wrap">
                  <v-btn v-if="canEdit" variant="text" size="small" class="text-primary" @click="openYearEdit(y)">Edit</v-btn>
                  <v-btn v-if="canClose" variant="text" size="small" class="text-primary" @click="toggleYear(y)">
                    {{ y.isClosed ? 'Open year' : 'Close year' }}
                  </v-btn>
                </td>
              </tr>
              <tr v-if="!loading && !years.length">
                <td colspan="5" class="text-medium-emphasis">No years yet. Add the first one.</td>
              </tr>
            </tbody>
          </v-table>
        </v-card>

        <v-card class="pa-4">
          <div class="d-flex align-center mb-3">
            <h2 class="text-subtitle-1 font-weight-bold">Terms</h2>
            <v-spacer />
            <v-btn v-if="canEdit && years.length" color="primary" variant="flat" size="small" @click="openTerm">Add term</v-btn>
          </div>
          <v-table>
            <thead>
              <tr>
                <th>Term</th>
                <th>Year</th>
                <th>Starts</th>
                <th>Ends</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="t in terms" :key="t.id">
                <td>
                  <div class="font-weight-medium">{{ t.name }}</div>
                  <v-chip v-if="t.isCurrent" size="x-small" color="success" variant="tonal">Current term</v-chip>
                </td>
                <td>{{ yearName(t.yearId) }}</td>
                <td>{{ shortDate(t.startsOn) }}</td>
                <td>{{ shortDate(t.endsOn) }}</td>
                <td>
                  <v-chip size="x-small" :color="t.isClosed ? 'grey' : 'success'" variant="tonal">{{ t.isClosed ? 'Closed' : 'Open' }}</v-chip>
                </td>
                <td class="text-right text-no-wrap">
                  <v-btn v-if="canEdit" variant="text" size="small" class="text-primary" @click="openTermEdit(t)">Edit</v-btn>
                  <v-btn v-if="canEdit && !t.isCurrent" variant="text" size="small" class="text-primary" @click="makeCurrent(t)">
                    Make current
                  </v-btn>
                  <v-btn v-if="canClose" variant="text" size="small" class="text-primary" @click="toggleTerm(t)">
                    {{ t.isClosed ? 'Open term' : 'Close term' }}
                  </v-btn>
                </td>
              </tr>
              <tr v-if="!loading && !terms.length">
                <td colspan="6" class="text-medium-emphasis">No terms yet.</td>
              </tr>
            </tbody>
          </v-table>
        </v-card>
      </v-window-item>

      <!-- Classes -->
      <v-window-item value="classes">
        <v-card class="pa-4">
          <div class="d-flex align-center mb-3">
            <h2 class="text-subtitle-1 font-weight-bold">Classes</h2>
            <v-spacer />
            <v-btn v-if="canEdit" color="primary" variant="flat" size="small" @click="openClass">Add class</v-btn>
          </div>
          <v-table>
            <thead>
              <tr>
                <th>Level</th>
                <th>Class</th>
                <th>Stream</th>
                <th>Class teacher</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in sortedClasses" :key="c.id">
                <td>{{ c.level }}</td>
                <td class="font-weight-medium">{{ c.name }}</td>
                <td>{{ c.stream || '—' }}</td>
                <td :class="c.classTeacherId ? '' : 'text-medium-emphasis'">{{ teacherName(c.classTeacherId) }}</td>
                <td class="text-right">
                  <v-btn v-if="canEdit" variant="text" size="small" class="text-primary" @click="openClassEdit(c)">Edit</v-btn>
                </td>
              </tr>
              <tr v-if="!loading && !classes.length">
                <td colspan="5" class="text-medium-emphasis">No classes yet.</td>
              </tr>
            </tbody>
          </v-table>
        </v-card>
      </v-window-item>

      <!-- Learning areas -->
      <v-window-item value="areas">
        <v-card class="pa-4">
          <div class="d-flex align-center mb-3">
            <h2 class="text-subtitle-1 font-weight-bold">Learning areas</h2>
            <v-spacer />
            <v-btn v-if="canEdit" color="primary" variant="flat" size="small" @click="openArea">Add learning area</v-btn>
          </div>
          <v-table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Subject</th>
                <th>Department</th>
                <th>Curriculum</th>
                <th>Levels</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in areas" :key="a.id">
                <td class="font-weight-medium">{{ a.code }}</td>
                <td>{{ a.name }}</td>
                <td>{{ a.department || '—' }}</td>
                <td>{{ a.curriculum }}</td>
                <td>{{ levelsText(a.levels) }}</td>
                <td class="text-right">
                  <v-btn v-if="canEdit" variant="text" size="small" class="text-primary" @click="openAreaEdit(a)">Edit</v-btn>
                </td>
              </tr>
              <tr v-if="!loading && !areas.length">
                <td colspan="6" class="text-medium-emphasis">No learning areas yet.</td>
              </tr>
            </tbody>
          </v-table>
        </v-card>
      </v-window-item>
    </v-window>

    <!-- Edit year -->
    <v-dialog v-model="yearEdit.open" max-width="520">
      <v-card class="pa-4">
        <h2 class="text-h6 mb-1">Edit {{ yearEdit.name }}</h2>
        <div class="text-body-2 mb-4" style="color: var(--xule-muted)">Its terms must still fall inside the dates.</div>
        <v-alert v-if="yearEdit.error" type="error" variant="tonal" class="mb-3">{{ yearEdit.error }}</v-alert>
        <v-text-field v-model="yearEdit.name" label="Year" />
        <v-text-field v-model="yearEdit.startsOn" label="Starts on" type="date" />
        <v-text-field v-model="yearEdit.endsOn" label="Ends on" type="date" />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" class="text-primary" @click="yearEdit.open = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="yearEdit.busy" @click="saveYearEdit">Save year</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Edit term -->
    <v-dialog v-model="termEdit.open" max-width="520">
      <v-card class="pa-4">
        <h2 class="text-h6 mb-1">Edit {{ termEdit.name }}</h2>
        <div class="text-body-2 mb-4" style="color: var(--xule-muted)">{{ termEdit.yearName }}</div>
        <v-alert v-if="termEdit.error" type="error" variant="tonal" class="mb-3">{{ termEdit.error }}</v-alert>
        <v-select v-model="termEdit.ordinal" :items="termOrdinals" label="Position in the year" />
        <v-text-field v-model="termEdit.name" label="Term name" />
        <v-text-field v-model="termEdit.startsOn" label="Starts on" type="date" />
        <v-text-field v-model="termEdit.endsOn" label="Ends on" type="date" />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" class="text-primary" @click="termEdit.open = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="termEdit.busy" @click="saveTermEdit">Save term</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Add year -->
    <v-dialog v-model="yearDialog.open" max-width="520">
      <v-card class="pa-4">
        <h2 class="text-h6 mb-1">Add an academic year</h2>
        <div class="text-body-2 mb-4" style="color: var(--xule-muted)">Terms are added to a year.</div>
        <v-alert v-if="yearDialog.error" type="error" variant="tonal" class="mb-3">{{ yearDialog.error }}</v-alert>
        <v-text-field v-model="yearDialog.name" label="Year" hint="Such as 2027 or 2026/2027" persistent-hint />
        <v-text-field v-model="yearDialog.startsOn" label="Starts on" type="date" />
        <v-text-field v-model="yearDialog.endsOn" label="Ends on" type="date" />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" class="text-primary" @click="yearDialog.open = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="yearDialog.busy" @click="saveYear">Add year</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Add term -->
    <v-dialog v-model="termDialog.open" max-width="520">
      <v-card class="pa-4">
        <h2 class="text-h6 mb-1">Add a term</h2>
        <div class="text-body-2 mb-4" style="color: var(--xule-muted)">A school year usually has three terms.</div>
        <v-alert v-if="termDialog.error" type="error" variant="tonal" class="mb-3">{{ termDialog.error }}</v-alert>
        <v-select v-model="termDialog.yearId" :items="yearItems" label="Academic year" />
        <v-select v-model="termDialog.ordinal" :items="termOrdinals" label="Position in the year" />
        <v-text-field v-model="termDialog.name" label="Term name" hint="Such as Term 1" persistent-hint />
        <v-text-field v-model="termDialog.startsOn" label="Starts on" type="date" />
        <v-text-field v-model="termDialog.endsOn" label="Ends on" type="date" />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" class="text-primary" @click="termDialog.open = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="termDialog.busy" @click="saveTerm">Add term</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Add or edit class -->
    <v-dialog v-model="classDialog.open" max-width="520">
      <v-card class="pa-4">
        <h2 class="text-h6 mb-1">{{ classDialog.mode === 'create' ? 'Add a class' : `Edit ${classDialog.name}` }}</h2>
        <div class="text-body-2 mb-4" style="color: var(--xule-muted)">
          Changing the level moves the class to that level's fee structure from now on. Invoices already made stay as they are.
        </div>
        <v-alert v-if="classDialog.error" type="error" variant="tonal" class="mb-3">{{ classDialog.error }}</v-alert>
        <v-select v-model="classDialog.level" :items="CLASS_LEVELS" label="Level" />
        <v-text-field v-model="classDialog.stream" label="Stream (optional)" hint="Such as A or B" persistent-hint />
        <v-text-field v-model="classDialog.name" label="Class name" hint="Such as S1 East" persistent-hint />
        <v-select
          v-model="classDialog.classTeacherId"
          :items="teacherItems"
          label="Class teacher"
          clearable
          :disabled="!canSeeStaff"
          :hint="canSeeStaff ? '' : 'You need access to people to choose a teacher'"
          persistent-hint
        />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" class="text-primary" @click="classDialog.open = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="classDialog.busy" @click="saveClass">
            {{ classDialog.mode === 'create' ? 'Add class' : 'Save class' }}
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Add learning area -->
    <v-dialog v-model="areaDialog.open" max-width="560">
      <v-card class="pa-4">
        <h2 class="text-h6 mb-1">{{ areaDialog.mode === 'create' ? 'Add a learning area' : `Edit ${areaDialog.name}` }}</h2>
        <div class="text-body-2 mb-4" style="color: var(--xule-muted)">
          A subject taught in the school. Leave the levels empty if every level takes it.
        </div>
        <v-alert v-if="areaDialog.error" type="error" variant="tonal" class="mb-3">{{ areaDialog.error }}</v-alert>
        <v-text-field v-model="areaDialog.code" label="Code" hint="Such as ENG or MTH" persistent-hint />
        <v-text-field v-model="areaDialog.name" label="Subject name" />
        <v-text-field v-model="areaDialog.department" label="Department (optional)" />
        <v-select v-model="areaDialog.curriculum" :items="CURRICULA" label="Curriculum" />
        <v-select
          v-model="areaDialog.levels"
          :items="CLASS_LEVELS"
          label="Levels that take it"
          multiple
          chips
          closable-chips
          clearable
        />
        <div class="d-flex justify-end ga-2 mt-2">
          <v-btn variant="text" class="text-primary" @click="areaDialog.open = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="areaDialog.busy" @click="saveArea">
            {{ areaDialog.mode === 'create' ? 'Add learning area' : 'Save learning area' }}
          </v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
