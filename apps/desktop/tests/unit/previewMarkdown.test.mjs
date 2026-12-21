import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Editor, parserCtx, remarkCtx, serializerCtx, preserveSourceCtx, sourceParserCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { EditorState } from '@milkdown/kit/prose/state';
import { changedBlocks, patchPreviewBlock } from '../../src/lib/previewMarkdown.ts';

let editor, parse, load, codec;
before(async () => {
  editor = await Editor.make().enableView(false)
    .config(ctx => ctx.set(preserveSourceCtx, true))
    .use(commonmark).use(gfm).create();
  editor.action(ctx => {
    parse = ctx.get(parserCtx);
    codec = { parse, remark: ctx.get(remarkCtx), serialize: ctx.get(serializerCtx), removedRows: new WeakMap() };
    load = text => ctx.get(sourceParserCtx)(text).source;
  });
});
after(() => editor.destroy());

function patch(source, doc, parser = parse) {
  const before = source.doc;
  const changes = changedBlocks(before, doc);
  if (!changes) return null;
  for (const index of changes) {
    source = patchPreviewBlock(source, before, doc, index, { ...codec, parse: parser });
    if (!source) return null;
  }
  return source;
}

test('reparses only the edited paragraph, keeping raw markup, gaps and detached references', () => {
  const text = 'Title\n=====\n\n\n\n*   item\n\n## Next\n\n__bold__ and plain\n\n' +
    'Read [this][id].\n\n[id]: https://example.com\n\n~~~ts\nconst x = 1;\n~~~\n\n' +
    '|a|b|\n|-|:-:|\n|1|2|\n\nlast';
  const original = load(text);
  const updated = text.replace('bold', '中文🙂bold');
  const expected = load(updated);
  const calls = [];
  const result = patch(original, expected.doc, raw => {
    calls.push(raw);
    return parse(raw);
  });
  assert.deepEqual(calls, ['__中文🙂bold__ and plain']);
  assert.equal(result.source, updated);
  assert.deepEqual(result.blocks, expected.blocks);
  assert.deepEqual(result.detached, expected.detached);
  assert.equal(original.source, text);
  const last = patch(result, parse(updated + 'z'));
  assert.equal(last.source, updated + 'z');
  assert.equal(patch(last, expected.doc).source, updated);
});

test('multiple changed ranges and duplicate paragraphs keep offsets and final blank lines', () => {
  const original = load('same\n\nsame\n\n\n\nsame\n\n');
  const expected = load('xsame\n\nsame\n\n\n\nsam\n\n');
  const result = patch(original, expected.doc);
  assert.equal(result.source, expected.source);
  assert.deepEqual(result.blocks, expected.blocks);
  assert.equal(patch(result, original.doc).source, original.source);
});

test('literal Markdown syntax typed in preview cannot silently change meaning', () => {
  const original = load('text');
  const state = EditorState.create({ doc: original.doc });
  for (const literal of ['# Heading', '**bold**', '[link](url)', '- bullet', 'a\nb']) {
    const doc = state.tr.insertText(literal, 1, 5).doc;
    assert.equal(patch(original, doc), null);
  }
  assert.equal(patch(original, parse('next'), () => { throw Error('bad parse'); }), null);
});

test('missing ranges, references, changed marks and structural edits defer to Milkdown', () => {
  const original = load('one\n\ntwo');
  for (const text of ['one', 'one\n\n**two**', 'one\n\n# two', 'one\n\ntwo\n\nthree']) {
    assert.equal(patch(original, parse(text)), null);
  }
  assert.equal(patch({ ...original, blocks: null }, parse('one\n\nnew')), null);
  const refs = 'See [this][id]\n\n[id]: https://example.com';
  assert.equal(patch(load(refs), parse('x' + refs)), null);
  assert.equal(patch(original, parse('one\n\nnew'), () => parse('different')), null);
});

