import { nodeViewCtx, SchemaReady, type Editor } from '@milkdown/kit/core';
import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import { insertTableInputRule, wrapInTaskListInputRule } from '@milkdown/kit/preset/gfm';
import { $remark } from '@milkdown/kit/utils';
import type { MarkdownExtensions } from '../types/editor';
import { configurePastedHtml } from './pastedHtml';
import { configureTableAlignment } from './tableAlignment';

// Keep the image node and its original attributes for serialization. An empty
// proxy URL would show an upload form in place of an existing local image.
const showRelativeImagePaths: MilkdownPlugin = (ctx) => async () => {
  await ctx.wait(SchemaReady);
  ctx.update(nodeViewCtx, (views) => views.map(([name, render]) => {
    if (name !== 'image' && name !== 'image-block') return [name, render];
    return [name, (node, ...args) => {
      const src = String(node.attrs.src ?? '').trim();
      if (src && !/^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(src)) {
        const dom = document.createElement(node.isInline ? 'code' : 'p');
        dom.textContent = '![' + (node.attrs.alt ?? '') + '](' + src + ')';
        return { dom };
      }
      const view = render(node, ...args);
      // Re-evaluate the path when an empty image receives an upload or URL.
      const update = view.update;
      if (update) {
        view.update = (next, ...rest) =>
          next.attrs.src === node.attrs.src && update.call(view, next, ...rest);
      }
      return view;
    }];
  }));
};

export async function configureMarkdownExtensions(editor: Editor, extensions: MarkdownExtensions) {
  if (!extensions.relativeImages) editor.use(showRelativeImagePaths);
  if (extensions.tables) editor.config(configureTableAlignment);
  editor.config((ctx) => configurePastedHtml(ctx, extensions.tables));

  // Crepe always installs GFM. Disable the corresponding micromark constructs
  // and typing shortcuts without changing ordinary lists or strikethrough.
  const disabled: string[] = [];
  const rules = [];
  if (!extensions.tables) {
    disabled.push('table');
    rules.push(insertTableInputRule);
  }
  if (!extensions.taskLists) {
    disabled.push('tasklistCheck');
    rules.push(wrapInTaskListInputRule);
  }
  if (!disabled.length) return;
  editor.use($remark('mdkitMarkdownExtensions', () => function () {
    const data = this.data();
    data.micromarkExtensions ??= [];
    data.micromarkExtensions.push({ disable: { null: disabled } });
  }));
  await editor.remove(rules);
}
