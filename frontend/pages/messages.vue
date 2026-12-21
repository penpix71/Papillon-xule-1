<script setup lang="ts">
const api = useApi();
const auth = useAuthStore();
const tab = ref<'inbox' | 'sent' | 'sms' | 'broadcast' | 'share'>('inbox');
const inbox = ref<any[]>([]);
const sent = ref<any[]>([]);
const classes = ref<any[]>([]);
const error = ref('');
const info = ref('');
const busy = ref(false);

const sms = reactive({ to: '', body: '' });
const broadcast = reactive({ classId: '' as string, body: '' });
const share = reactive({ page: 'learners', recordId: '', toRoles: [] as string[], title: '', body: '' });

const roles = [
  { title: 'Head teacher', value: 'head_teacher' },
  { title: 'DOS', value: 'dos' },
  { title: 'HOD', value: 'hod' },
  { title: 'Class teacher', value: 'class_teacher' },
  { title: 'Teacher', value: 'teacher' },
  { title: 'Bursar', value: 'bursar' },
  { title: 'Registrar', value: 'registrar' },
  { title: 'Nurse', value: 'nurse' },
  { title: 'IT admin', value: 'it_admin' },
];
const pages = ['dashboard', 'learners', 'attendance', 'marks', 'reports', 'fees', 'expenses', 'admissions', 'medical'];
const classItems = computed(() => classes.value.map((c) => ({ title: c.name, value: c.id })));

async function load() {
  error.value = '';
  try {
    inbox.value = await api('/messages/inbox');
    if (auth.can('messages.view')) sent.value = await api('/messages', { query: { limit: 100 } });
  } catch (e) {
    error.value = errorMessage(e);
  }
}

async function run(fn: () => Promise<unknown>, done: string, reset?: () => void) {
  error.value = '';
  info.value = '';
  busy.value = true;
  try {
    await fn();
    info.value = done;
    reset?.();
    await load();
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}

const sendSms = () =>
  run(
    () => api('/messages/sms', { method: 'POST', body: { to: sms.to.trim(), body: sms.body.trim() } }),
    'Text queued. It is sent in the next few minutes.',
    () => Object.assign(sms, { to: '', body: '' }),
  );

const sendBroadcast = () =>
  run(
    () => api(`/messages/class/${broadcast.classId}`, { method: 'POST', body: { body: broadcast.body.trim() } }),
    'Broadcast queued to the parents in this class, once per phone number.',
    () => Object.assign(broadcast, { body: '' }),
  );

const sendShare = () =>
  run(
    () =>
      api('/messages/shares', {
        method: 'POST',
        body: {
          page: share.page,
          recordId: share.recordId.trim() || undefined,
          toRoles: share.toRoles,
          title: share.title.trim(),
          body: share.body.trim(),
        },
      }),
    'Shared with the chosen roles. It appears in their inbox.',
    () => Object.assign(share, { recordId: '', toRoles: [], title: '', body: '' }),
  );

async function recall(m: any) {
  await run(() => api(`/messages/${m.id}`, { method: 'DELETE' }), 'Message recalled.');
}

onMounted(async () => {
  try {
    if (auth.canAny('messages.message', 'school.view')) classes.value = await api('/school/classes');
  } catch {
    // Classes are only needed for the broadcast form.
  }
  await load();
});
</script>

<template>
  <div>
    <h1 class="text-h5 mb-4">Messages</h1>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-3">{{ error }}</v-alert>
    <v-alert v-if="info" type="info" variant="tonal" class="mb-3">{{ info }}</v-alert>

    <v-tabs v-model="tab" color="primary" class="mb-2">
      <v-tab value="inbox">Inbox</v-tab>
      <v-tab v-if="auth.can('messages.view')" value="sent">Sent</v-tab>
      <v-tab v-if="auth.can('messages.message')" value="sms">Send text</v-tab>
      <v-tab v-if="auth.can('messages.message')" value="broadcast">Class broadcast</v-tab>
      <v-tab v-if="auth.can('messages.share')" value="share">Share with a role</v-tab>
    </v-tabs>

    <v-card v-if="tab === 'inbox'" class="pa-2">
      <v-list v-if="inbox.length" lines="three">
        <v-list-item v-for="s in inbox" :key="s.id" :title="s.title" :subtitle="`${s.body}\n${s.fromName} · ${shortDate(s.createdAt)} · ${s.page}`" />
      </v-list>
      <div v-else class="pa-4 text-medium-emphasis">Nothing has been shared with your roles yet.</div>
    </v-card>

    <v-card v-if="tab === 'sent'">
      <v-table>
        <thead>
          <tr>
            <th>To</th>
            <th>Message</th>
            <th>Status</th>
            <th>Sent</th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="m in sent" :key="m.id">
            <td>{{ m.toPhone }}</td>
            <td>{{ m.body }}</td>
            <td class="text-capitalize">{{ m.status }}</td>
            <td>{{ shortDate(m.sentAt ?? m.createdAt) }}</td>
            <td class="text-right">
              <v-btn v-if="auth.can('messages.delete') && m.status === 'queued'" variant="text" size="small" color="error" @click="recall(m)">
                Recall
              </v-btn>
            </td>
          </tr>
          <tr v-if="!sent.length">
            <td colspan="5" class="text-medium-emphasis">No messages sent yet.</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <v-card v-if="tab === 'sms'" class="pa-4" style="max-width: 640px">
      <v-text-field v-model="sms.to" label="Phone number" placeholder="0772 110 200" hint="Saved as +256 for sending" persistent-hint />
      <v-textarea v-model="sms.body" label="Message" rows="4" counter="480" maxlength="480" />
      <div class="d-flex justify-end">
        <v-btn color="primary" :loading="busy" :disabled="sms.to.trim().length < 9 || sms.body.trim().length < 1" @click="sendSms">Send</v-btn>
      </div>
    </v-card>

    <v-card v-if="tab === 'broadcast'" class="pa-4" style="max-width: 640px">
      <v-select v-model="broadcast.classId" :items="classItems" label="Class" />
      <v-textarea v-model="broadcast.body" label="Message to every parent in the class" rows="4" counter="480" maxlength="480" />
      <div class="d-flex justify-end">
        <v-btn color="primary" :loading="busy" :disabled="!broadcast.classId || !broadcast.body.trim()" @click="sendBroadcast">Send to class</v-btn>
      </div>
    </v-card>

    <v-card v-if="tab === 'share'" class="pa-4" style="max-width: 640px">
      <div class="text-body-2 text-medium-emphasis mb-3">
        Share a page or a record with other roles. They see it in their inbox. Sharing needs the page's share permission.
      </div>
      <v-select v-model="share.page" :items="pages" label="Page" />
      <v-text-field v-model="share.recordId" label="Record id (optional)" hint="Leave empty to share the page itself" persistent-hint />
      <v-select v-model="share.toRoles" :items="roles" label="Share with" multiple chips closable-chips />
      <v-text-field v-model="share.title" label="Title" />
      <v-textarea v-model="share.body" label="Note" rows="3" />
      <div class="d-flex justify-end">
        <v-btn
          color="primary"
          :loading="busy"
          :disabled="!share.toRoles.length || share.title.trim().length < 3 || share.body.trim().length < 1"
          @click="sendShare"
        >
          Share
        </v-btn>
      </div>
    </v-card>
  </div>
</template>
