import { t } from '../i18n/index.ts';
import { ViewPlugin, type EditorView } from '@codemirror/view';
import { CodeMirrorBlock } from '@milkdown/kit/component/code-block';
import { nodeViewCtx, SchemaReady } from '@milkdown/kit/core';
import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import type { Appearance } from '../themes/palette';
import { renderMermaidDiagram } from './mermaidRenderer';

type Preview = {
  block: CodeMirrorBlock;
  apply: (html: string) => void;
  revision: number;
  renderedTheme?: Appearance;
};

// Crepe supplies a fresh apply callback for every change. Bind it to the
// mounted CodeMirror instance, which also distinguishes identical fences.
export function createMermaidPreviews(layout: () => void) {
  const previews = new Map<EditorView, Preview>();
  let theme: Appearance | undefined;

  // Milkdown destroys offscreen editors even when the ProseMirror node survives.
  const lifetime = ViewPlugin.define(view => ({
    destroy() { previews.delete(view); },
  }));

  async function refresh(view: EditorView, preview: Preview) {
    const revision = ++preview.revision;
    const appearance = theme;
    const { block, apply } = preview;
    if (appearance === undefined || preview.renderedTheme === appearance) return;
    const source = block.node.textContent;
    const current = () => previews.get(view) === preview && revision === preview.revision &&
      block.node.textContent === source && block.node.attrs.language?.toLowerCase() === 'mermaid';
    if (!source.trim() || !current()) return;
    const result = await renderMermaidDiagram(source, appearance, current);
    if (!result || !current()) return;
    preview.renderedTheme = undefined;
    apply(result.html);
    requestAnimationFrame(() => {
      if (!current()) return;
      result.afterMount?.();
      preview.renderedTheme = appearance;
      layout();
    });
  }

  const plugin: MilkdownPlugin = ctx => async () => {
    await ctx.wait(SchemaReady);
    ctx.update(nodeViewCtx, views => views.map(([name, render]) => {
      if (name !== 'code_block') return [name, render];
      return [name, (node, ...args) => {
        const block = render(node, ...args);
        if (!(block instanceof CodeMirrorBlock)) return block;
        const fallback = block.config.renderPreview;
        // Copy the shared config before the block lazily mounts its preview.
        block.config = {
          ...block.config,
          renderPreview(language, content, apply) {
            const view = block.cm;
            previews.delete(view);
            if (language.toLowerCase() !== 'mermaid') return fallback(language, content, apply);
            if (!content.trim()) {
              return '<p class="mdkit-mermaid-empty">' + t($ => $.editor.mermaidEmpty) + '</p>';
            }
            const preview = { block, apply, revision: 0 };
            previews.set(view, preview);
            void refresh(view, preview);
          },
        };
        return block;
      }];
    }));
  };

  return {
    plugin,
    lifetime,
    // Detaching a tab invalidates pending work. Reuse completed previews if
    // the tab comes back in the same theme.
    setTheme(appearance: Appearance | undefined) {
      if (theme === appearance) return;
      theme = appearance;
      previews.forEach((preview, view) => void refresh(view, preview));
    },
  };
}
