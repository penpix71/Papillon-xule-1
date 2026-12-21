<template>
  <slot v-if="auth.can(perm)" />
  <v-alert v-else type="info" variant="tonal" class="mt-2">
    You do not have access to this page. Ask the head teacher or IT admin if you need it.
  </v-alert>
</template>

<script setup lang="ts">
import { useAuthStore } from '~/stores/auth';

// Shows its content only when the signed-in user holds the permission, such as "learners.view".
defineProps<{ perm: string }>();
const auth = useAuthStore();
</script>
