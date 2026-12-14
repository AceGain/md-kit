import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

const TRANSIENT_SURFACE = '[role="menu"], [role="dialog"], dialog, .astryx-popover';
// DropdownMenu keeps its menus mounted while closed. Hidden menus must not
// prevent the sidebar from dismissing or handling Escape.
const hasOpenTransient = () => Array.from(document.querySelectorAll('[role="menu"], dialog[open]'))
  .some((element) => element.getClientRects().length > 0);

export function useFloatingSidebar(isCollapsed: boolean, aside: RefObject<HTMLElement | null>) {
  const [mode, setMode] = useState<'hover' | 'click' | null>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clearTimers = useCallback(() => {
    clearTimeout(openTimer.current);
    clearTimeout(closeTimer.current);
  }, []);
  const close = useCallback(() => { clearTimers(); setMode(null); }, [clearTimers]);

  useEffect(() => {
    if (!isCollapsed) close();
  }, [isCollapsed, close]);
  useEffect(() => clearTimers, [clearTimers]);

  useEffect(() => {
    if (!isCollapsed || !mode) return;
    const trigger = () => document.getElementById('mdkit-sidebar-trigger');
    const isInside = (target: EventTarget | null) => target instanceof Node &&
      (aside.current?.contains(target) || trigger()?.contains(target));
    const isTransient = (target: EventTarget | null) => target instanceof Element && target.closest(TRANSIENT_SURFACE);
    const pointerMove = (event: PointerEvent) => {
      clearTimeout(closeTimer.current);
      if (mode === 'click' || isInside(event.target) || isTransient(event.target)) return;
      closeTimer.current = setTimeout(() => {
        if (!hasOpenTransient()) close();
      }, 260);
    };
    const pointerDown = (event: PointerEvent) => {
      if (!isInside(event.target) && !isTransient(event.target)) close();
    };
    const keyDown = (event: KeyboardEvent) => {
      // A tooltip may consume Escape on the trigger; it should still dismiss
      // the sidebar. Nested menus and dialogs keep their own Escape behavior.
      if (event.key !== 'Escape' || isTransient(event.target) || hasOpenTransient()) return;
      close();
      trigger()?.focus();
    };
    document.addEventListener('pointermove', pointerMove);
    document.addEventListener('pointerdown', pointerDown);
    document.addEventListener('keydown', keyDown);
    return () => {
      clearTimeout(closeTimer.current);
      document.removeEventListener('pointermove', pointerMove);
      document.removeEventListener('pointerdown', pointerDown);
      document.removeEventListener('keydown', keyDown);
    };
  }, [isCollapsed, mode, aside, close]);

  return {
    isOpen: isCollapsed && mode !== null,
    onEnter: () => {
      if (!isCollapsed) return;
      clearTimers();
      openTimer.current = setTimeout(() => setMode((current) => current ?? 'hover'), 180);
    },
    onLeave: () => { clearTimeout(openTimer.current); },
    onClick: () => {
      clearTimers();
      if (!isCollapsed) return;
      if (mode === 'click') { close(); return; }
      setMode('click');
      requestAnimationFrame(() => aside.current?.querySelector<HTMLElement>('button, a, input, [tabindex="0"]')?.focus());
    },
    onFocus: () => { if (isCollapsed) { clearTimers(); setMode('click'); } },
  };
}
