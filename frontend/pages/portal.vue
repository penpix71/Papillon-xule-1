<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const children = ref<any[]>([]);
const selectedId = ref<string | null>(null);
const detail = ref<any | null>(null);
const error = ref('');
const info = ref('');
const loading = ref(false);

// Staff who can link parent accounts to learners.
const canLink = computed(() => auth.can('learners.edit'));
const linkDialog = ref(false);
const learners = ref<any[]>([]);
const accounts = ref<any[]>([]);
const linkLearnerId = ref<string | null>(null);
const linkUserId = ref<string | null>(null);
const links = ref<any[]>([]);
const busy = ref(false);
const learnerItems = computed(() => learners.value.map((l) => ({ title: `${l.lastName} ${l.firstName} (${l.admissionNo})`, value: l.id })));
const parentItems = computed(() =>
  accounts.value
    .filter((u) => (u.roles ?? []).includes('parent') && u.status === 'active')
    .map((u) => ({ title: `${u.fullName} · ${u.email}`, value: u.id })),
);

function pct(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : `${v}%`;
}

async function open(id: string) {
  error.value = '';
  selectedId.value = id;
  detail.value = null;
  loading.value = true;
  try {
    detail.value = await api(`/portal/learners/${id}`);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    loading.value = false;
  }
}

