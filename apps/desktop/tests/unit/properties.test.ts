import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter, editProperty, propertyKind, propertyValue, yamlHeader } from '../../src/lib/frontmatter.ts';
import { parseBlocks } from '../../src/lib/markdownBlocks.ts';
import { markdownAction } from '../../src/lib/markdownActions.ts';
import { loadShortcuts, shortcutOwner } from '../../src/lib/shortcuts.ts';

test('inserting and removing the last field leaves the exact original body and line mapping', () => {
  for (const body of ['# Title\n\nbody', '\n\n# Title\n', '']) {
    const next = editProperty(parseFrontmatter(body), 'title', '文档');
    const parsed = parseFrontmatter(next);
    assert.equal(parsed.body, body);
    assert.equal(editProperty(parsed, 'title'), body);
    if (body) assert.equal(parseBlocks(next, parsed).headings[0].line, next.split('#')[0].split('\n').length);
  }
});

test('field edits preserve comments, quoting, position and complex structures', () => {
  const raw = "# doc\ntitle: 'old' # title\ntags:\n  - first # tag\n  - second\nextra:\n  deep: [a, b]\ntext: |+\n  end\n";
  const parsed = parseFrontmatter(yamlHeader(raw) + '# Body');
  const renamed = parseFrontmatter(editProperty(parsed, 'name', 'new', 'title'));
  const edited = parseFrontmatter(editProperty(renamed, 'tags', ['one', 'two']));
  assert.match(edited.rawYaml, /# doc\nname: 'new' # title/);
  assert.match(edited.rawYaml, /one # tag/);
  assert.deepEqual(Object.keys(edited.data), ['name', 'tags', 'extra', 'text']);
  assert.deepEqual(edited.data.extra, parsed.data.extra);
  assert.equal(edited.data.text, parsed.data.text);
  assert.equal(edited.body, '# Body');
  assert.throws(() => editProperty(parsed, 'tags', 'other', 'title'), /已存在/);
});

test('invalid source cannot introduce another fence, duplicate keys or ill-formed YAML', () => {
  assert.equal(yamlHeader(''), '');
  for (const invalid of ['title: [invalid', 'title: x\n---\n# headline', 'a: 1\na: 2']) {
    assert.throws(() => yamlHeader(invalid), /第 \d+ 行/);
  }
  assert.throws(() => yamlHeader('- only a sequence'));
  const header = yamlHeader('defaults: &base {x: 1}\nmeta: *base');
  const parsed = parseFrontmatter(header + 'text');
  assert.ok(parsed.parseError);
  assert.throws(() => editProperty(parsed, 'meta', 'ignore'));
  assert.equal(yamlHeader(parsed.rawYaml), header);
});

test('typed fields reject invalid dates and non-finite numbers and leave nested collections in source', () => {
  assert.equal(propertyValue('date', '2024-02-29'), '2024-02-29');
  assert.throws(() => propertyValue('date', '2025-02-29'));
  assert.throws(() => propertyValue('number', 'Infinity'));
  assert.equal(propertyValue('number', '0'), 0);
  assert.equal(propertyValue('boolean', 'false'), false);
  assert.deepEqual(propertyValue('list', 'a,b\nc'), ['a,b', 'c']);
  assert.equal(propertyKind([{ a: 1 }]), null);
  assert.equal(propertyKind([1, 'a']), null);
  assert.equal(propertyKind('2025-10-01'), 'date');
});

test('task list conversion keeps indentation and existing checkmarks', () => {
  const input = '- [x] done\n  1. next';
  const task = markdownAction(input, 0, input.length, 'taskList')!.insert;
  assert.equal(task, '- [x] done\n  - [ ] next');
  assert.equal(markdownAction(task, 0, task.length, 'taskList')!.insert, 'done\n  next');
  assert.equal(markdownAction(task, 0, task.length, 'bulletList')!.insert, '- done\n  - next');
});

test('new commands respect shortcuts assigned before the upgrade', () => {
  const bindings = loadShortcuts({ save: 'Ctrl+;', settings: 'Ctrl+Shift+X' });
  assert.equal(shortcutOwner(bindings, 'Ctrl+;'), 'save');
  assert.equal(shortcutOwner(bindings, 'Ctrl+Shift+X'), 'settings');
  assert.equal(bindings.properties, '');
  assert.equal(bindings.strikethrough, '');
});

test('form edits preserve decimal spelling, layout, comments and body byte for byte', () => {
  for (const rate of ['1.000000000000000000001', '0.1234567890123456789012345', '1e-300']) {
    const input = "---\ntitle: 'old' # note\nrate: " + rate + "\ntags: [A,B]\nmeta: {x: 1.100000000000000001}\n---\n\n  ## Hello  \n";
    const parsed = parseFrontmatter(input);
    assert.equal(parsed.numberLiterals.get('rate'), rate);
    assert.equal(editProperty(parsed, 'title', 'new'), input.replace('old', 'new'));
    assert.equal(editProperty(parsed, 'amount', parsed.data.rate, 'rate'), input.replace('rate:', 'amount:'));
    assert.equal(editProperty(parsed, 'title'), input.replace("title: 'old' # note\n", ''));
    assert.equal(editProperty(parsed, 'ok', true), input.replace('\n---\n\n', '\nok: true\n---\n\n'));
  }
});

test('reject unsafe decimal input but allow deliberate replacement and exponent notation', () => {
  for (const value of ['1.000000000000000000001', '0.1234567890123456789012345', '1e-500']) {
    assert.throws(() => propertyValue('number', value), /YAML 源码/);
  }
  assert.equal(propertyValue('number', '0.0012300e+02'), 0.123);
  const input = '---\nrate: 1.000000000000000000001\n---\nbody';
  assert.equal(editProperty(parseFrontmatter(input), 'rate', 1, 'rate', true), '---\nrate: 1\n---\nbody');
});

test('flow map insertion, rename and deletion leave other fields intact', () => {
  const input = '---\n{title: old, tags: [A,B], n: 1.000000000000000001}\n---\nbody';
  const parsed = parseFrontmatter(input);
  assert.equal(editProperty(parsed, 'name', 'new', 'title'), input.replace('title: old', 'name: new'));
  assert.equal(editProperty(parsed, 'title'), input.replace('title: old, ', ''));
  assert.equal(editProperty(parsed, 'tags'), input.replace('tags: [A,B], ', ''));
  assert.equal(editProperty(parsed, 'ok', true), input.replace('}', ', ok: true}'));
});
