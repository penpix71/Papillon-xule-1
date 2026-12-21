<script setup lang="ts">
import { usePlatformStore } from '~/stores/platform';

const platform = usePlatformStore();
</script>

<template>
  <v-app class="xule-shell">
    <v-app-bar color="secondary" density="comfortable" flat>
      <v-app-bar-title class="font-weight-medium">Papillon Xule · Application admin</v-app-bar-title>
      <template #append>
        <span class="text-body-2 mr-3 d-none d-sm-inline">{{ platform.me?.email }}</span>
        <v-btn variant="text" prepend-icon="mdi-logout" @click="platform.logout()">Sign out</v-btn>
      </template>
    </v-app-bar>
    <v-main>
      <v-container class="py-6" style="max-width: 1100px">
        <slot />
      </v-container>
    </v-main>
  </v-app>
</template>