async function loadChildren() {
  error.value = '';
  try {
    children.value = await api('/portal/learners');
    if (children.value.length) await open(children.value[0].id);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function openLinks() {
  error.value = '';
  info.value = '';
  linkLearnerId.value = null;
  linkUserId.value = null;
  links.value = [];
  linkDialog.value = true;
  try {
    const [pupils, users] = await Promise.all([
      api<any>('/learners', { query: { pageSize: 200 } }),
      auth.can('users.view') ? api<any[]>('/users') : Promise.resolve([]),
    ]);
    learners.value = pupils.items;
    accounts.value = users;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadLinks() {
  links.value = [];
  if (!linkLearnerId.value) return;
  try {
    links.value = await api('/portal/links', { query: { learnerId: linkLearnerId.value } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function linkParent() {
  error.value = '';
  busy.value = true;
  try {
    await api('/portal/links', { method: 'POST', body: { userId: linkUserId.value, learnerId: linkLearnerId.value } });
    linkUserId.value = null;
    info.value = 'The parent account is now linked to this learner.';
    await loadLinks();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function unlinkParent(link: any) {
  error.value = '';
  try {
    await api(`/portal/links/${link.id}`, { method: 'DELETE' });
    info.value = `Removed ${link.fullName || 'the parent'} from this learner.`;
    await loadLinks();
  } catch (e) {
    error.value = errorMessage(e);
  }
}

watch(linkLearnerId, loadLinks);

onMounted(async () => {
  if (!auth.can('portal.view')) return;
  await loadChildren();
});
</script>

<template>
  <Gate perm="portal.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Parent portal</h1>
      <v-btn v-if="canLink" variant="tonal" prepend-icon="mdi-account-link" @click="openLinks">Link parents</v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <v-card v-if="!children.length" class="pa-4">
      <div class="text-body-1">No learners are linked to your account yet.</div>
      <div class="text-body-2 text-medium-emphasis mt-1">The school links your account to your children. Contact the school office if a child is missing.</div>
    </v-card>

    <v-row v-else dense>
      <v-col cols="12" md="4">
        <v-card>
          <v-list density="compact" nav>
            <v-list-item
              v-for="c in children"
              :key="c.id"
              :active="c.id === selectedId"
              :title="`${c.firstName} ${c.lastName}`"
              :subtitle="`${c.admissionNo} · ${c.className ?? 'No class yet'}`"
              @click="open(c.id)"
            />
          </v-list>
        </v-card>
      </v-col>

      <v-col cols="12" md="8">
        <v-progress-linear v-if="loading" indeterminate class="mb-3" />
        <template v-if="detail">
          <v-card class="mb-3 pa-4">
            <div class="text-h6">{{ detail.learner.firstName }} {{ detail.learner.lastName }}</div>
            <div class="text-body-2 text-medium-emphasis">
              {{ detail.learner.admissionNo }} · {{ detail.learner.className ?? 'No class yet' }} · {{ detail.learner.boarding ? 'Boarding' : 'Day' }}
            </div>
          </v-card>

          <v-card v-if="detail.attendance" class="mb-3">
            <v-card-title class="text-subtitle-1">Attendance{{ detail.term ? `, ${detail.term.name}` : '' }}</v-card-title>
            <v-card-subtitle>
              Rate {{ pct(detail.attendance.rate) }}. Present {{ detail.attendance.present }}, late {{ detail.attendance.late }},
              absent {{ detail.attendance.absent }}, excused {{ detail.attendance.excused }}.
            </v-card-subtitle>
            <v-card-text v-if="detail.attendance.days.some((d: any) => d.status === 'absent')">
              <div class="text-caption text-medium-emphasis mb-1">Absent on</div>
              <v-chip
                v-for="d in detail.attendance.days.filter((x: any) => x.status === 'absent')"
                :key="d.onDate"
                size="small"
                color="error"
                variant="tonal"
                class="mr-1 mb-1"
              >
                {{ shortDate(d.onDate) }}
              </v-chip>
            </v-card-text>
          </v-card>

          <v-card v-for="r in detail.results" :key="r.termName + (r.overallPercent ?? 'held')" class="mb-3">
            <v-card-title class="text-subtitle-1">Results, {{ r.termName }}</v-card-title>
            <v-card-subtitle v-if="r.resultsHeld">Held while printing is paused.</v-card-subtitle>
            <template v-else>
              <v-card-subtitle>
                Overall {{ pct(r.overallPercent) }}, grade {{ r.overallGrade }}, position {{ r.position }} of {{ r.outOf }}
              </v-card-subtitle>
              <v-table density="compact" class="text-body-2">
                <thead>
                  <tr>
                    <th>Learning area</th>
                    <th class="text-right">%</th>
                    <th class="text-right">Grade</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="l in r.lines" :key="l.code">
                    <td>{{ l.name }}</td>
                    <td class="text-right">{{ pct(l.percent) }}</td>
                    <td class="text-right">{{ l.grade }}</td>
                  </tr>
                </tbody>
              </v-table>
              <v-card-text v-if="r.classTeacherRemark || r.headRemark" class="text-body-2">
                <div v-if="r.classTeacherRemark"><strong>Class teacher:</strong> {{ r.classTeacherRemark }}</div>
                <div v-if="r.headRemark"><strong>Head teacher:</strong> {{ r.headRemark }}</div>
              </v-card-text>
            </template>
          </v-card>
          <v-card v-if="detail.results.length === 0" class="mb-3 pa-4 text-body-2 text-medium-emphasis">No approved results yet.</v-card>

          <v-card class="mb-3">
            <v-card-title class="text-subtitle-1">Fees</v-card-title>
            <v-card-subtitle v-if="detail.frozen">Balances are held while printing is paused.</v-card-subtitle>
            <v-table v-if="detail.invoices.length" density="compact" class="text-body-2">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th class="text-right">Due</th>
                  <th class="text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="i in detail.invoices" :key="i.invoiceNo">
                  <td>{{ i.invoiceNo }}<div class="text-caption text-medium-emphasis">{{ i.termName }}</div></td>
                  <td class="text-right">{{ ugx(i.amountDue) }}</td>
                  <td class="text-right">{{ i.balanceHeld ? 'Held' : ugx(i.balance) }}</td>
                </tr>
              </tbody>
            </v-table>
            <v-card-text v-else class="text-body-2 text-medium-emphasis">No invoices yet.</v-card-text>
            <v-card-title v-if="detail.payments.length" class="text-subtitle-2 pt-2">Payments</v-card-title>
            <v-table v-if="detail.payments.length" density="compact" class="text-body-2">
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th class="text-right">Amount</th>
                  <th class="text-right">Date</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="p in detail.payments" :key="p.receiptNo">
                  <td>{{ p.receiptNo }}<div class="text-caption text-medium-emphasis">{{ p.method.replace('_', ' ') }}</div></td>
                  <td class="text-right">{{ ugx(p.amount) }}</td>
                  <td class="text-right">{{ shortDate(p.paidOn) }}</td>
                </tr>
              </tbody>
            </v-table>
          </v-card>
        </template>
      </v-col>
    </v-row>

    <v-dialog v-model="linkDialog" max-width="560" :fullscreen="$vuetify.display.xs">
      <v-card class="pa-4">
        <div class="text-h6 mb-1">Link parents to learners</div>
        <p class="text-body-2 text-medium-emphasis mb-3">A parent sees only the learners linked to their own account. The account must have the Parent role.</p>
        <v-select v-model="linkLearnerId" :items="learnerItems" label="Learner" hide-details class="mb-3" />
        <template v-if="linkLearnerId">
          <div class="mb-2">
            <div v-for="l in links" :key="l.id" class="d-flex align-center justify-space-between py-1">
              <span class="text-body-2">{{ l.fullName }} <span class="text-medium-emphasis">{{ l.email }}</span></span>
              <v-btn size="small" variant="text" color="error" @click="unlinkParent(l)">Remove</v-btn>
            </div>
            <div v-if="!links.length" class="text-body-2 text-medium-emphasis">No parent linked yet.</div>
          </div>
          <template v-if="auth.can('users.view')">
            <v-select v-model="linkUserId" :items="parentItems" label="Parent account" hide-details class="mb-2" />
            <div v-if="!parentItems.length" class="text-caption text-medium-emphasis mb-2">
              No active parent accounts. Create one under Users and give it the Parent role.
            </div>
            <div class="d-flex justify-end">
              <v-btn color="primary" :loading="busy" :disabled="!linkUserId" @click="linkParent">Link</v-btn>
            </div>
          </template>
        </template>
        <div class="d-flex justify-end mt-3">
          <v-btn variant="text" @click="linkDialog = false">Done</v-btn>
        </div>
      </v-card>
    </v-dialog>
  </Gate>
</template>
