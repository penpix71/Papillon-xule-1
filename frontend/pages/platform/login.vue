<script setup lang="ts">
import { usePlatformStore } from '~/stores/platform';

definePageMeta({ layout: 'blank' });
useHead({ title: 'Application admin sign-in · Papillon Xule' });

const platform = usePlatformStore();
const email = ref('');
const password = ref('');
const busy = ref(false);
const error = ref('');

async function submit() {
  error.value = '';
  if (!email.value.trim() || !password.value) {
    error.value = 'Enter your email and password.';
    return;
  }
  busy.value = true;
  try {
    await platform.login(email.value.trim(), password.value);
    await navigateTo('/platform');
  } catch (e: any) {
    error.value = errorMessage(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <v-container class="fill-height" style="max-width: 440px">
    <v-card class="w-100 pa-6" rounded="lg" elevation="2">
      <div class="text-overline text-medium-emphasis">Application admin</div>
      <h1 class="text-h5 mb-1">Sign in to register schools</h1>
      <p class="text-body-2 text-medium-emphasis mb-5">
        This is for the application owner only. School staff sign in from the school sign-in page.
      </p>

      <v-alert v-if="error" type="error" variant="tonal" class="mb-4" role="alert">{{ error }}</v-alert>

      <v-form @submit.prevent="submit">
        <v-text-field v-model="email" label="Email" type="email" autocomplete="username" variant="outlined" density="comfortable" class="mb-2" />
        <v-text-field v-model="password" label="Password" type="password" autocomplete="current-password" variant="outlined" density="comfortable" class="mb-4" />
        <v-btn type="submit" color="primary" block size="large" :loading="busy">Sign in</v-btn>
      </v-form>

      <div class="text-center mt-4">
        <NuxtLink to="/login" class="text-body-2">Go to school sign-in</NuxtLink>
      </div>
    </v-card>
  </v-container>
</template>
