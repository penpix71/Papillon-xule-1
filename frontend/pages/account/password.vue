<script setup lang="ts">
// Anyone signed in can change their own password. The current password is needed.
const api = useApi();
const auth = useAuthStore();
const current = ref('');
const next = ref('');
const confirm = ref('');
const busy = ref(false);
const error = ref('');
const notice = ref('');

const problem = computed(() => {
  if (!current.value) return 'Enter your current password.';
  if (next.value.length < 8) return 'The new password needs at least 8 characters.';
  if (next.value === current.value) return 'Choose a password that is different from the current one.';
  if (next.value !== confirm.value) return 'The two new passwords do not match.';
  return '';
});

async function save() {
  error.value = '';
  notice.value = '';
  if (problem.value) {
    error.value = problem.value;
    return;
  }
  busy.value = true;
  try {
    const wasTemporary = !!auth.me?.mustChangePassword;
    const res = await api<{ token: string }>('/auth/change-password', {
      method: 'POST',
      body: { currentPassword: current.value, newPassword: next.value },
    });
    // The server sends a fresh token. The old one still carries the temporary-password rule.
    auth.token = res.token;
    await auth.refresh();
    current.value = '';
    next.value = '';
    confirm.value = '';
    if (wasTemporary) {
      await navigateTo('/');
      return;
    }
    notice.value = 'Your password is changed. Use the new password the next time you sign in.';
  } catch (e) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div>
    <h1 class="text-h5 mb-1">Change password</h1>
    <div class="text-body-2 mb-5" style="color: var(--xule-muted)">Choose a new password for your account.</div>

    <v-alert v-if="auth.me?.mustChangePassword" type="warning" variant="tonal" class="mb-4">
      Your school gave you a temporary password. Choose your own password to carry on.
    </v-alert>
    <v-alert v-if="error" type="error" variant="tonal" class="mb-4" closable @click:close="error = ''">{{ error }}</v-alert>
    <v-alert v-if="notice" type="success" variant="tonal" class="mb-4" closable @click:close="notice = ''">{{ notice }}</v-alert>

    <v-card class="pa-4" style="max-width: 480px">
      <form @submit.prevent="save">
        <v-text-field v-model="current" label="Current password" type="password" autocomplete="current-password" />
        <v-text-field
          v-model="next"
          label="New password"
          type="password"
          hint="At least 8 characters"
          persistent-hint
          autocomplete="new-password"
        />
        <v-text-field v-model="confirm" label="Confirm new password" type="password" autocomplete="new-password" />
        <div class="d-flex justify-end mt-2">
          <v-btn type="submit" color="primary" variant="flat" :loading="busy">Change password</v-btn>
        </div>
      </form>
    </v-card>
  </div>
</template>
