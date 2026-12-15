import type { ContentWidthPreset } from '../types/editor';

type CanvasLayout = { width: number; start: number; end: number };

// Width includes both insets. Full width keeps its fluid spacing.
const presetsRem: Record<ContentWidthPreset, CanvasLayout | null> = {
  compact: { width: 45, start: 4.75, end: 3.25 },
  standard: { width: 53.75, start: 5.25, end: 4.25 },
  wide: { width: 67.5, start: 6, end: 4.25 },
  full: null,
};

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

const DOCK_MIN_REM = 75;
const OUTLINE_MIN_REM = 12.5;
const OUTLINE_MAX_REM = 17.5;
const SPLIT_MIN_REM = 2 * 30 + 0.5; // Two editors and their divider.
const FULL_MIN_REM = 60;

// Measure the main panel before docking so opening the outline cannot
// trigger another layout change that immediately undocks it.
export function outlineWidthRem(mainRem: number, split: boolean, preset: ContentWidthPreset): number | null {
  if (mainRem < DOCK_MIN_REM) return null;

  // Never shrink a fixed canvas to make room for the outline. The split
  // budget stays independent of the draggable divider and single-page preset.
  const reserved = split ? SPLIT_MIN_REM : presetsRem[preset]?.width ?? FULL_MIN_REM;
  const available = mainRem - reserved;
  if (available < OUTLINE_MIN_REM) return null;
  return Math.min(available, OUTLINE_MAX_REM, mainRem * 0.2);
}

// Decide whether the outline fits at the end of the left sidebar's slide.
// If only one endpoint has room, hold the list at that width throughout the slide.
export function outlineDockLayout(
  widths: { main: number; workspace: number; sidebar: number },
  sidebarCollapsed: boolean,
  split: boolean,
  preset: ContentWidthPreset,
) {
  const withSidebar = outlineWidthRem(widths.workspace - widths.sidebar, split, preset);
  if (withSidebar !== null) {
    return { docked: true, width: outlineWidthRem(widths.main, split, preset) ?? withSidebar };
  }
  const width = outlineWidthRem(widths.workspace, split, preset);
  return { docked: sidebarCollapsed && width !== null, width };
}
