import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mockIPC } from '@tauri-apps/api/mocks';
import { useEditorStore as store, dirtyTabs } from '../../src/store/useEditorStore.ts';
import { workspaceSearch } from '../../src/lib/workspaceSearch.ts';
import { diskSnapshot, diskText } from '../../src/lib/lineEndings.ts';
import { parseFrontmatter } from '../../src/lib/frontmatter.ts';
import { parseBlocks } from '../../src/lib/markdownBlocks.ts';

globalThis.window = globalThis;
globalThis.isTauri = true;
const state = store.getState;
const active = () => state().tabs.find(tab => tab.id === state().activeTabId);
const edit = text => state().updateTabContent(active().id, text, active().revision);
beforeEach(() => store.setState(store.getInitialState(), true));

test('editor and mdkit-core share heading IDs, extension switches and block ranges', () => {
  const file = new URL('../../../../tests/fixtures/markdown-structure.json', import.meta.url);
  for (const { name, text, tables, math, expected } of JSON.parse(readFileSync(file, 'utf8'))) {
    const actual = parseBlocks(text, parseFrontmatter(text, false), { tables, math });
    assert.deepEqual(actual, expected, name);
  }
});

test('clean and edited files retain the exact bytes of unchanged lines', async () => {
  for (const [raw, text, encoded] of [
    ['\uFEFF', 'abc\n', '\uFEFFabc\n'],
    ['a\r\nb\r\n', 'a\nb', 'a\r\nb'],
    ['a\rb', 'b\n', 'b\r'],
    ['a\nb', '', ''],
    ['\uFEFF一\r\n二\n三\r', '一\n新\n二\n三\n', '\uFEFF一\r\n新\r\n二\n三\r'],
    ['a\r\na\na\r', 'a\nb\na\n', 'a\r\nb\na\r'],
  ]) {
    const tab = diskSnapshot(raw);
    assert.equal(await diskText(tab, tab.content), raw);
    assert.equal(await diskText(tab, text), encoded);
  }
});

test('the first queued save can remove all separators without losing the preferred EOL', async () => {
  const gate = Promise.withResolvers();
  const writes = [];
  mockIPC((cmd, args) => {
    if (cmd === 'read_text_file') return '\uFEFFa\r\nb';
    if (cmd === 'write_text_file' && writes.push(args) === 1) return gate.promise;
  });
  await state().openFileByPath('a.md');
  edit('');
  const first = state().saveActiveFile();
  edit('x\ny');
  const next = state().saveActiveFile();
  edit('still typing');
  gate.resolve();
  await Promise.all([first, next]);
  assert.deepEqual(writes.map(({ expected, content }) => [expected, content]), [
    ['\uFEFFa\r\nb', '\uFEFF'], ['\uFEFF', '\uFEFFx\r\ny'],
  ]);
  assert.equal(active().savedContent, 'x\ny');
  assert.equal(dirtyTabs()[0].content, 'still typing');
});

test('nested workspaces keep open buffers first and deduplicate disk hits before the global limit', async () => {
  const roots = ['C:/notes', 'C:/notes/nested'];
  const open = 'C:/notes/a.md';
  const disk = Array.from({ length: 110 }, (_, i) => ({
    path: 'C:/notes/nested/b.md', name: 'b.md', line: i + 1, snippet: 'match ' + i,
  }));
  mockIPC((cmd, args) => {
    if (cmd === 'read_text_file') return 'match old';
    if (cmd === 'search_workspace') {
      assert.deepEqual(args.exclude, [open]);
      return args.root === roots[0] ? disk.slice(0, 10) : disk.slice(0, 100);
    }
  });
  store.setState({ workspaces: roots.map(path => ({ path, name: path, tree: [] })) });
  await state().openFileByPath(open);
  edit('no\n  MATCH draft ');
  await state().openFileByPath('C:/notes2/other.md');
  await state().runWorkspaceSearch(' match ');
  assert.deepEqual(state().searchHits, [
    { path: open, name: 'a.md', line: 2, snippet: 'MATCH draft' }, ...disk.slice(0, 99),
  ]);
});

