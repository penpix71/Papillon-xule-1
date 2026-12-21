<script setup lang="ts">
import { useAuthStore } from '~/stores/auth';

// The test build's sign-in page: choose a role and you are in. Only the test build has this page.
definePageMeta({ layout: 'blank' });
useHead({ title: 'Test sign-in · Papillon Xule' });

const demo = useRuntimeConfig().public.demo;
const configuredBase = useRuntimeConfig().public.apiBase as string;
const auth = useAuthStore();
const roles = (demo?.accounts ?? []) as { role: string; email: string }[];
const pages = (demo?.pages ?? []) as { title: string; path: string; role: string }[];
const emailFor = (role: string) => roles.find((r) => r.role === role)?.email ?? '';
const STORAGE_KEY = 'xule.apiBase';

const apiAddress = ref(configuredBase);
const addressNote = ref('');
const reach = ref<'unknown' | 'ok' | 'fail'>('unknown');
const busyEmail = ref('');
const error = ref('');
const onPhone = ref(false);
const pointsAtThisDevice = computed(() => /\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(apiAddress.value));

function isNetworkError(e: unknown) {
  const message = (e as { message?: string })?.message ?? String(e ?? '');
  return /<no response>|Failed to fetch|NetworkError|Load failed/i.test(message);
}

onMounted(() => {
  auth.hydrate();
  onPhone.value = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage is blocked. The address from the build is used.
  }
  const fromPage = (window as any).PAPILLON_API_BASE as string | undefined;
  apiAddress.value = saved || fromPage || configuredBase;
});

function clean(s: string) {
  return s.trim().replace(/\/+$/, '');
}

function saveAddress(): boolean {
  const base = clean(apiAddress.value);
  if (!/^https?:\/\/\S+$/.test(base)) {
    addressNote.value = 'Start the address with http:// or https://, for example http://localhost:3000/api.';
    return false;
  }
  try {
    localStorage.setItem(STORAGE_KEY, base);
  } catch {
    // Not kept after this visit. Still works now.
  }
  apiAddress.value = base;
  addressNote.value = 'Address saved in this browser.';
  return true;
}

async function checkConnection() {
  if (!saveAddress()) return;
  reach.value = 'unknown';
  try {
    // Any answer counts. A 401 is what the API says to someone who is not signed in.
    await fetch(`${clean(apiAddress.value)}/auth/me`);
    reach.value = 'ok';
  } catch {
    reach.value = 'fail';
  }
}

// Signs in as a demo role, then opens a page (the home page by default).
async function signInAs(email: string, path = '/') {
  error.value = '';
  if (!saveAddress()) return;
  busyEmail.value = `${email}|${path}`;
  try {
    auth.token = null;
    auth.me = null;
    await auth.login(email, demo?.password ?? '');
    await navigateTo(path);
  } catch (e) {
    error.value = isNetworkError(e)
      ? `Could not reach the API at ${clean(apiAddress.value)}. Check the address above, then tap Check connection. On a phone, use this computer’s Wi-Fi address, and keep the phone on the same Wi-Fi, not mobile data.`
      : errorMessage(e);
  } finally {
    busyEmail.value = '';
  }
}
</script>

<template>
  <div>
    <v-container class="py-8" style="max-width: 980px">
      <h1 class="text-h5 mb-1">Papillon Xule · test sign-in</h1>
      <p class="text-body-2 text-medium-emphasis mb-5">
        Demo data only. Choose a role to try the app as that person. There is no password to type.
      </p>

      <v-alert v-if="!demo?.enabled" type="error" variant="tonal" class="mb-5">
        This page is only in the test build. Use the normal sign-in page instead.
      </v-alert>

      <v-card variant="outlined" rounded="lg" class="pa-4 mb-6">
        <div class="text-subtitle-1 font-weight-medium mb-2">API address</div>
        <v-text-field
          v-model="apiAddress"
          label="API address"
          variant="outlined"
          density="comfortable"
          autocomplete="off"
          hint="On this computer: http://localhost:3000/api. On a phone: this computer’s Wi-Fi address, for example http://192.168.1.20:3000/api. The phone must be on the same Wi-Fi, not mobile data."
          persistent-hint
        />
        <div class="d-flex flex-wrap ga-2 mt-3">
          <v-btn variant="tonal" prepend-icon="mdi-content-save" @click="saveAddress">Save address</v-btn>
          <v-btn variant="tonal" prepend-icon="mdi-lan-connect" @click="checkConnection">Check connection</v-btn>
        </div>
        <p v-if="addressNote" class="text-body-2 mt-2" role="status">{{ addressNote }}</p>
        <v-alert v-if="onPhone && pointsAtThisDevice" type="warning" variant="tonal" density="compact" class="mt-3">
          This address points to the phone itself, so the phone cannot reach the computer. Replace localhost with this computer’s Wi-Fi address (for example http://192.168.1.20:3000/api), then tap Save address.
        </v-alert>
        <v-alert v-if="reach === 'ok'" type="success" variant="tonal" density="compact" class="mt-3">The API answers at this address.</v-alert>
        <v-alert v-if="reach === 'fail'" type="error" variant="tonal" density="compact" class="mt-3">
          Cannot reach the API at this address. Check that the API is running, that the address is right, and that it was started with
          CORS_ORIGIN=*. On a phone, use this computer’s Wi-Fi address, not localhost.
        </v-alert>
      </v-card>

      <v-alert v-if="error" type="error" variant="tonal" class="mb-5" role="alert">{{ error }}</v-alert>

      <v-row>
        <v-col v-for="r in roles" :key="r.email" cols="12" sm="6" md="4">
          <v-card
            link
            class="h-100"
            variant="outlined"
            rounded="lg"
            :disabled="!!busyEmail"
            :loading="busyEmail === `${r.email}|/`"
            @click="signInAs(r.email)"
          >
            <v-card-item>
              <v-card-title class="text-wrap">{{ r.role }}</v-card-title>
              <v-card-subtitle class="text-wrap">{{ r.email }}</v-card-subtitle>
            </v-card-item>
          </v-card>
        </v-col>
      </v-row>

      <div v-if="demo?.enabled && pages.length">
        <div class="text-subtitle-1 font-weight-medium mt-8 mb-1">Open a page</div>
        <p class="text-body-2 text-medium-emphasis mb-3">
          Each card signs in as a role that can use the page, then opens it. Learner, mark and expense details open from their lists.
        </p>
        <v-row>
          <v-col v-for="p in pages" :key="p.path" cols="12" sm="6" md="4">
            <v-card
              link
              class="h-100"
              variant="outlined"
              rounded="lg"
              :disabled="!!busyEmail"
              :loading="busyEmail === `${emailFor(p.role)}|${p.path}`"
              @click="signInAs(emailFor(p.role), p.path)"
            >
              <v-card-item>
                <v-card-title class="text-wrap">{{ p.title }}</v-card-title>
                <v-card-subtitle class="text-wrap">{{ p.role }} · {{ p.path }}</v-card-subtitle>
              </v-card-item>
            </v-card>
          </v-col>
        </v-row>
      </div>

      <p class="text-body-2 mt-6">
        <NuxtLink to="/platform/login">Application admin sign-in</NuxtLink>
      </p>
    </v-container>
  </div>
</template>
