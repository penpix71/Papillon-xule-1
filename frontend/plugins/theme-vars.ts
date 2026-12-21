import { theme } from '../theme/tokens';

// Publish the design tokens as CSS variables (--xule-*) so the stylesheet and components
// read the same values as Vuetify. Edit theme/tokens.ts, not this file.
export default defineNuxtPlugin(() => {
  if (typeof document === 'undefined') return;
  const vars: Record<string, string> = {
    '--xule-primary': theme.colors.primary,
    '--xule-secondary': theme.colors.secondary,
    '--xule-accent': theme.colors.accent,
    '--xule-background': theme.colors.background,
    '--xule-surface': theme.colors.surface,
    '--xule-gold': theme.extra.gold,
    '--xule-link': theme.extra.link,
    '--xule-panel-text': theme.extra.panelText,
    '--xule-heading': theme.extra.heading,
    '--xule-text': theme.extra.text,
    '--xule-muted': theme.extra.muted,
    '--xule-border': theme.extra.border,
    '--xule-nav-active': theme.extra.navActive,
    '--xule-nav-text': theme.extra.navText,
    '--xule-radius-sm': `${theme.radius.sm}px`,
    '--xule-radius-md': `${theme.radius.md}px`,
    '--xule-radius-lg': `${theme.radius.lg}px`,
    '--xule-radius-xl': `${theme.radius.xl}px`,
    '--xule-shadow-raised': theme.shadow.raised,
  };
  const css = `:root{${Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(';')}}`;
  const style = document.createElement('style');
  style.id = 'xule-theme-vars';
  style.textContent = css;
  document.head.appendChild(style);
});
