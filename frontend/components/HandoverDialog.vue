<script setup lang="ts">
import type { HandoverView } from '~/types/handover';

// The sign-in details for a school's admin, shown once. Used when a school is registered and when its password is reset.
const props = defineProps<{ handover: HandoverView | null }>();
const emit = defineEmits<{ close: [] }>();

const copyNote = ref('');
watch(
  () => props.handover,
  () => {
    copyNote.value = '';
  },
);

// wa.me takes digits only, with the country code. With no number it opens WhatsApp's contact picker.
const whatsappUrl = computed(() => {
  const h = props.handover;
  if (!h) return '';
  const digits = (h.whatsappPhone ?? '').replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(h.message)}`;
});

const mailtoUrl = computed(() => {
  const h = props.handover;
  if (!h) return '';
  return `mailto:${h.adminEmail}?subject=${encodeURIComponent(h.subject)}&body=${encodeURIComponent(h.message)}`;
});

async function copyMessage() {
  const h = props.handover;
  if (!h) return;
  try {
    await navigator.clipboard.writeText(h.message);
    copyNote.value = 'Copied. Paste it into WhatsApp or your email.';
  } catch {
    copyNote.value = 'Copy did not work. Select the text in the box and copy it.';
  }
}
</script>

<template>
  <!-- Shown once, so it cannot be closed by a stray click -->
  <v-dialog :model-value="handover !== null" max-width="620" persistent scrollable>
    <v-card v-if="handover" rounded="lg">
      <v-card-item class="pa-5 pb-2">
        <h2 class="text-h6">Send the sign-in details</h2>
        <p class="text-body-2 text-medium-emphasis">{{ handover.schoolName }}. Send this one message to {{ handover.adminName }}.</p>
      </v-card-item>
      <v-card-text class="pa-5 pt-3">
        <v-alert type="warning" variant="tonal" class="mb-4">
          The temporary password is shown only now. Send the message before you close this window. If it is lost, use “New admin
          password” to make another.
        </v-alert>
        <v-textarea :model-value="handover.message" label="Message" readonly auto-grow rows="8" variant="outlined" class="mb-3" />
        <div class="d-flex flex-wrap ga-2">
          <v-btn variant="tonal" prepend-icon="mdi-content-copy" @click="copyMessage">Copy message</v-btn>
          <v-btn variant="tonal" color="success" prepend-icon="mdi-whatsapp" :href="whatsappUrl" target="_blank" rel="noopener">
            WhatsApp
          </v-btn>
          <v-btn variant="tonal" prepend-icon="mdi-email-outline" :href="mailtoUrl">Email</v-btn>
        </div>
        <p v-if="copyNote" class="text-body-2 mt-3" role="status">{{ copyNote }}</p>
      </v-card-text>
      <v-card-actions class="pa-5 pt-0 justify-end">
        <v-btn color="primary" variant="flat" @click="emit('close')">I have sent it</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
