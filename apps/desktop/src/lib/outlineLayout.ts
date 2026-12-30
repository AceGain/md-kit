import type { ContentWidthPreset } from '../types/editor';

type CanvasLayout = { width: number; start: number; end: number };

// Width includes both insets. Full width keeps its fluid spacing.
const presetsRem = {
  compact: { width: 45, start: 4.75, end: 3.25 },
  standard: { width: 53.75, start: 5.25, end: 4.25 },
  wide: { width: 67.5, start: 6, end: 4.25 },
  full: null,
} satisfies Record<ContentWidthPreset, CanvasLayout | null>;

export function canvasLayoutRem(mainRem: number, preset: ContentWidthPreset): CanvasLayout | null {
  const page = presetsRem[preset];
  if (!page || mainRem >= page.width) return page;

  // Only a clipped canvas needs smaller insets. Preserve room for the block
  // controls and line numbers on the left, and the native scrollbar on the right.
  const scale = mainRem / page.width;
  return {
    width: mainRem,
    start: Math.max(4, page.start * scale),
    end: Math.max(2, page.end * scale),
  };
}

export const OUTLINE_MIN_REM = 12.5;
const OUTLINE_MAX_REM = 17.5;
export const SPLIT_MIN_REM = 2 * 30 + 0.5; // Two editors and their divider.
export const FULL_MIN_REM = 60;

// Keep the workspace label, chevron and three actions visible even with a scrollbar.
export const SIDEBAR_MIN_WIDTH = 232;
export const SIDEBAR_FIXED_DEFAULT_WIDTH = 260;
const SIDEBAR_AUTO_MAX_WIDTH = 384;
export const SIDEBAR_MAX_WIDTH = 512;
const SIDEBAR_AUTO_RATIO_PERCENT = 20;
const SIDEBAR_NARROW_MAX_PERCENT = 32;
const MAIN_PANEL_MIN_WIDTH = 520;

// The divider position is measured at its center. Preserve the requested
// ratio separately so widening the window restores it without another drag.
export function splitLayout(stageRem: number, requested: number, minRatio: number, maxRatio: number) {
  const inset = Math.min(0.5, (18.5 + 0.25) / stageRem);
  const min = Math.max(minRatio, inset);
  const max = Math.min(maxRatio, 1 - inset);
  return { min, max, ratio: Math.max(min, Math.min(max, requested)) };
}

function reserveRem(split: boolean, preset: ContentWidthPreset) {
  return split ? SPLIT_MIN_REM : presetsRem[preset]?.width ?? FULL_MIN_REM;
}

export function outlineWidthRem(mainRem: number, split: boolean, preset: ContentWidthPreset): number | null {
  // Never shrink a fixed canvas to make room for the outline. The split
  // budget stays independent of the draggable divider and single-page preset.
  const reserved = reserveRem(split, preset);
  const available = mainRem - reserved;
  if (available < OUTLINE_MIN_REM) return null;
  const preferred = Math.max(OUTLINE_MIN_REM, mainRem * 0.2);
  return Math.min(available, OUTLINE_MAX_REM, preferred);
}

type PanelPreference = 'auto' | 'fixed' | 'hidden';
export type WorkspaceInput = {
  // CSS pixels, excluding workspace padding. The sash uses the theme's actual width.
  workspace: number;
  sash: number;
  rem: number;
  preset: ContentWidthPreset | null; // null for settings and the empty workspace
  split: boolean;
  sidebar: PanelPreference;
  outline: PanelPreference;
  autoResize: boolean;
  manualWidth: number | null;
};

export type PanelVisibility = { sidebar: boolean; outline: boolean };
const RESTORE_GAP = 24;

// Compute both destinations from the same unanimated row. A lower-priority
// panel cannot reappear just because a higher-priority panel has closed.
export function workspaceLayout(input: WorkspaceInput, previous?: PanelVisibility) {
  const { workspace, rem, sash, preset, split, autoResize, manualWidth } = input;
  const reserve = preset ? reserveRem(split, preset) * rem : MAIN_PANEL_MIN_WIDTH;
  const wantsOutline = preset !== null && input.outline !== 'hidden';
  const outlineMin = wantsOutline ? OUTLINE_MIN_REM * rem : 0;
  const autoWidth = autoResize && manualWidth === null;
  const preferred = autoWidth
    ? Math.min(SIDEBAR_AUTO_MAX_WIDTH, workspace * SIDEBAR_AUTO_RATIO_PERCENT / 100)
    : manualWidth ?? SIDEBAR_FIXED_DEFAULT_WIDTH;
  const limit = autoResize ? workspace * SIDEBAR_NARROW_MAX_PERCENT / 100 : SIDEBAR_MAX_WIDTH;
  const safetyLimit = workspace - sash - MAIN_PANEL_MIN_WIDTH
    - (input.outline === 'fixed' ? outlineMin : 0);
  const maxSidebar = Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, limit, safetyLimit));
  const desired = Math.max(SIDEBAR_MIN_WIDTH, Math.min(preferred, maxSidebar));
  const budget = workspace - sash - reserve - outlineMin;
  const fitsSidebar = budget >= (autoWidth ? SIDEBAR_MIN_WIDTH : desired)
    + (previous?.sidebar === false ? RESTORE_GAP : 0);
  const sidebar = input.sidebar === 'fixed' || (input.sidebar === 'auto' && fitsSidebar);

  // Preserve a manually chosen width unless a pinned panel needs a safety
  // limit. Never write the rendered width back to the user's preference.
  const sidebarWidth = autoWidth ? Math.max(SIDEBAR_MIN_WIDTH, Math.min(desired, budget)) : desired;
  const main = workspace - (sidebar ? sidebarWidth + sash : 0);
  // Extra width assigned to an elastic sidebar still counts as headroom.
  const capacity = sidebar && autoWidth ? workspace - sash - SIDEBAR_MIN_WIDTH : main;
  const outline = wantsOutline && (input.outline === 'fixed'
    || capacity >= reserve + outlineMin + (previous?.outline === false ? RESTORE_GAP : 0));
  const outlineWidth = outline && preset
    ? outlineWidthRem(main / rem, split, preset) ?? OUTLINE_MIN_REM
    : null;
  return { sidebar, sidebarWidth, maxSidebar, outline, outlineWidth, fitsSidebar };
}