test('first focus and a debounced table header edit retain the original table syntax', () => {
  const text = '| HeadingA | HeadingB |\n| :--- | ---: |\n| row0 | abcdefghij z |';
  const source = load(text);
  const edited = text.replace('HeadingA', 'HeZadingA');
  const blank = () => source.doc.type.schema.nodes.paragraph.create();
  const tail = blank();
  const placeholders = new WeakSet([tail]);
  const append = (doc, node) => doc.copy(doc.content.addToEnd(node));
  const focus = append(source.doc, tail);
  const after = append(parse(edited), tail);
  assert.deepEqual(changedBlocks(source.doc, focus, placeholders), []);
  assert.deepEqual(changedBlocks(source.doc, after, placeholders), [0]);
  const patched = patchPreviewBlock(source, source.doc, after, 0, codec);
  assert.equal(patched.source, edited);
  assert.equal(patchPreviewBlock(patched, after, focus, 0, codec).source, text);
  // An explicit new block, a filled placeholder, or another blank line must survive.
  assert.equal(changedBlocks(source.doc, append(source.doc, blank()), placeholders), null);
  assert.equal(changedBlocks(source.doc, parse(text + '\n\nnext'), placeholders), null);
  assert.equal(changedBlocks(source.doc, append(focus, blank()), placeholders), null);
});

test('the trailing editor placeholder after a table does not invalidate source positions', () => {
  const text = 'hello\n\n|a|b|\n|-|-|\n|1|2|';
  const source = load(text);
  const appendPlaceholder = doc => doc.copy(doc.content.addToEnd(doc.type.schema.nodes.paragraph.create()));
  const before = appendPlaceholder(source.doc);
  const after = appendPlaceholder(parse('x' + text));
  assert.deepEqual(changedBlocks(before, after), [0]);
  const result = patchPreviewBlock(source, before, after, 0, codec);
  assert.equal(result.source, 'x' + text);
  assert.ok(result.doc.eq(parse('x' + text)));
});

function exactPatch(input, expected) {
  const before = load(input);
  const target = load(expected);
  const calls = [];
  const updated = patch(before, target.doc, value => {
    calls.push(value);
    return parse(value);
  });
  assert.equal(updated?.source, expected);
  assert.deepEqual(updated.blocks, target.blocks);
  assert.deepEqual(updated.detached, target.detached);
  assert.ok(updated.doc.eq(target.doc));
  return calls;
}

test('nested list, task, quote and repeated table cell edits preserve untouched syntax', () => {
  const text = 'Title\n=====\n\n\n\n-   same\n    - __same__\n-   same\n\n' +
    '1) one\n2) two\n\n> quoted\n\n|name|value|\n|:--|--:|\n|same|same|\n|b|a\\|b|\n\n' +
    '[link][id]\n\n[id]: https://example.com\n';
  const expected = text.replace('__same__', '__中文🙂same__').replace('two','two!').replace('quoted','quote')
    .replace('|same|same|','|same|second|').replace('a\\|b', 'a\\|b\\|c');
  const calls = exactPatch(text, expected);
  assert.equal(calls.length, 4);
  assert.ok(calls.every(block => !block.includes('Title')));
  exactPatch(expected, text);
  const tasks = '- [ ] same\n- [X] same\n\n[link][id]\n\n[id]: /a';
  exactPatch(tasks, tasks.replace('[ ]', '[x]'));
});

test('insert and remove table rows and list items without normalizing surviving lines', () => {
  const table = '|a|b|\n|:-|-:|\n|foo|bar|\n|foo|baz|';
  const list = '*   start\n*   last';
  for (const [raw, wanted] of [
    [table, table.replace('|foo|baz|','|new|row|\n|foo|baz|')],
    [table, table + '\n|new|row|'],
    [list, '*   start\n*   new\n*   last'],
    [list, '*   first\n' + list],
  ]) {
    const next = load(wanted);
    const result = patch(load(raw), next.doc);
    assert.ok(result && parse(result.source).eq(next.doc), wanted);
    assert.ok(raw.split('\n').every(line => result.source.split('\n').includes(line)));
    exactPatch(result.source, raw);
  }
  exactPatch('|h|v|\n|-|-|\n|x|  |','|h|v|\n|-|-|\n|x|abc  |');
});

