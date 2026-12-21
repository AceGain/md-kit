// A single large resize can rewrap the preview twice: before the sidebar
// retreats and again during its slide. Keep the same text at the top through
// both reflows. Never move the editor selection or focus to do this.
export function trackPreviewPosition(viewport: HTMLElement) {
  let anchor: { range: Range; top: number } | null = null;
  let atEnd = false;
  let width = 0;
  const clear = () => {
    anchor = null;
    atEnd = false;
  };
  const capture = () => {
    clear();
    if (viewport.scrollTop <= 0) return;
    atEnd = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop < 1;
    if (atEnd) return;
    const prose = viewport.querySelector('.ProseMirror');
    if (!prose) return;
    const top = viewport.getBoundingClientRect().top;
    const point = document.caretPositionFromPoint?.(prose.getBoundingClientRect().left + 1, top + 24);
    if (!point || !prose.contains(point.offsetNode)) return;
    const range = document.createRange();
    range.setStart(point.offsetNode, point.offset);
    range.collapse(true);
    const rect = range.getClientRects()[0];
    if (rect) anchor = { range, top: rect.top - top };
  };
  const resize = (next: number) => {
    if (next === width) return;
    width = next;
    if (atEnd) {
      viewport.scrollTop = viewport.scrollHeight;
    } else if (anchor && viewport.contains(anchor.range.startContainer)) {
      const rect = anchor.range.getClientRects()[0];
      if (!rect) return;
      const delta = rect.top - viewport.getBoundingClientRect().top - anchor.top;
      if (Math.abs(delta) >= 1) viewport.scrollTop += delta;
    }
  };
  // Keep layout reads out of the hot scroll path. A fresh user action always
  // takes precedence over the snapshot from the previous reading position.
  const interrupts = ['wheel', 'pointerdown', 'keydown', 'touchstart', 'beforeinput'];
  for (const event of interrupts) viewport.addEventListener(event, clear, { passive: true });
  viewport.addEventListener('scrollend', capture);
  capture();
  return {
    resize,
    dispose() {
      for (const event of interrupts) viewport.removeEventListener(event, clear);
      viewport.removeEventListener('scrollend', capture);
    },
  };
}
