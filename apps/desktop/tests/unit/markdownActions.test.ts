import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownAction } from '../../src/lib/markdownActions.ts';
import { getEditorActionTarget, focusEditorActions, registerEditorActions } from '../../src/lib/editorActions.ts';

function apply(text: string, from: number, to: number, action: Parameters<typeof markdownAction>[3], payload?: Parameters<typeof markdownAction>[4]) {
  const edit = markdownAction(text, from, to, action, payload);
  assert.ok(edit);
  const output = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
  assert.ok(edit.anchor >= 0 && edit.head <= output.length);
  return { output, anchor: edit.anchor, head: edit.head };
}

test('bold wraps the selection and preserves its range for the next edit', () => {
  const first = apply('before word after', 7, 11, 'bold');
  assert.equal(first.output, 'before **word** after');
  assert.equal(first.output.slice(first.anchor, first.head), 'word');
  assert.equal(apply(first.output, first.anchor, first.head, 'bold').output, 'before word after');
});
test('marks selected with their delimiters can be removed', () => {
  assert.equal(apply('**bold**', 0, 8, 'bold').output, 'bold');
  assert.equal(apply('*italic*', 0, 8, 'italic').output, 'italic');
});
test('strikethrough toggles without removing nested formatting or surrounding text', () => {
  const input = '前 **旧版** 后';
  const edit = apply(input, 2, 8, 'strikethrough');
  assert.equal(edit.output, '前 ~~**旧版**~~ 后');
  assert.equal(apply(edit.output, edit.anchor, edit.head, 'strikethrough').output, input);
  assert.equal(apply(edit.output, 2, 12, 'strikethrough').output, input);
});
test('italic composes with bold instead of consuming its markers', () => {
  assert.equal(apply('**word**', 2, 6, 'italic').output, '***word***');
  assert.equal(apply('**word**', 0, 8, 'italic').output, '***word***');
  assert.equal(apply('***word***', 3, 7, 'italic').output, '**word**');
});
test('code spans and fences preserve literal backticks', () => {
  assert.equal(apply('a`b', 0, 3, 'inlineCode').output, '``a`b``');
  assert.equal(apply('```', 0, 3, 'codeBlock').output, '````\n```\n````\n\n');
  const code = apply('`literal`', 0, 9, 'inlineCode');
  assert.equal(code.output, 'literal');
  const padded = apply('`value', 0, 6, 'inlineCode');
  assert.equal(apply(padded.output, padded.anchor, padded.head, 'inlineCode').output, '`value');
  assert.equal(apply('`  spaced  `', 0, 12, 'inlineCode').output, ' spaced ');
});
test('a collapsed selection inserts a selected placeholder', () => {
  const result = apply('', 0, 0, 'bold');
  assert.equal(result.output, '**文字**');
  assert.equal(result.output.slice(result.anchor, result.head), '文字');
});
test('heading changes affect complete selected lines without consuming the next line', () => {
  assert.equal(apply('first\nsecond\nthird', 2, 13, 'heading2').output, '## first\n## second\nthird');
  assert.equal(apply('### title\nbody', 5, 5, 'heading1').output, '# title\nbody');
  assert.equal(apply('### title', 0, 9, 'paragraph').output, 'title');
});
test('the first empty line is a valid heading target', () => {
  assert.equal(apply('\nbody', 0, 0, 'heading2').output, '## \nbody');
});
test('list commands convert existing markers and toggle them off', () => {
  const source = 'one\ntwo';
  const bullets = apply(source, 0, source.length, 'bulletList').output;
  assert.equal(bullets, '- one\n- two');
  assert.equal(apply(bullets, 0, bullets.length, 'bulletList').output, source);
  assert.equal(apply(bullets, 0, bullets.length, 'orderedList').output, '1. one\n2. two');
});
test('quotes can be added and removed across lines', () => {
  const quote = apply('a\nb', 0, 3, 'blockquote').output;
  assert.equal(quote, '> a\n> b');
  assert.equal(apply(quote, 0, quote.length, 'blockquote').output, 'a\nb');
});
test('link insertion keeps the complete label and encodes destination delimiters', () => {
  assert.equal(apply('Toolbar test', 0, 12, 'link', { text: 'Toolbar test', url: 'https://example.com/a (b)' }).output,
    '[Toolbar test](https://example.com/a%20%28b%29)');
  assert.equal(apply('a[b]', 0, 4, 'link', { text: 'a[b]', url: 'https://example.com' }).output,
    '[a\\[b\\]](https://example.com)');
});
test('image insertion supports local relative paths with spaces', () => {
  assert.equal(apply('', 0, 0, 'image', { text: '图片', url: '.\\assets\\my image.png' }).output,
    '![图片](./assets/my%20image.png)');
});
test('block insertion separates surrounding text without dropping it', () => {
  const result = apply('beforeafter', 6, 6, 'table');
  assert.equal(result.output, 'before\n\n| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |\n\nafter');
  assert.equal(apply('selected', 0, 8, 'codeBlock').output, '```\nselected\n```\n\n');
});
test('empty URLs and unsupported actions do not mutate source', () => {
  assert.equal(markdownAction('text', 0, 4, 'link', { text: '', url: ' ' }), null);
  assert.equal(markdownAction('text', 0, 4, 'undo'), null);
});
test('split toolbar routes to the last focused editor of the current tab', () => {
  const target = () => ({ editHeader: () => true, run: () => true, selectedText: () => '', status: () => ({ canUndo: false, canRedo: false, bold: false, italic: false, strikethrough: false }) });
  const source = target();
  const preview = target();
  const other = target();
  const cleanups = [registerEditorActions('a', 'source', source), registerEditorActions('a', 'preview', preview), registerEditorActions('b', 'preview', other)];
  assert.equal(getEditorActionTarget('a', 'split'), preview);
  focusEditorActions('a', 'source');
  assert.equal(getEditorActionTarget('a', 'split'), source);
  assert.equal(getEditorActionTarget('b', 'split'), other);
  assert.equal(getEditorActionTarget('a', 'wysiwyg'), preview);
  cleanups.forEach((cleanup) => cleanup());
  assert.equal(getEditorActionTarget('a', 'split'), undefined);
});

