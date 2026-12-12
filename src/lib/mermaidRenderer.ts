import mermaid from 'mermaid';

let currentTheme: 'default' | 'dark' | null = null;
let renderCounter = 0;

function ensureMermaidInitialized(isDark: boolean) {
  const nextTheme = isDark ? 'dark' : 'default';
  if (currentTheme === nextTheme) return;
  currentTheme = nextTheme;
  mermaid.initialize({
    startOnLoad: false,
    theme: nextTheme,
    securityLevel: 'loose',
    fontFamily: 'inherit',
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function renderMermaidDiagram(
  source: string,
  isDark: boolean,
): Promise<string> {
  ensureMermaidInitialized(isDark);
  const id = `mdkit-mermaid-${++renderCounter}`;
  try {
    const { svg } = await mermaid.render(id, source.trim());
    return `<div class="mdkit-mermaid-preview">${svg}</div>`;
  } catch (err) {
    // Clean up any dangling mermaid error element created in document.body
    const orphan = document.getElementById(`d${id}`);
    orphan?.remove();
    const message =
      err instanceof Error ? err.message : 'Mermaid 语法解析失败';
    return `<div class="mdkit-mermaid-error"><strong>Mermaid 渲染错误</strong><pre>${escapeHtml(message)}</pre></div>`;
  }
}
