import { editorStateOptionsCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { keepTableAlignPlugin } from '@milkdown/kit/preset/gfm';
import type { Node } from '@milkdown/kit/prose/model';
import { Plugin, type Transaction } from '@milkdown/kit/prose/state';
import { ReplaceStep } from '@milkdown/kit/prose/transform';

// A closed text replacement inside one textblock cannot change any column
// attributes. Use each step's own input document, including during undo.
function textOnly(tr: Transaction) {
  return tr.steps.every((step, i) => {
    if (!(step instanceof ReplaceStep)) return false;
    const { slice, from, to } = step;
    if (slice.openStart || slice.openEnd || slice.content.childCount > 1 ||
        (slice.size && !slice.content.firstChild?.isText)) return false;
    const start = tr.docs[i].resolve(from);
    return start.parent.isTextblock && to <= start.end();
  });
}

// Rectangular pastes may replace entire cells or rows. If their positions,
// types and attributes are unchanged, the column alignment is already valid.
function sameTableLayout(before: Node, after: Node) {
  if (before.childCount !== after.childCount) return false;
  for (let i = 0; i < before.childCount; i++) {
    const table = before.child(i);
    const next = after.child(i);
    if (table === next) continue;
    if (table.type.name !== 'table' || !table.sameMarkup(next) ||
        table.childCount !== next.childCount) return false;
    for (let row = 0; row < table.childCount; row++) {
      const a = table.child(row);
      const b = next.child(row);
      if (a === b) continue;
      if (!a.sameMarkup(b) || a.childCount !== b.childCount) return false;
      for (let col = 0; col < a.childCount; col++) {
        if (!a.child(col).sameMarkup(b.child(col))) return false;
      }
    }
  }
  return true;
}

export function configureTableAlignment(ctx: Ctx) {
  ctx.update(editorStateOptionsCtx, previous => options => {
    const state = previous(options);
    const key = keepTableAlignPlugin.key();
    if (!key || !state.plugins) return state;
    const plugins = state.plugins.map(plugin => {
      const append = plugin.spec.appendTransaction;
      if (plugin.spec.key !== key || !append) return plugin;
      // Preserve plugin order, key and native repair behavior for structural
      // changes. Never mutate the shared Milkdown plugin or other sessions.
      return new Plugin({
        ...plugin.spec,
        appendTransaction(transactions, before, after) {
          if (before.doc === after.doc || transactions.every(textOnly) ||
              sameTableLayout(before.doc, after.doc)) return null;
          return append.call(this, transactions, before, after);
        },
      });
    });
    return { ...state, plugins };
  });
}
