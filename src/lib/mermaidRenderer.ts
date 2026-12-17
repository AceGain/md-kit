import { t } from '../i18n/index.ts';
import type Mermaid from 'mermaid';

let currentTheme: 'default' | 'dark' | null = null;
let renderCounter = 0;

function ensureMermaidInitialized(mermaid: typeof Mermaid, isDark: boolean) {
  const nextTheme = isDark ? 'dark' : 'default';
  if (currentTheme === nextTheme) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: nextTheme,
    securityLevel: 'loose',
    fontFamily: 'inherit',
  });
  currentTheme = nextTheme;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Journey sections and tasks have fixed-size boxes even when the text wraps.
// Only fit overflowing labels, after Milkdown has mounted the sanitized SVG.
export function fitJourneyLabels(svg: Element) {
  const labels = svg.querySelectorAll<HTMLElement>('foreignObject > *');
  const oversized = Array.from(labels, label => {
    const box = label.parentElement!.getBoundingClientRect();
    const fits = () => {
      if (!box.width || !box.height) return true;
      const text = label.getBoundingClientRect();
      return text.width <= box.width && text.height <= box.height;
    };
    return { label, fits, min: 1, max: 100, size: 100 };
  }).filter(item => !item.fits());

  // Find the largest fitting percentage. Batch writes and reads across tasks
  // so the number of layouts does not grow with the number of long labels.
  for (const { label } of oversized) {
    label.style.overflowWrap = 'anywhere';
    label.style.lineHeight = '1.2';
  }
  const shrink = oversized.filter(item => !item.fits());
  let pending = shrink;
  while (pending.length) {
    for (const item of pending) {
      item.size = Math.ceil((item.min + item.max) / 2);
      item.label.style.fontSize = `${item.size}%`;
    }
    for (const item of pending) {
      if (item.fits()) item.min = item.size;
      else item.max = item.size - 1;
    }
    pending = pending.filter(item => item.min < item.max);
  }
  for (const { label, min } of shrink) label.style.fontSize = `${min}%`;
}

// Mermaid queues render() internally, but initialize() changes global state
// immediately. Serialize both across all blocks and editor sessions.
let renderTail = Promise.resolve();

export function renderMermaidDiagram(
  source: string,
  isDark: boolean,
  current: () => boolean,
) {
  const result = renderTail.then(() => current() ? render(source, isDark, current) : undefined);
  renderTail = result.then(() => {}, () => {});
  return result;
}

async function render(
  source: string,
  isDark: boolean,
  current: () => boolean,
): Promise<{ html: string; afterMount?: () => void } | undefined> {
  const id = `mdkit-mermaid-${++renderCounter}`;
  try {
    const { default: mermaid } = await import('mermaid');
    if (!current()) return;
    ensureMermaidInitialized(mermaid, isDark);
    const { svg, diagramType } = await mermaid.render(id, source.trim());
    const html = `<div class="mdkit-mermaid-preview">${svg}</div>`;
    if (diagramType !== 'journey') return { html };
    return {
      html,
      afterMount() {
        const diagram = document.getElementById(id);
        if (diagram) fitJourneyLabels(diagram);
      },
    };
  } catch (err) {
    // Clean up any dangling mermaid error element created in document.body
    const orphan = document.getElementById(`d${id}`);
    orphan?.remove();
    const message =
      err instanceof Error ? err.message : t($ => $.editor.mermaidParse);
    const html = `<div class="mdkit-mermaid-error"><strong>${escapeHtml(t($ => $.editor.mermaidError))}</strong><pre>${escapeHtml(message)}</pre></div>`;
    return { html };
  }
}
