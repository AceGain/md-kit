import type { palettes } from './palette';

export function familyTokens(p: typeof palettes.github) {
  return {
    '--color-background-surface': p.surface,
    '--color-background-body': p.muted,
    '--color-background-popover': p.surface,
    '--color-background-card': p.surface,
    '--color-background-muted': p.muted,
    '--color-text-primary': p.text,
    '--color-text-secondary': p.secondary,
    '--color-icon-primary': p.text,
    '--color-icon-secondary': p.secondary,
    '--color-border': p.border,
    '--color-border-emphasized': p.border,
    '--color-border-control': p.control,
    '--color-info-muted': p.selection,
    '--color-accent-muted': p.selection,
    '--color-on-info-muted': p.text,
    '--color-background-gray': p.muted,
    '--color-background-pink': p.surface,
    '--color-background-purple': p.muted,
    '--color-background-cyan': p.selection,
    '--color-background-blue': p.selection,
    '--color-accent': p.accent,
    '--color-icon-accent': p.accent,
    '--color-text-accent': p.accent,
    '--color-info': p.accent,
    '--color-text-info': p.accent,
  };
}