test('fenced code preserves info strings, indentation, blank lines and grows conflicting fences', () => {
  const text = '~~~js title=demo  \nlet a = 1;\n\n~~~  \n\nAfter\n';
  exactPatch(text, text.replace('a = 1;', 'a = 2;\n// 中文'));
  exactPatch(text, text.replace('~~~js', '~~~~js').replace('let a', '~~~\nlet a').replace('~~~  \n', '~~~~  \n'));
  exactPatch('  ```ts\n  x\n  ```', '  ```ts\n  x\n  y\n  ```');
  exactPatch('~~~\n~~~', '~~~\nhi\n~~~');
  exactPatch('~~~\nhi\n~~~', '~~~\n~~~');
});

test('editing one block in the desktop fixture parses only the changed block', () => {
  const paragraph = 'a simple sentence about writing and editing markdown. '.repeat(4).trimEnd();
  const chapter = '## A heading\n\n' + (paragraph + '\n\n').repeat(5);
  for (const [prefix, suffix] of [
    ['-   first item\n-   editTarget text\n    - nested child\n-   final ', ''],
    ['|key|value|\n|:--|--:|\n|first|editTarget text|\n|last|', '|'],
    ['~~~text\nfirst line\neditTarget text\nlast line\n', '\n~~~'],
  ]) {
    const block = prefix.padEnd(paragraph.length - suffix.length, 'a') + suffix;
    const raw = chapter.repeat(10).replace(paragraph, block);
    assert.equal(raw.length, 10990);
    const calls = exactPatch(raw, raw.replace('editTarget', 'xeditTarget'));
    assert.deepEqual(calls, [block.replace('editTarget', 'xeditTarget')]);
  }
});

test('rejects unsafe container patches without publishing partial edits', () => {
  const raw = '-   first\n-   second\n\n|a|b|\n|-|-|\n|x|y|\n\n~~~js\ncode\n~~~';
  const original = load(raw);
  const updated = parse(raw.replace('first', 'edited').replace('|x|y|', '|x|**bold**|'));
  assert.equal(patch(original, updated), null);
  assert.equal(original.source, raw);
  const refs = '- [label][ref]\n- item\n\n[ref]: https://example.com';
  assert.equal(patch(load(refs), parse(refs.replace('item', 'other'))), null);
  const unclosed = load('~~~js\ncode');
  assert.equal(patch(unclosed, parse('~~~js\nedited')), null);
  const tooMany = Array(9).fill('> note').join('\n\n');
  assert.equal(patch(load(tooMany), parse(tooMany.replaceAll('note', 'changed'))), null);
});

test('deleting either identical row retains the spacing of the actual survivor', () => {
  const header = '|a|b|\n|-|-|\n';
  const lines = ['|X|Y|', '| X | Y |'];
  const original = load(header + lines.join('\n'));
  const table = original.doc.firstChild;
  for (const index of [1, 2]) {
    const start = 1 + table.child(0).nodeSize + (index === 2 ? table.child(1).nodeSize : 0);
    const state = EditorState.create({ doc: original.doc });
    const updated = state.tr.delete(start, start + table.child(index).nodeSize).doc;
    const result = patch(original, updated);
    assert.equal(result.source, header + lines[2 - index]);
    assert.equal(patch(result, original.doc).source, original.source);
    assert.deepEqual(result.blocks, load(result.source).blocks);
  }
});

test('large tables validate only the changed row with the original header and alignment', () => {
  const header = '|name|value|\n|:--|--:|\n';
  const lines = Array.from({ length: 240 }, () => '|  duplicate  |same\\|value|');
  const raw = 'Before\n\n' + header + lines.join('\n') + '\n\nAfter\n';
  for (const index of [0, 120, lines.length - 1]) {
    const changed = lines.slice();
    changed[index] = '|  duplicate  |中🙂same\\|value|';
    const expected = 'Before\n\n' + header + changed.join('\n') + '\n\nAfter\n';
    const calls = exactPatch(raw, expected);
    assert.deepEqual(calls, [header + lines[index], header + changed[index]]);
    exactPatch(expected, raw);
  }
  const both = lines.slice();
  both[2] = '|  a  |b|';
  both[80] = '|  c  |d|';
  exactPatch(raw, raw.replace(lines.join('\n'), both.join('\n')));
});

