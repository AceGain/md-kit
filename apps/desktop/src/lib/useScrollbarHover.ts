import { useEffect } from 'react';

// Native scrollbar events target the scroller, not the thumb. Keep clicks on
// the empty track distinct from hovering or dragging the thumb itself.
function onThumb(position: number, viewport: number, extent: number, offset: number, min: number) {
  if (extent <= viewport || position < 0 || position >= viewport) return false;
  const length = Math.min(viewport, Math.max(min, Math.round(viewport * viewport / extent)));
  const start = Math.round(offset * (viewport - length) / (extent - viewport));
  return position >= start && position < start + length;
}

function thumbAt(el: HTMLElement, clientX: number, clientY: number) {
  const rect = el.getBoundingClientRect();
  const x = clientX - rect.left - el.clientLeft;
  const y = clientY - rect.top - el.clientTop;
  const { clientWidth: width, clientHeight: height } = el;
  if (x < 0 || y < 0 || x >= rect.width || y >= rect.height || (x < width && y < height)) return;
  const thumb = getComputedStyle(el, '::-webkit-scrollbar-thumb');
  if (x >= width && onThumb(y, height, el.scrollHeight, el.scrollTop, parseFloat(thumb.minHeight))) return 'y';
  if (y >= height && onThumb(x, width, el.scrollWidth, el.scrollLeft, parseFloat(thumb.minWidth))) return 'x';
}

export function useScrollbarHover() {
  useEffect(() => {
    let target: EventTarget | null = null;
    let scroller: HTMLElement | null = null;
    let x = 0;
    let y = 0;
    let dragging = false;

    function clear() {
      target = null;
      if (scroller) {
        scroller.removeEventListener('scroll', sync);
        delete scroller.dataset.mdkitThumb;
      }
      scroller = null;
      dragging = false;
    }

    // Wheel and keyboard scrolling can move the thumb under a stationary mouse.
    function sync() {
      if (!scroller || dragging) return;
      const axis = thumbAt(scroller, x, y);
      if (scroller.dataset.mdkitThumb === axis) return;
      if (axis) scroller.dataset.mdkitThumb = axis;
      else delete scroller.dataset.mdkitThumb;
    }

    function update(event: PointerEvent) {
      if (event.pointerType === 'touch') return;
      if (dragging && event.buttons) return;
      const el = event.target;
      // Check the CSS opt-in once per target, including top-layer dialogs and menus.
      if (el !== target) {
        clear();
        target = el;
        if (!(el instanceof HTMLElement) ||
            !getComputedStyle(el).getPropertyValue('--mdkit-thumb-transition')) return;
        scroller = el;
        scroller.addEventListener('scroll', sync);
      }
      if (!scroller) return;
      x = event.clientX;
      y = event.clientY;
      dragging = false;
      sync();
      dragging = event.type === 'pointerdown' && event.button === 0 && !!scroller.dataset.mdkitThumb;
    }

    function leave(event: PointerEvent) {
      if (event.target === target && !dragging) clear();
    }

    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    document.addEventListener('pointermove', update, options);
    document.addEventListener('pointerdown', update, options);
    document.addEventListener('pointerout', leave, options);
    window.addEventListener('pointerup', update, options);
    window.addEventListener('pointercancel', clear, options);
    window.addEventListener('blur', clear, { signal: controller.signal });
    return () => {
      controller.abort();
      clear();
    };
  }, []);
}
