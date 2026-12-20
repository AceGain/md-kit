import { t } from '../i18n/index.ts';
import { palettes, type Appearance } from '../themes/palette.ts';
import type Mermaid from 'mermaid';

let currentTheme: string | undefined;
let renderCounter = 0;

function ensureMermaidInitialized(mermaid: typeof Mermaid, { family, mode }: Appearance) {
  const key = family + '-' + mode;
  if (currentTheme === key) return;
  const dark = mode === 'dark';
  const p = family === 'neutral' ? undefined : palettes[family];
  const i = dark ? 1 : 0;
  mermaid.initialize({
    startOnLoad: false,
    theme: p ? 'base' : dark ? 'dark' : 'default',
    ...(p && { themeVariables: {
      darkMode: dark,
      background: p.surface[i],
      primaryColor: p.selection[i],
      primaryTextColor: p.text[i],
      primaryBorderColor: p.accent[i],
      secondaryColor: p.muted[i],
      tertiaryColor: p.surface[i],
      lineColor: p.secondary[i],
      textColor: p.text[i],
    } }),
    securityLevel: 'loose',
    fontFamily: 'inherit',
  });
  currentTheme = key;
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
  appearance: Appearance,
  current: () => boolean,
) {
  const result = renderTail.then(() => current() ? render(source, appearance, current) : undefined);
  renderTail = result.then(() => {}, () => {});
  return result;
}

async function render(
  source: string,
  appearance: Appearance,
  current: () => boolean,
): Promise<{ html: string; afterMount?: () => void } | undefined> {
  const id = `mdkit-mermaid-${++renderCounter}`;
  try {
    const { default: mermaid } = await import('mermaid');
    if (!current()) return;
    ensureMermaidInitialized(mermaid, appearance);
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
