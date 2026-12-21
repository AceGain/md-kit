import { createBlockParser, parseBlocks } from '../../src/lib/markdownBlocks.ts';
import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import { mockIPC } from '@tauri-apps/api/mocks';
import { editProperty, extractOutlineFromMarkdown, parseFrontmatter, propertyKind, propertyValue } from '../../src/lib/frontmatter.ts';
import { dirtyTabs, registerEditor, selectTabLabels, useEditorStore as store, watchAutoSave } from '../../src/store/useEditorStore.ts';

globalThis.window = globalThis;
globalThis.isTauri = true;
const state = store.getState;
const current = () => state().tabs.find(t => t.id === state().activeTabId);
const edit = text => state().updateTabContent(current().id, text, current().revision);

beforeEach(() => {
  store.setState(store.getInitialState(), true);
  mockIPC(() => null);
});

test('integrated title bar is opt-in and layout changes preserve open documents', () => {
  assert.equal(state().settings.integratedTitleBar, false);
  state().createNewTab();
  edit('Unsaved draft');
  const { tabs, activeTabId, recentTabIds } = state();
  state().updateSettings({ integratedTitleBar: true });
  assert.equal(state().settings.integratedTitleBar, true);
  assert.equal(state().tabs, tabs);
  assert.equal(state().activeTabId, activeTabId);
  assert.equal(state().recentTabIds, recentTabIds);
  state().resetSettings();
  assert.equal(state().settings.integratedTitleBar, false);
  assert.equal(current().content, 'Unsaved draft');
});

test('YAML preview defaults on and hiding it preserves existing and new frontmatter', () => {
  state().createNewTab();
  assert.equal(state().settings.showYamlInPreview, true);
  const original = current().content;
  state().updateSettings({ showYamlInPreview: false });
  assert.equal(state().settings.showYamlInPreview, false);
  assert.equal(current().content, original);
  state().createNewTab();
  assert.equal(parseFrontmatter(current().content).hasFrontmatter, true);
  state().resetSettings();
  assert.equal(state().settings.showYamlInPreview, true);
});

test('tab history tracks activation independently of position and removes closed tabs', async () => {
  mockIPC(() => '');
  state().createNewTab();
  const a = current().id;
  await state().openFileByPath('C:/docs/README.md');
  const b = current().id;
  await state().openFileByPath('C:/app/README.md');
  const c = current().id;
  assert.deepEqual(selectTabLabels(state()).map(tab => tab.directory), [undefined, 'C:/docs/', 'C:/app/']);
  state().createNewTab();
  const d = current().id;
  await state().openFileByPath('C:/docs/README.md');
  const order = state().recentTabIds;
  assert.deepEqual(order, [b, d, c, a]);
  state().selectTab(d, order);
  state().selectTab(c, order);
  assert.deepEqual(state().recentTabIds, [c, b, d, a]);
  assert.deepEqual(state().tabs.map(t => t.id), [a, b, c, d]);
  state().closeTab(b);
  assert.equal(selectTabLabels(state())[1].directory, undefined);
  assert.deepEqual(state().recentTabIds, [c, d, a]);
  state().closeTab(c);
  assert.deepEqual(state().recentTabIds, [d, a]);
  state().closeTab(d);
  state().closeTab(a);
  assert.deepEqual(state().recentTabIds, []);
});

test('batch close flushes drafts, cancels atomically and preserves tabs opened during confirmation', async () => {
  mockIPC(() => 'saved');
  for (const name of ['a', 'b', 'c']) await state().openFileByPath(name + '.md');
  const [a, b, c] = state().tabs;
  const dispose = registerEditor(c.id, () => edit('unsaved'));
  const targets = [a.id, c.id];
  state().requestCloseTabs(targets);
  dispose();
  assert.deepEqual(state().pendingCloseTabIds, targets);
  assert.equal(state().tabs.length, 3);
  state().cancelCloseTab();
  assert.deepEqual(state().pendingCloseTabIds, []);
  assert.equal(current().content, 'unsaved');
  state().requestCloseTabs(targets);
  await state().openFileByPath('new.md');
  const opened = current().id;
  state().closeTabs(state().pendingCloseTabIds);
  assert.deepEqual(state().tabs.map(tab => tab.id), [b.id, opened]);
  assert.deepEqual(state().recentTabIds, [opened, b.id]);
  assert.equal(state().activeTabId, opened);
  assert.deepEqual(state().pendingCloseTabIds, []);
});

