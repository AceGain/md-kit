import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Editor, editorStateCtx, parserCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm, keepTableAlignPlugin } from '@milkdown/kit/preset/gfm';
import { EditorState } from '@milkdown/kit/prose/state';
import { configureTableAlignment } from '../../src/lib/tableAlignment.ts';

let editor, parse, plugin, native;
before(async () => {
  editor = await Editor.make().enableView(false).use(commonmark).use(gfm)
    .config(configureTableAlignment).create();
  editor.action(ctx => {
    parse = ctx.get(parserCtx);
    native = keepTableAlignPlugin.plugin();
    plugin = keepTableAlignPlugin.key().get(ctx.get(editorStateCtx));
    assert.ok(plugin && plugin !== native);
  });
});
after(() => editor.destroy());

const table = '|A|B|\n|:--|--:|\n|same|same|\n|same|same|';
function compare(action, raw = table) {
  const doc = parse(raw);
  const run = p => {
    const state = EditorState.create({doc, plugins: [p]});
    return state.applyTransaction(action(state.tr, doc.firstChild));
  };
  const expected = run(native), actual = run(plugin);
  assert.ok(actual.state.doc.eq(expected.state.doc));
  return actual;
}

test('editing text in multiple cells and undo preserve alignment', () => {
  const doc = parse(table);
  const positions = [];
  doc.descendants((node, pos) => { if (node.text === 'same') positions.push(pos); });
  const result = compare(tr => tr.insertText('中文🙂', positions[3]).delete(positions[1], positions[1]+2));
  assert.equal(result.transactions.length, 1);
  const edit = result.transactions[0], undo = result.state.tr;
  for (let i = edit.steps.length - 1; i >= 0; i--) undo.step(edit.steps[i].invert(edit.docs[i]));
  assert.ok(result.state.apply(undo).doc.eq(doc));
});

test('header changes propagate through every data row including mixed transactions', () => {
  const result = compare((tr, node) => {
    const attrs = node.firstChild.firstChild.attrs;
    return tr.insertText('x', 4).setNodeMarkup(2, null, {...attrs, alignment: 'center'});
  });
  assert.equal(result.transactions.length, 2);
  result.state.doc.firstChild.forEach(row => assert.equal(row.firstChild.attrs.alignment, 'center'));
});

test('pasting a new row still repairs its column alignment', () => {
  const row = parse('|A|B|\n|--:|:--|\n|new|row|').firstChild.lastChild;
  const result = compare((tr, node) => tr.insert(node.nodeSize - 1, row));
  assert.equal(result.transactions.length, 2);
  const updated = result.state.doc.firstChild;
  assert.equal(updated.childCount, 4);
  updated.lastChild.forEach((cell, _, i) =>
    assert.equal(cell.attrs.alignment, updated.firstChild.child(i).attrs.alignment));
});

test('row replacements with and without alignment changes match native repairs', () => {
  for (const sep of ['|:--|--:|','|--:|:--|']) {
    const row = parse('|A|B|\n'+sep+'\n|new|text|').firstChild.lastChild;
    const result = compare((tr, node) => {
      const start = node.nodeSize - 1 - node.lastChild.nodeSize;
      return tr.replaceWith(start, node.nodeSize - 1, row);
    });
    assert.equal(result.transactions.length, sep === '|:--|--:|' ? 1 : 2);
  }
});