test('literal code preserves whitespace and only ambiguous fences require a full reparse', () => {
  const payload = '  test\tline  \n'.repeat(500);
  const md = text => 'Before\n\n~~~text title=keep  \n' + text + '\n~~~~  \n\nAfter';
  for (const change of ['中🙂', '\n', '   ', '\t', 'last\n\n', 'test\n  line\n', '```\nmore']) {
    const updated = md(payload + change);
    const calls = exactPatch(md(payload), updated);
    if (!change.includes('`')) assert.deepEqual(calls, []);
    exactPatch(updated, md(payload));
  }
  const conflict = md(payload + '~~~').replace('~~~text', '~~~~text');
  assert.equal(exactPatch(md(payload), conflict).length, 1);
  const unclosed = load('~~~js\n' + payload);
  assert.equal(patch(unclosed, parse('~~~js\nx' + payload)), null);
});

test('large code and row edits retain detached definitions and following block offsets', () => {
  const raw = '~~~text\n' + 'x\n'.repeat(3000) + '~~~\n\n' +
    '|x|y|\n|-|-|\n' + '|a|b|\n'.repeat(800) + '\nRead [note][id]\n\n[id]: /text\n';
  const next = raw.replace('x\nx', '中文\nx').replace('|a|b|', '|aa|bb|');
  exactPatch(raw, next);
  exactPatch(next, raw);
});

test('large table header, mixed edits and 8/9/100/500 cells preserve every untouched byte', () => {
  const rows = Array.from({length: 600}, (_,i) => '|  row '+i+'  | Hello  |');
  const doc = (header, data) => 'Before\n\n|  name  |'+header+'|\n|:--|--:|\n' +
    data.join('\n') + '\n\nAfter\n\n[ref]: /url\n';
  const raw = doc('value', rows);
  for (const count of [0, 8, 9, 100, 500]) {
    const changed = rows.map((row,i) => i < count ? row.replace('Hello', '世界42 Hello') : row);
    const edited = doc('改value', changed);
    for (const [a,b] of [[raw,edited],[edited,raw]]) {
      const calls = exactPatch(a,b);
      assert.ok(calls.length <= 2 && calls.every(c => c.length < 100));
    }
  }
});

test('compact round-trip covers escaped separators, formatting and simultaneous header edits', () => {
  const rows = Array.from({length: 250}, (_,i) => '| value |__data'+i+'__ a\\|b |');
  const doc = (h, arr) => '|  key |'+h+'|\n|:--|--:|\n'+arr.join('\n');
  const raw = doc('name',rows);
  const updated = doc('new\\|name',rows.map((r,i) => i%20 === 0 ? r.replace('data','改data') : r));
  const calls = exactPatch(raw,updated);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(t => t.length < 1000));
  exactPatch(updated,raw);
});

test('optional outer pipes and repeated values stay in the correct column', () => {
  const lines=Array.from({length:400},()=> 'same  |  same');
  const raw='first | second\n:--|--:\n'+lines.join('\n');
  const updated=raw.replaceAll('same  |  same','same  |  中文same');
  assert.deepEqual(exactPatch(raw,updated),[]);
  assert.deepEqual(exactPatch(updated,raw),[]);
});

test('a single blank line after YAML does not trigger formatting of the first table', () => {
  const prefix='\n| key | value |\n|:--|--:|\n';
  const lines=Array.from({length:600},(_,i)=>'| row '+i+' |  cell'+i+'text  |');
  const end='\n\nAfter\n-----\n\n[link][id]\n\n[id]: /ref';
  const raw=prefix+lines.join('\n')+end;
  const edited=prefix.replace('value','改value')+
    lines.map((row,i)=>i<500?row.replace('cell','改cell'):row).join('\n')+end;
  assert.ok(exactPatch(raw,edited).every(t=>t.length<100));
  exactPatch(edited,raw);
});