test('batch close waits for writes and rechecks every target after saving', async () => {
  const gate = Promise.withResolvers();
  mockIPC(cmd => cmd === 'read_text_file' ? 'saved' : gate.promise);
  for (const name of ['a', 'b', 'c', 'd']) await state().openFileByPath(name + '.md');
  const [a, b, c, d] = state().tabs;
  state().selectTab(b.id);
  edit('new');
  const writing = state().saveTabById(b.id);
  state().requestCloseTabs([b.id, c.id]);
  assert.equal(state().tabs.length, 4);
  state().updateTabContent(c.id, 'changed during write', c.revision);
  gate.resolve();
  await writing;
  assert.deepEqual(state().pendingCloseTabIds, [b.id, c.id]);
  await state().saveTabById(c.id);
  state().requestCloseTabs(state().pendingCloseTabIds);
  assert.deepEqual(state().tabs.map(tab => tab.id), [a.id, d.id]);
  assert.equal(state().activeTabId, d.id);
  assert.deepEqual(state().recentTabIds, [d.id, a.id]);
  state().requestCloseTabs([a.id, d.id]);
  assert.deepEqual(state().tabs, []);
  assert.equal(state().activeTabId, null);
});

test('flush before switching and ignore stale or closed document callbacks', () => {
  state().createNewTab();
  const { id, revision } = current();
  const dispose = registerEditor(id, () => state().updateTabContent(id, 'last input', revision));
  state().createNewTab();
  dispose();
  const template = current().content;
  state().updateTabContent(id, 'stale preview', revision);
  assert.equal(state().tabs[0].content, 'last input');
  assert.equal(current().content, template);
  assert.equal(dirtyTabs().length, 2);
  state().requestCloseTab(id);
  assert.deepEqual(state().pendingCloseTabIds, [id]);
  state().closeTab(id);
  state().updateTabContent(id, 'too late', revision + 1);
  assert.equal(current().content, template);
});

test('save completion only marks the snapshot as saved and close rechecks it', async () => {
  const gate = Promise.withResolvers();
  mockIPC(cmd => cmd === 'read_text_file' ? '' : gate.promise);
  await state().openFileByPath('a.md');
  edit('A');
  const saving = state().saveActiveFile();
  edit('AB');
  gate.resolve();
  await saving;
  assert.equal(current().savedContent, 'A');
  state().requestCloseTab(current().id);
  assert.deepEqual(state().pendingCloseTabIds, [current().id]);
  await state().saveActiveFile();
  state().requestCloseTab(current().id);
  assert.equal(state().tabs.length, 0);
});

test('sequential saves, failed write, cancelled Save As and workspace refresh', async () => {
  const writes = [];
  let scans = 0;
  let path = null;
  let fail = false;
  const gate = Promise.withResolvers();
  mockIPC((cmd, args) => {
    if (cmd === 'read_text_file') return '';
    if (cmd === 'read_dir_tree') { scans++; return []; }
    if (cmd === 'plugin:dialog|save') return path;
    if (cmd === 'write_text_file') {
      if (fail) throw new Error('disk');
      writes.push(args.content);
      return gate.promise;
    }
  });
  store.setState({ workspaces: [{ path: '/work', tree: [] }] });
  await state().openFileByPath('/work/a.md');
  edit('A');
  const one = state().saveActiveFile();
  edit('AB');
  const two = state().saveActiveFile();
  assert.deepEqual(writes, ['A']);
  gate.resolve();
  await Promise.all([one, two]);
  assert.deepEqual(writes, ['A', 'AB']);
  assert.equal(scans, 0);
  edit('ABC');
  fail = true;
  await assert.rejects(state().saveActiveFile(), /disk/);
  assert.equal(await state().saveActiveFile(true), null);
  assert.equal(current().savedContent, 'AB');
  fail = false;
  path = '/work/b.md';
  await state().saveActiveFile(true);
  assert.equal(scans, 1);
  assert.equal(current().filePath, path);
});

test('auto-save follows the original file across tab switches, preserving line endings', async () => {
  const writes = [];
  mockIPC((cmd, args) => {
    if (cmd === 'read_text_file') return args.path === 'a.md' ? 'first\r\nsecond\r\n' : 'first\nsecond';
    if (cmd === 'write_text_file') writes.push({ path: args.path, content: args.content });
  });
  state().updateSettings({ autoSave: true });
  const errors = [];
  const stop = watchAutoSave(message => errors.push(message));
  try {
    for (const file of ['a.md', 'b.md']) {
      await state().openFileByPath(file);
      edit('X' + current().content);
    }
    state().createNewTab();
    await new Promise(resolve => setTimeout(resolve, 1650));
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, [
      { path: 'a.md', content: 'Xfirst\r\nsecond\r\n' },
      { path: 'b.md', content: 'Xfirst\nsecond' },
    ]);
  } finally { stop(); }
});

