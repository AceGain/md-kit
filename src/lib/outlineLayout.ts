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

// Measure against the expanded sidebar, including its sash, even while hidden.
// The compact canvas is the minimum comfortable workspace in every view.
export function sidebarFits(workspace: number, sidebar: number, pinnedOutline: boolean) {
  return workspace - sidebar >= presetsRem.compact.width + (pinnedOutline ? OUTLINE_MIN_REM : 0);
}

// The divider position is measured at its center. Preserve the requested
// ratio separately so widening the window restores it without another drag.
export function splitLayout(stageRem: number, requested: number, minRatio: number, maxRatio: number) {
  const inset = Math.min(0.5, (18.5 + 0.25) / stageRem);
  const min = Math.max(minRatio, inset);
  const max = Math.min(maxRatio, 1 - inset);
  return { min, max, ratio: Math.max(min, Math.min(max, requested)) };
}

// Measure the main panel before docking so opening the outline cannot
// trigger another layout change that immediately undocks it.
export function outlineWidthRem(mainRem: number, split: boolean, preset: ContentWidthPreset): number | null {
  // Never shrink a fixed canvas to make room for the outline. The split
  // budget stays independent of the draggable divider and single-page preset.
  const reserved = split ? SPLIT_MIN_REM : presetsRem[preset]?.width ?? FULL_MIN_REM;
  const available = mainRem - reserved;
  if (available < OUTLINE_MIN_REM) return null;
  const preferred = Math.max(OUTLINE_MIN_REM, mainRem * 0.2);
  return Math.min(available, OUTLINE_MAX_REM, preferred);
}

// Decide eligibility at the end of the sidebar slide. Exiting panels retain
// their last rendered width instead of borrowing the collapsed sidebar's space.
export function outlineDockLayout(
  widths: { main: number; workspace: number; sidebar: number },
  sidebarCollapsed: boolean,
  split: boolean,
  preset: ContentWidthPreset,
  autoCollapse = true,
) {
  const expanded = widths.workspace - widths.sidebar;
  const target = sidebarCollapsed ? widths.workspace : expanded;
  const width = outlineWidthRem(target, split, preset);
  if (width === null) {
    return { docked: !autoCollapse, width: autoCollapse ? null : OUTLINE_MIN_REM };
  }
  const bothFit = outlineWidthRem(expanded, split, preset) !== null;
  return { docked: true, width: bothFit ? outlineWidthRem(widths.main, split, preset) ?? width : width };
}
