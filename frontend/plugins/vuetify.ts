import { createVuetify } from 'vuetify';
import * as components from 'vuetify/components';
import * as directives from 'vuetify/directives';
import { theme } from '../theme/tokens';

// Colours and shapes come from theme/tokens.ts. Edit them there, not here.
export default defineNuxtPlugin((nuxtApp) => {
  const { colors } = theme;

  const vuetify = createVuetify({
    components,
    directives,
    theme: {
      defaultTheme: 'xule',
      themes: {
        // Light theme for the whole app.
        xule: {
          dark: false,
          colors: { ...colors },
        },
        // Dark sidebar. Its "secondary" is the sidebar colour, so text on it stays light.
        xuleNav: {
          dark: true,
          colors: {
            ...colors,
            background: colors.secondary,
            surface: colors.secondary,
            secondary: colors.secondary,
          },
        },
      },
    },
    defaults: {
      VBtn: { rounded: 'pill', class: 'text-none' },
      VCard: { variant: 'flat', class: 'xule-raised' },
      VTextField: { variant: 'outlined', density: 'comfortable' },
      VSelect: { variant: 'outlined', density: 'comfortable' },
      VTextarea: { variant: 'outlined', density: 'comfortable' },
      VChip: { rounded: 'pill' },
    },
  });
  nuxtApp.vueApp.use(vuetify);
});