test('old search responses cannot overwrite newer queries or restore cleared results', async () => {
  const requests = new Map();
  store.setState({ workspaces: [{ path: '/work' }] });
  mockIPC((_, { query }) => {
    const gate = Promise.withResolvers();
    requests.set(query, gate);
    return gate.promise;
  });
  const old = state().runWorkspaceSearch('old');
  const latest = state().runWorkspaceSearch('new');
  requests.get('new').resolve([{ path: 'new.md', line: 59 }]);
  await latest;
  requests.get('old').resolve([]);
  await old;
  assert.equal(state().searchHits[0].path, 'new.md');
  const pending = state().runWorkspaceSearch('pending');
  state().setSearchQuery('');
  requests.get('pending').resolve([{ path: 'obsolete.md' }]);
  await pending;
  assert.deepEqual(state().searchHits, []);
  assert.equal(state().isSearching, false);
});

test('YAML preserves comments, data types, comma-containing elements and body', () => {
  let text = '---\n# notes\nn: 100 # units\nobj: {name: Alice}\nlist: ["a,b", "c"]\nflag: "false"\n---\n\nBody\n';
  text = editProperty(parseFrontmatter(text), 'obj', {name: 'Bob'});
  for (const [k, input] of Object.entries({n: '101', list: 'a,b\nz', flag: 'true'})) {
    const parsed = parseFrontmatter(text);
    text = editProperty(parsed, k, propertyValue(propertyKind(parsed.data[k]), input));
  }
  assert.match(text, /# notes/);
  assert.match(text, /# units/);
  assert.equal(parseFrontmatter(text).body, '\nBody\n');
  assert.deepEqual(parseFrontmatter(text).data, {n: 101, obj: {name: 'Bob'}, list: ['a,b','z'], flag: 'true'});
  assert.throws(() => editProperty(parseFrontmatter('---\nbroken: [\n---\nBody'), 'new', 'x'));
  assert.throws(() => propertyValue('number', 'abc'));
});

test('source headings keep raw line numbers, setext headings, duplicates and C#', () => {
  const md = '---\nx: 1\n---\nTitle\n=====\n\n# C#\n~~~~\n~~~\n# fake\n~~~~\n## Title ##\n';
  const headings = extractOutlineFromMarkdown(md);
  assert.deepEqual(headings.map(h => [h.label, h.line, h.level]), [
    ['Title', 4, 1], ['C#', 7, 1], ['Title', 12, 2],
  ]);
  assert.equal(new Set(headings.map(h => h.id)).size, 3);
  assert.deepEqual(extractOutlineFromMarkdown('Plain text'), []);
});

test('auto-save failure reports the error and leaves the document dirty', async () => {
  mockIPC(cmd => {
    if (cmd === 'read_text_file') return 'before';
    throw new Error('disk full');
  });
  await state().openFileByPath('fail.md');
  state().updateSettings({ autoSave: true });
  const errors = [];
  const stop = watchAutoSave(message => errors.push(message));
  try {
    edit('after');
    await new Promise(resolve => setTimeout(resolve, 1650));
    assert.match(errors[0], /fail.md.*disk full/);
    assert.equal(current().savedContent, 'before');
    assert.equal(dirtyTabs()[0].content, 'after');
  } finally { stop(); }
});

test('closing after an undo waits for the earlier write to settle', async () => {
  const gate = Promise.withResolvers();
  mockIPC(cmd => cmd === 'read_text_file' ? 'before' : gate.promise);
  await state().openFileByPath('a.md');
  edit('after');
  const writing = state().saveActiveFile();
  edit('before');
  const id = current().id;
  state().requestCloseTab(id);
  assert.equal(current().id, id);
  gate.resolve();
  await writing;
  assert.deepEqual(state().pendingCloseTabIds, [id]);
  assert.equal(current().savedContent, 'after');
});

test('editing one property preserves the trailing lines of a literal YAML block', () => {
  const parsed = parseFrontmatter('---\nn: 1\nm: |+\n  text\n\n\n---\nBody');
  const updated = editProperty(parsed, 'n', 2);
  assert.deepEqual(parseFrontmatter(updated).data, { n: 2, m: 'text\n\n\n' });
});

test('reusing the line map never hides a heading, syntax or line number change', () => {
  const cached = createBlockParser();
  const check = text => {
    const front = parseFrontmatter(text);
    const result = cached(text, front);
    assert.deepEqual(result, parseBlocks(text, front));
    return result;
  };
  const doc = '# Header\n\n' + 'A line of text.\n\n'.repeat(400) + 'Next\n====\n';
  const first = check(doc);
  assert.equal(check(doc.replace('A line','中文 line')), first);
  assert.equal(check(doc), first);
  assert.equal(check(doc.replace(/text\.\n\nNext/, 'new.\n\nNext')), first);
  for (const change of ['# Heading', '1. item', 'a\n===', 'a\nb', '', '> quote', '  a', '---', '<!--']) {
    check(doc.replace('A line of text.', change));
    check(doc);
  }
  check('---\nx: 1\n---\n' + doc);
  check('---\nx: 1\ny: 2\n---\n' + doc);
  check(doc.replace('Header', 'Other'));
  check(doc.replace('Next', 'Changed'));
  check(doc.replace('====', '----'));
  check('one\n');
  check('one');
  check('a\n\n');
  check('ab\n\n');
});

test('mixed LF, CRLF and CR and UTF-8 BOM survive saves, inserts, deletes and reopening', async () => {
  let disk = '\uFEFFalpha\r\nbeta\ngamma\rdelta';
  mockIPC((cmd, args) => {
    if (cmd === 'read_text_file') return disk;
    if (cmd === 'write_text_file') {
      assert.equal(args.expected, disk);
      disk = args.content;
    }
  });
  await state().openFileByPath('mixed.md');
  assert.equal(current().content, 'alpha\nbeta\ngamma\ndelta');
  await state().saveActiveFile();
  assert.equal(disk, '\uFEFFalpha\r\nbeta\ngamma\rdelta');
  edit('X' + current().content);
  await state().saveActiveFile();
  assert.equal(disk, '\uFEFFXalpha\r\nbeta\ngamma\rdelta');
  edit('Xalpha\nadded\nbeta\ngamma\ndelta');
  await state().saveActiveFile();
  assert.equal(disk, '\uFEFFXalpha\r\nadded\r\nbeta\ngamma\rdelta');
  edit('Xalpha\nadded\ngamma\ndelta');
  await state().saveActiveFile();
  assert.equal(disk, '\uFEFFXalpha\r\nadded\r\ngamma\rdelta');
  state().closeTab(current().id);
  await state().openFileByPath('mixed.md');
  assert.equal(current().content, 'Xalpha\nadded\ngamma\ndelta');
});

test('queued saves compare the previous disk bytes and a conflict keeps edits dirty', async () => {
  let disk = 'A\r\nB\nC\r\n';
  mockIPC((cmd, args) => {
    if (cmd === 'read_text_file') return disk;
    if (cmd === 'write_text_file') {
      if (args.expected !== undefined && args.expected !== disk) throw Error('conflict');
      disk = args.content;
    }
    if (cmd === 'plugin:dialog|save') return 'copy.md';
  });
  await state().openFileByPath('file.md');
  edit('A1\nB\nC\n');
  const first = state().saveActiveFile();
  edit('A1\nB2\nC\n');
  await Promise.all([first, state().saveActiveFile()]);
  assert.equal(disk, 'A1\r\nB2\nC\r\n');
  disk = 'external';
  edit('A1\nB2\nC3\n');
  await assert.rejects(state().saveActiveFile(), /conflict/);
  assert.equal(disk, 'external');
  assert.notEqual(current().content, current().savedContent);
  assert.equal(await state().saveActiveFile(true), 'copy.md');
  assert.equal(disk, 'A1\r\nB2\nC3\r\n');
});

test('unchanged legacy CR and empty BOM files round-trip', async () => {
  for (const raw of ['A\rB\r', '\uFEFF', '\uFEFFx\r\n\r\n', 'A\nB\r\nC\n']) {
    let written;
    mockIPC((cmd, args) => {
      if (cmd === 'read_text_file') return raw;
      if (cmd === 'write_text_file') written = args.content;
    });
    await state().openFileByPath('cr.md');
    edit('X' + current().content);
    await state().saveActiveFile();
    assert.equal(written, raw.startsWith('\uFEFF') ? '\uFEFFX' + raw.slice(1) : 'X' + raw);
    state().closeTab(current().id);
  }
});

test('editing repeated lines retains each separator even for large mixed files', async () => {
  const {diskFormat, diskText} = await import('../../src/lib/lineEndings.ts');
  for (const raw of ['same\r\nsame\nsame\r\n', 'same\r\nsame\nsame\r'.repeat(1500)]) {
    const input={...diskFormat(raw),savedContent:raw.replace(/\r\n?/g,'\n')};
    for (const index of [0,1,2]) {
      const expected=raw.split(/(\r\n?|\n)/).map((token,i)=>i===index*2?'X'+token:token).join('');
      assert.equal(await diskText(input,expected.replace(/\r\n?/g,'\n')),expected);
    }
  }
});

test('workspace search ignores disk hits for open files and uses edits made during the scan', async () => {
  const gate = Promise.withResolvers();
  let excluded;
  mockIPC((cmd, args) => {
    if (cmd === 'read_text_file') return 'old';
    if (cmd === 'search_workspace') { excluded = args.exclude; return gate.promise; }
  });
  const path = 'C:/notes/a.md';
  await state().openFileByPath(path);
  store.setState({ workspaces: [{ name: 'notes', path: 'C:/notes', tree: [] }] });
  const pending = state().runWorkspaceSearch('needle');
  edit('line\n\nNeedle');
  gate.resolve([{ path: 'c:\\notes\\A.md', name: 'a.md', line: 1, snippet: 'old needle' }]);
  await pending;
  assert.deepEqual(excluded, [path]);
  assert.deepEqual(state().searchHits.map(x => x.line), [3]);
  edit('gone');
  await state().runWorkspaceSearch('needle');
  assert.deepEqual(state().searchHits, []);
});

test('directory delete checks inactive unsaved tabs, pending saves and unrelated siblings', async () => {
  const gate = Promise.withResolvers();
  const deleted = [];
  mockIPC((cmd, args) => {
    if (cmd === 'read_text_file') return 'base';
    if (cmd === 'write_text_file') return gate.promise;
    if (cmd === 'delete_entry') deleted.push(args.path);
  });
  await state().openFileByPath('C:/notes/sub/a.md');
  edit('draft');
  const id = current().id;
  await state().openFileByPath('C:/notes2/b.md');
  edit('other');
  const remove = () => state().deleteEntryInWorkspace('c:\\NOTES', 'C:/', true);
  await assert.rejects(remove(), /未保存/);
  const pending = state().saveTabById(id);
  await assert.rejects(remove(), /正在保存/);
  assert.deepEqual(deleted, []);
  gate.resolve();
  await pending;
  await remove();
  assert.equal(deleted.length, 1);
  assert.equal(current().content, 'other');
});

test('an edit arriving during a native delete survives as an unsaved draft', async () => {
  const gate = Promise.withResolvers();
  mockIPC(cmd => cmd === 'read_text_file' ? 'base' : gate.promise);
  await state().openFileByPath('C:/notes/a.md');
  const pending = state().deleteEntryInWorkspace('C:/notes', 'C:/', true);
  edit('late input');
  await assert.rejects(state().saveActiveFile(), /正在删除/);
  gate.resolve();
  await pending;
  assert.equal(current().filePath, null);
  assert.equal(current().content, 'late input');
  assert.ok(dirtyTabs().includes(current()));
});

test('Save As reserves its destination against simultaneous directory deletion', async () => {
  const started = Promise.withResolvers();
  const gate = Promise.withResolvers();
  mockIPC(cmd => {
    if (cmd === 'read_text_file') return 'base';
    if (cmd === 'plugin:dialog|save') return 'C:/target/copy.md';
    if (cmd === 'write_text_file') { started.resolve(); return gate.promise; }
  });
  await state().openFileByPath('C:/other/a.md');
  edit('draft');
  const pending = state().saveActiveFile(true);
  await started.promise;
  try {
    await assert.rejects(state().deleteEntryInWorkspace('C:/target', 'C:/', true), /正在保存/);
  } finally {
    gate.resolve();
    await pending;
  }
  assert.equal(current().filePath, 'C:/target/copy.md');
});

test('setting the same query again keeps its results available', async () => {
  state().createNewTab();
  edit('line\nmarker');
  await state().runWorkspaceSearch('marker');
  state().setSearchQuery('marker');
  assert.equal(state().searchHits[0]?.line, 2);
  assert.equal(state().isSearching, false);
});

test('editing metadata in a header-only file preserves the absence of a terminal newline', () => {
  const input = '---\ntitle: old\n---';
  assert.equal(editProperty(parseFrontmatter(input), 'title', 'new'), input.replace('old', 'new'));
});
