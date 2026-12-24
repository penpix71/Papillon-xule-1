<script setup lang="ts">
// Sports: teams, their squads, fixtures and results. Texts go to the guardians of active members, once per phone number.
// Adding a member needs edit; texting needs message; the roster PDF needs print; sharing needs share.
const api = useApi();
const auth = useAuthStore();
const billing = useBillingStore();

const tab = ref<'squad' | 'fixtures'>('squad');
const teams = ref<any[]>([]);
const teamId = ref<string | null>(null);
const squad = ref<any[]>([]);
const fixtures = ref<any[]>([]);
const error = ref('');
const info = ref('');
const busy = ref(false);
const roleItems = ROLE_ITEMS;

const team = computed(() => teams.value.find((t) => t.id === teamId.value) ?? null);
const teamItems = computed(() => teams.value.map((t) => ({ title: `${t.name} · ${t.sport} · ${t.memberCount} members`, value: t.id })));
const statusItems = [
  { title: 'Planned', value: 'planned' },
  { title: 'Played', value: 'played' },
  { title: 'Cancelled', value: 'cancelled' },
];

// Team form (add and edit).
const teamDialog = ref(false);
const teamEditing = ref<string | null>(null);
const teamForm = reactive({ name: '', sport: '', coach: '', notes: '' });

// Add a member: search the learners, then pick one.
const memberDialog = ref(false);
const memberSearch = ref('');
const memberChoices = ref<any[]>([]);
const memberForm = reactive({ learnerId: null as string | null, position: '' });

// Fixture form (plan and edit).
const fixtureDialog = ref(false);
const fixtureEditing = ref<string | null>(null);
const fixtureForm = reactive({ opponent: '', venue: '', fixtureOn: '', status: 'planned', ourScore: null as number | null, theirScore: null as number | null });

// Text to the squad's guardians.
const messageDialog = ref(false);
const messageBody = ref('');

const shareDialog = ref(false);
const shareForm = reactive({ toRoles: [] as string[], title: '' });