test('formatting leaves outer whitespace outside the delimiters and is reversible', () => {
  for (const [action, marker] of [['italic', '*'], ['bold', '**'], ['strikethrough', '~~']] as const) {
    const input = '  alpha \t beta';
    const result = apply(input, 0, 9, action);
    assert.equal(result.output, '  ' + marker + 'alpha' + marker + ' \t beta');
    assert.equal(apply(result.output, result.anchor, result.head, action).output, input);
    assert.equal(markdownAction(input, 0, 2, action), null);
  }
});

test('toggle independent spans without stripping markers in code', () => {
  const input = '**a** and ' + '`**literal**`' + ' and **b**';
  assert.equal(apply(input, 0, input.length, 'bold').output, 'a and ' + '`**literal**`' + ' and b');
  assert.equal(apply('**a** and **b**', 0, 15, 'bold').output, 'a and b');
  assert.equal(apply('~~a~~ and ~~b~~', 0, 15, 'strikethrough').output, 'a and b');
});

test('block insertion reuses paragraph gaps without deleting existing newlines', () => {
  for (const gap of ['', '\n', '\n\n']) {
    assert.equal(apply('abc' + gap + 'tail', 3, 3, 'hr').output, 'abc\n\n---\n\ntail');
  }
  assert.equal(apply('abc\n\n\ntail', 3, 3, 'hr').output, 'abc\n\n---\n\n\ntail');
});

test('inline code refuses multiline input without flattening it', () => {
  for (const input of ['a\n\nb', 'a\r\nb', 'a\rb']) assert.equal(markdownAction(input, 0, input.length, 'inlineCode'), null);
});
