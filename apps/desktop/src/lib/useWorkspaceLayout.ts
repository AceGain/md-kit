import { useLayoutEffect, useState } from 'react';
import { workspaceLayout, type PanelVisibility, type WorkspaceInput } from './outlineLayout';

// Changing a preference is immediate. Only automatic expansion needs both
// extra headroom and a stable width, so a resize cannot oscillate at a boundary.
export function useWorkspaceLayout(input: WorkspaceInput, dragging: boolean) {
  const { workspace, sidebar, outline, preset, split, autoResize, manualWidth, rem, sash } = input;
  const context = [sidebar, outline, preset, split, autoResize, manualWidth, rem, sash].join(':');
  const [last, setLast] = useState<(PanelVisibility & { context: string }) | null>(null);
  const previous = last?.context === context ? last : undefined;
  const target = workspaceLayout(input, previous);
  const waitSidebar = previous?.sidebar === false && target.sidebar;
  const waitOutline = previous?.outline === false && target.outline;
  useLayoutEffect(() => {
    if (!workspace) return;
    const next = { context, sidebar: target.sidebar, outline: target.outline };
    if (waitSidebar || waitOutline) {
      if (dragging) return;
      const timer = window.setTimeout(() => setLast(next), 120);
      return () => window.clearTimeout(timer);
    }
    if (!last || last.context !== context || last.sidebar !== next.sidebar || last.outline !== next.outline) {
      setLast(next);
    }
  }, [workspace, context, last, target.sidebar, target.outline, waitSidebar, waitOutline, dragging]);

  // The pending outline still reserves its slot. Removing that reservation
  // for the debounce period would briefly bring back the sidebar instead.
  const layout = waitSidebar ? workspaceLayout({ ...input, sidebar: 'hidden' }) : target;
  // Explicitly requesting the outline can reclaim the sidebar's space and
  // bypass the automatic restore delay, including at the exact breakpoint.
  const canDock = workspaceLayout({ ...input, outline: outline === 'fixed' ? 'fixed' : 'auto' }).outline;
  return {
    ...layout,
    outline: !waitOutline && layout.outline,
    outlineWidth: waitOutline ? null : layout.outlineWidth,
    canDock,
    reveal: () => setLast(null),
  };
}
