import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

const TRANSIENT_SURFACE = '[role="menu"], [role="dialog"], dialog, .astryx-popover';
// DropdownMenu keeps its menus mounted while closed. Hidden menus must not
// prevent the sidebar from dismissing or handling Escape.
const hasOpenTransient = () => Array.from(document.querySelectorAll('[role="menu"], dialog[open]'))
  .some((element) => element.getClientRects().length > 0);

export function useFloatingSidebar(
  enabled: boolean,
  aside: RefObject<HTMLElement | null>,
  triggerId: string,
  { openOnHover = false, focusSelector = 'button, a, input, [tabindex="0"]', focusOptions }: {
    openOnHover?: boolean;
    focusSelector?: string;
    focusOptions?: FocusOptions;
  } = {},
) {
  const [mode, setMode] = useState<'hover' | 'click' | null>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clearTimers = useCallback(() => {
    clearTimeout(openTimer.current);
    clearTimeout(closeTimer.current);
  }, []);
  const close = useCallback(() => { clearTimers(); setMode(null); }, [clearTimers]);

  useEffect(() => {
    if (!enabled) close();
  }, [enabled, close]);
  useEffect(() => clearTimers, [clearTimers]);

  useEffect(() => {
    if (!enabled || !mode) return;
    const trigger = () => document.getElementById(triggerId);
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
  }, [enabled, mode, aside, close, triggerId]);

  const isOpen = enabled && mode !== null;
  return {
    isOpen,
    isHovering: enabled && mode === 'hover',
    close,
    triggerProps: {
      id: triggerId,
      'aria-expanded': isOpen,
      onPointerEnter: (event: ReactPointerEvent) => {
        if (!enabled || !openOnHover || event.pointerType !== 'mouse') return;
        clearTimers();
        openTimer.current = setTimeout(() => setMode((current) => current ?? 'hover'), 180);
      },
      onPointerLeave: () => { clearTimeout(openTimer.current); },
      onClick: () => {
        clearTimers();
        if (!enabled) return;
        if (mode === 'click') { close(); return; }
        setMode('click');
        requestAnimationFrame(() => aside.current?.querySelector<HTMLElement>(focusSelector)?.focus(focusOptions));
      },
    },
    onFocus: () => { if (enabled) { clearTimers(); setMode('click'); } },
  };
}

export type FloatingTriggerProps = ReturnType<typeof useFloatingSidebar>['triggerProps'];