function daysFromToday(n: number): string {
  const d = new Date(Date.now() + n * 86_400_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function scoreText(f: any) {
  return f.status === 'played' && f.ourScore !== null && f.theirScore !== null ? `${f.ourScore} – ${f.theirScore}` : '—';
}

async function loadTeams() {
  try {
    teams.value = await api<any[]>('/sports/teams');
    if (!teamId.value || !teams.value.some((t) => t.id === teamId.value)) teamId.value = teams.value[0]?.id ?? null;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function loadTeam() {
  error.value = '';
  if (!teamId.value) {
    squad.value = [];
    fixtures.value = [];
    return;
  }
  try {
    const [s, f] = await Promise.all([api<any[]>(`/sports/teams/${teamId.value}/members`), api<any[]>('/sports/fixtures', { query: { teamId: teamId.value } })]);
    squad.value = s;
    fixtures.value = f;
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openNewTeam() {
  teamEditing.value = null;
  Object.assign(teamForm, { name: '', sport: '', coach: '', notes: '' });
  teamDialog.value = true;
}

function openEditTeam() {
  if (!team.value) return;
  teamEditing.value = team.value.id;
  Object.assign(teamForm, { name: team.value.name, sport: team.value.sport, coach: team.value.coach ?? '', notes: team.value.notes ?? '' });
  teamDialog.value = true;
}

async function saveTeam() {
  error.value = '';
  busy.value = true;
  const body = { name: teamForm.name.trim(), sport: teamForm.sport.trim(), coach: teamForm.coach.trim() || undefined, notes: teamForm.notes.trim() || undefined };
  try {
    if (teamEditing.value) await api(`/sports/teams/${teamEditing.value}`, { method: 'PATCH', body });
    else {
      const created = await api<any>('/sports/teams', { method: 'POST', body });
      teamId.value = created.id;
    }
    teamDialog.value = false;
    info.value = 'Team saved.';
    await loadTeams();
    await loadTeam();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

watch(memberSearch, async (text) => {
  if (!text || text.trim().length < 2) return;
  try {
    const res = await api<any>('/learners', { query: { q: text.trim(), pageSize: 20 } });
    memberChoices.value = res.items
      .filter((l: any) => l.status === 'active')
      .map((l: any) => ({ title: `${l.lastName} ${l.firstName} · ${l.admissionNo}`, value: l.id }));
  } catch (e) {
    error.value = errorMessage(e);
  }
});

function openAddMember() {
  memberSearch.value = '';
  memberChoices.value = [];
  Object.assign(memberForm, { learnerId: null, position: '' });
  memberDialog.value = true;
}

async function addMember() {
  error.value = '';
  busy.value = true;
  try {
    await api(`/sports/teams/${teamId.value}/members`, {
      method: 'POST',
      body: { learnerId: memberForm.learnerId, position: memberForm.position.trim() || undefined },
    });
    memberDialog.value = false;
    info.value = 'Added to the squad.';
    await Promise.all([loadTeams(), loadTeam()]);
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function removeMember(m: any) {
  error.value = '';
  try {
    await api(`/sports/teams/${teamId.value}/members/${m.learnerId}`, { method: 'DELETE' });
    info.value = `${m.name} removed from the squad.`;
    await Promise.all([loadTeams(), loadTeam()]);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

function openNewFixture() {
  fixtureEditing.value = null;
  Object.assign(fixtureForm, { opponent: '', venue: '', fixtureOn: daysFromToday(7), status: 'planned', ourScore: null, theirScore: null });
  fixtureDialog.value = true;
}

function openEditFixture(f: any) {
  fixtureEditing.value = f.id;
  Object.assign(fixtureForm, { opponent: f.opponent, venue: f.venue ?? '', fixtureOn: f.fixtureOn, status: f.status, ourScore: f.ourScore, theirScore: f.theirScore });
  fixtureDialog.value = true;
}

async function saveFixture() {
  error.value = '';
  busy.value = true;
  try {
    if (fixtureEditing.value) {
      await api(`/sports/fixtures/${fixtureEditing.value}`, {
        method: 'PATCH',
        body: {
          opponent: fixtureForm.opponent.trim(),
          venue: fixtureForm.venue.trim(),
          fixtureOn: fixtureForm.fixtureOn,
          status: fixtureForm.status,
          // A score left empty is not sent, so the server asks for both scores rather than reading an empty box as 0.
          ourScore: fixtureForm.status === 'played' && fixtureForm.ourScore !== null ? Number(fixtureForm.ourScore) : undefined,
          theirScore: fixtureForm.status === 'played' && fixtureForm.theirScore !== null ? Number(fixtureForm.theirScore) : undefined,
        },
      });
    } else {
      await api(`/sports/teams/${teamId.value}/fixtures`, {
        method: 'POST',
        body: { opponent: fixtureForm.opponent.trim(), venue: fixtureForm.venue.trim() || undefined, fixtureOn: fixtureForm.fixtureOn },
      });
    }
    fixtureDialog.value = false;
    info.value = 'Fixture saved.';
    await loadTeam();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function sendText() {
  error.value = '';
  busy.value = true;
  try {
    const res = await api<any>(`/sports/teams/${teamId.value}/message`, { method: 'POST', body: { body: messageBody.value.trim() } });
    messageDialog.value = false;
    messageBody.value = '';
    info.value = res.message;
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

async function printRoster() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>(`/sports/teams/${teamId.value}/roster.pdf`, { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, `${(team.value?.name ?? 'team').replace(/\s+/g, '-').toLowerCase()}-roster.pdf`);
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function exportFixtures() {
  error.value = '';
  try {
    const blob = await apiRequest<Blob>('/sports/fixtures/export.csv', { token: auth.token, responseType: 'blob' });
    downloadBlob(blob, 'fixtures.csv');
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function shareTeam() {
  error.value = '';
  busy.value = true;
  try {
    await api(`/sports/teams/${teamId.value}/share`, { method: 'POST', body: { toRoles: shareForm.toRoles, title: shareForm.title.trim() } });
    shareDialog.value = false;
    info.value = 'Shared with the chosen roles. It appears in their inbox.';
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

function openShare() {
  Object.assign(shareForm, { toRoles: [], title: `Squad: ${team.value?.name ?? ''}` });
  shareDialog.value = true;
}

watch(teamId, loadTeam);

onMounted(async () => {
  if (!auth.can('sports.view')) return;
  await loadTeams();
  await loadTeam();
});
</script>

<template>
  <Gate perm="sports.view">
    <div class="d-flex flex-wrap align-center ga-2 mb-4">
      <h1 class="text-h5 mr-auto">Sports</h1>
      <v-btn v-if="auth.can('sports.edit')" variant="outlined" prepend-icon="mdi-plus" @click="openNewTeam">New team</v-btn>
    </div>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3" closable @click:close="info = ''">{{ info }}</v-alert>
    <v-alert v-if="billing.frozen" type="info" variant="tonal" class="mb-3">
      Printing and CSV exports are paused until the school's subscription balance is cleared.
    </v-alert>

    <v-card class="mb-4">
      <v-card-text class="d-flex flex-wrap ga-3 align-center">
        <v-select v-model="teamId" :items="teamItems" label="Team" hide-details no-data-text="No teams yet. Create the first team." style="min-width: 240px; flex: 1 1 240px" />
        <v-btn v-if="auth.can('sports.edit') && team" variant="text" prepend-icon="mdi-pencil" @click="openEditTeam">Edit team</v-btn>
        <v-btn v-if="auth.can('sports.message') && team" variant="outlined" prepend-icon="mdi-message-text" @click="messageDialog = true">Text guardians</v-btn>
        <v-btn v-if="auth.can('sports.print') && team" variant="text" prepend-icon="mdi-file-pdf-box" :disabled="billing.frozen" @click="printRoster">Roster</v-btn>
        <v-btn v-if="auth.can('sports.share') && team" variant="text" prepend-icon="mdi-share-variant" @click="openShare">Share</v-btn>
      </v-card-text>
    </v-card>

    <template v-if="team">
      <v-tabs v-model="tab" color="primary" class="mb-2">
        <v-tab value="squad">Squad ({{ squad.length }})</v-tab>
        <v-tab value="fixtures">Fixtures</v-tab>
      </v-tabs>

      <v-card v-if="tab === 'squad'">
        <v-card-text class="d-flex flex-wrap ga-3 align-center">
          <span class="text-body-2 text-medium-emphasis">Coach: {{ team.coach ?? '—' }}</span>
          <v-spacer />
          <v-btn v-if="auth.can('sports.edit')" color="primary" variant="outlined" prepend-icon="mdi-account-plus" @click="openAddMember">Add member</v-btn>
        </v-card-text>
        <v-table>
          <thead>
            <tr>
              <th>Name</th>
              <th class="d-none d-sm-table-cell">Class</th>
              <th>Position</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in squad" :key="m.id">
              <td>
                {{ m.name }}
                <div class="text-caption text-medium-emphasis">{{ m.admissionNo }}</div>
              </td>
              <td class="d-none d-sm-table-cell">{{ m.className || '—' }}</td>
              <td>{{ m.position ?? '—' }}</td>
              <td class="text-right">
                <v-btn v-if="auth.can('sports.edit')" icon="mdi-account-remove" variant="text" size="small" aria-label="Remove from squad" @click="removeMember(m)" />
              </td>
            </tr>
            <tr v-if="!squad.length">
              <td colspan="4" class="text-medium-emphasis">No members yet. Add learners to the squad.</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>

      <v-card v-else>
        <v-card-text class="d-flex flex-wrap ga-3 align-center">
          <v-spacer />
          <v-btn v-if="auth.can('sports.save')" variant="text" prepend-icon="mdi-file-delimited" :disabled="billing.frozen" @click="exportFixtures">CSV</v-btn>
          <v-btn v-if="auth.can('sports.edit')" color="primary" variant="outlined" prepend-icon="mdi-calendar-plus" @click="openNewFixture">Plan fixture</v-btn>
        </v-card-text>
        <v-table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Opponent</th>
              <th class="d-none d-sm-table-cell">Status</th>
              <th>Score</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="f in fixtures" :key="f.id">
              <td>{{ shortDate(f.fixtureOn) }}</td>
              <td>
                {{ f.opponent }}
                <div class="text-caption text-medium-emphasis">{{ f.venue ?? '' }}</div>
              </td>
              <td class="d-none d-sm-table-cell text-capitalize">{{ f.status }}</td>
              <td>{{ scoreText(f) }}</td>
              <td class="text-right">
                <v-btn v-if="auth.can('sports.edit')" variant="text" size="small" @click="openEditFixture(f)">Edit</v-btn>
              </td>
            </tr>
            <tr v-if="!fixtures.length">
              <td colspan="5" class="text-medium-emphasis">No fixtures yet.</td>
            </tr>
          </tbody>
        </v-table>
      </v-card>
    </template>
    <v-card v-else class="pa-4">
      <p class="text-medium-emphasis">Create a team to start its squad and fixtures.</p>
    </v-card>

    <v-dialog v-model="teamDialog" max-width="480">
      <v-card>
        <v-card-title>{{ teamEditing ? 'Edit team' : 'New team' }}</v-card-title>
        <v-card-text>
          <v-text-field v-model="teamForm.name" label="Team name" hint="For example, Football senior boys" persistent-hint />
          <v-text-field v-model="teamForm.sport" label="Sport" />
          <v-text-field v-model="teamForm.coach" label="Coach (optional)" />
          <v-textarea v-model="teamForm.notes" label="Notes (optional)" rows="2" auto-grow />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="teamDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="teamForm.name.trim().length < 2 || teamForm.sport.trim().length < 2" @click="saveTeam">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="memberDialog" max-width="480">
      <v-card>
        <v-card-title>Add to {{ team?.name }}</v-card-title>
        <v-card-text>
          <v-autocomplete
            v-model="memberForm.learnerId"
            v-model:search="memberSearch"
            :items="memberChoices"
            label="Learner"
            hint="Type at least two letters of a name or admission number. Only active learners can join."
            persistent-hint
            no-filter
          />
          <v-text-field v-model="memberForm.position" label="Position (optional)" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="memberDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!memberForm.learnerId" @click="addMember">Add</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="fixtureDialog" max-width="480">
      <v-card>
        <v-card-title>{{ fixtureEditing ? 'Edit fixture' : 'Plan fixture' }}</v-card-title>
        <v-card-text>
          <v-text-field v-model="fixtureForm.opponent" label="Opponent" />
          <v-row dense>
            <v-col cols="6"><v-text-field v-model="fixtureForm.fixtureOn" type="date" label="Date" /></v-col>
            <v-col cols="6"><v-text-field v-model="fixtureForm.venue" label="Venue" /></v-col>
          </v-row>
          <template v-if="fixtureEditing">
            <v-select v-model="fixtureForm.status" :items="statusItems" label="Status" />
            <v-row v-if="fixtureForm.status === 'played'" dense>
              <v-col cols="6"><v-text-field v-model.number="fixtureForm.ourScore" type="number" min="0" label="Our score" /></v-col>
              <v-col cols="6"><v-text-field v-model.number="fixtureForm.theirScore" type="number" min="0" label="Their score" /></v-col>
            </v-row>
          </template>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="fixtureDialog = false">Cancel</v-btn>
          <v-btn
            color="primary"
            :loading="busy"
            :disabled="fixtureForm.opponent.trim().length < 2 || !fixtureForm.fixtureOn || (fixtureEditing && fixtureForm.status === 'played' && (fixtureForm.ourScore === null || fixtureForm.theirScore === null))"
            @click="saveFixture"
          >
            Save
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="messageDialog" max-width="480">
      <v-card>
        <v-card-title>Text the guardians</v-card-title>
        <v-card-text>
          <v-textarea v-model="messageBody" label="Message" counter="480" maxlength="480" rows="3" auto-grow />
          <p class="text-caption text-medium-emphasis">Goes to the guardians of active members who accept texts. Each phone number gets it once.</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="messageDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!messageBody.trim()" @click="sendText">Queue texts</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="shareDialog" max-width="520">
      <v-card>
        <v-card-title>Share squad</v-card-title>
        <v-card-text>
          <v-select v-model="shareForm.toRoles" :items="roleItems" label="Share with" multiple chips closable-chips />
          <v-text-field v-model="shareForm.title" label="Title" />
          <p class="text-caption text-medium-emphasis">The team, its size and the next fixtures go to the chosen roles' inbox.</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="shareDialog = false">Cancel</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!shareForm.toRoles.length || shareForm.title.trim().length < 3" @click="shareTeam">Share</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </Gate>
</template>