test('renaming a folder keeps unsaved descendants, active tab, history and unrelated siblings', async () => {
  mockIPC(cmd => cmd === 'read_text_file' ? 'text' : 'C:/New');
  await state().openFileByPath('C:/old2/keep.md');
  await state().openFileByPath('C:/Old/sub/a.md');
  edit('draft');
  const { id, revision } = active();
  await state().renameEntryInWorkspace('c:/old', null, 'New');
  assert.equal(active().id, id);
  assert.equal(active().revision, revision);
  assert.equal(dirtyTabs()[0].content, 'draft');
  assert.deepEqual(state().recentFiles.map(file => file.path), ['C:/New/sub/a.md', 'C:/old2/keep.md']);
});

test('native search ignores stale responses and bounds open-text IPC', async t => {
  globalThis.document = {};
  t.after(() => { delete globalThis.document; });
  const doc = { id: 'tab', title: 'X', filePath: null, content: 'first match' };
  const initial = [doc];
  const calls = [];
  mockIPC((cmd, args) => {
    calls.push(cmd);
    assert.deepEqual(args.documents, [{ id: 'tab', name: 'X', path: null, content: doc.content }]);
    return { hits: [{ path: 'tab', name: 'X', line: 1, snippet: doc.content }], openCount: 1 };
  });
  const search = latest => workspaceSearch('match', [], initial, latest);
  assert.equal((await search(() => initial))[0].snippet, 'first match');
  assert.equal(await search(() => undefined), undefined);
  const updated = [{ ...doc, content: '\nlatest match' }];
  assert.equal((await search(() => updated))[0].line, 2);
  const large = [{ ...doc, content: 'x'.repeat(200000) + '\nmatch' }];
  assert.equal((await workspaceSearch('match', [], large, () => large))[0].line, 2);
  assert.deepEqual(calls, Array(3).fill('search_documents'));
});

test('a changing draft reuses the first disk scan even when old hits filled the limit', async t => {
  globalThis.document = {};
  t.after(() => { delete globalThis.document; });
  const root = { path: 'C:/docs' };
  const doc = { id: 'tab', title: 'a.md', filePath: root.path + '/a.md', content: 'match\n'.repeat(100) };
  const initial = [doc];
  const disk = Array.from({ length: 100 }, (_, i) => ({
    path: root.path + '/b.md', name: 'b.md', line: i + 1, snippet: 'match on disk',
  }));
  const calls = [];
  mockIPC(command => {
    calls.push(command);
    if (command === 'search_documents') return {
      hits: disk.map(hit => ({ ...hit, path: doc.filePath, name: doc.title, snippet: 'stale match' })),
      openCount: 100, remainingDisk: disk,
    };
    return [];
  });
  const updated = [{ ...doc, content: 'latest match' }];
  const hits = await workspaceSearch('match', [root], initial, () => updated);
  assert.deepEqual(calls, ['search_documents']);
  assert.deepEqual(hits, [
    { path: doc.filePath, name: doc.title, line: 1, snippet: 'latest match' }, ...disk.slice(0, 99),
  ]);
});

test('unpaired UTF-16 stays local without losing disk matches or rerouting valid emoji', async t => {
  globalThis.document = {};
  t.after(() => { delete globalThis.document; });
  const root = { path: 'C:/docs' };
  const disk = { path: root.path + '/b.md', name: 'b.md', line: 1, snippet: 'match on disk' };
  const calls = [];
  mockIPC((command, args) => {
    calls.push(command);
    if (command === 'search_workspace') {
      assert.deepEqual(args.exclude, ['C:/docs/a.md']);
      return [disk];
    }
    return { hits: [disk], openCount: 0 };
  });
  for (const unit of ['\ud83d', '\udc00']) {
    const doc = { id: 'tab', title: 'a.md', filePath: 'C:/docs/a.md', content: 'match' + unit };
    const tabs = [doc];
    assert.deepEqual(await workspaceSearch('match', [root], tabs, () => tabs), [
      { path: doc.filePath, name: doc.title, line: 1, snippet: doc.content }, disk,
    ]);
  }
  const valid = [{ id: 'tab', title: 'a.md', filePath: 'C:/docs/a.md', content: '😀' }];
  await workspaceSearch('match', [root], valid, () => valid);
  assert.deepEqual(calls, ['search_workspace', 'search_workspace', 'search_documents']);
});
