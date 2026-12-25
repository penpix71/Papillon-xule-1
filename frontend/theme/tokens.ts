// One place to change the look of Papillon Xule.
// Edit a value here and the whole app follows: buttons, sidebar, cards, the login screen,
// the installable app (PWA) colours and the school name on the login screen.
// Colours are hex strings. Defaults come from the approved design references:
// the flight dashboard (sage sidebar, gold actions, mint background, white result cards)
// and the green paper-cut login card.

export const theme = {
  // Colours used by the app's components (Vuetify names: primary, secondary, accent, ...).
  colors: {
    primary: '#C99D34', // gold: main buttons such as Search, Log in, Open
    secondary: '#425C5B', // sage: sidebar, active segment, dark panels
    accent: '#09545A', // deep teal: input focus rings and small highlights
    background: '#E3EEEE', // pale mint page background
    surface: '#FFFFFF', // cards, forms, dialogs
    error: '#B3261E',
    warning: '#B7791F',
    info: '#425C5B',
    success: '#2E7D5B',
  },

  // Extra colours for text, borders and the dark panels.
  extra: {
    link: '#425C5B', // text links and text buttons (sage reads better on white than gold)
    gold: '#C99D34', // gold labels on dark panels
    panelText: '#E1EDEB', // light text on the dark sidebar and login art
    heading: '#1F2D2D', // page and form headings
    text: '#2B3A39', // labels and body text
    muted: '#6B7673', // hints, subtitles, placeholders
    border: '#D5E2E1', // input outlines and dividers
    navActive: '#FFFFFF', // selected sidebar item background
    navText: '#E1EDEB', // sidebar item text
  },

  // Attendance colours in the dashboard's dark panel. Light enough to read on the sage background.
  status: {
    present: '#7FD1A8',
    absent: '#F2978C',
    late: '#E8B84A',
    excused: '#A9B8B6',
  },

  // Corner radius scale (px). Cards use lg, fields use md, buttons and segments are pill-shaped.
  radius: {
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
  },

  // Soft shadow for cards and the login card.
  shadow: {
    raised: '0 1px 2px rgba(31, 45, 45, 0.04), 0 10px 30px rgba(31, 45, 45, 0.07)',
  },

  // Installable app (PWA) colours. Shown in the browser bar and the app switcher.
  pwa: {
    themeColor: '#425C5B',
    backgroundColor: '#E3EEEE',
  },

  // Wording on the login screen and in the sidebar. Change the school details here.
  brand: {
    name: 'Papillon Xule',
    tagline: 'School management, Nursery to S6',
    headline: 'One school record, from admission to the final UNEB result',
    intro: 'Sign in with the email address your school gave you.',
    footer: 'Sample School, Uganda',
  },
} as const;

export type ThemeTokens = typeof theme;
