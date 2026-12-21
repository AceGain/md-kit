import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { emit } from '@tauri-apps/api/event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { subscribeOpenFiles } from '../../src/lib/tauri.ts';
import { initializeStartupTabs, openExplorerFile, useEditorStore } from '../../src/store/useEditorStore.ts';

globalThis.window = globalThis;
globalThis.isTauri = true;
const editor = useEditorStore.getState;

beforeEach(() => {
  useEditorStore.setState(useEditorStore.getInitialState(), true);
  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
});

test('hiding recent files preserves history, and removing one record leaves the documents intact', async () => {
  const commands = [];
  mockIPC(cmd => { commands.push(cmd); return 'contents'; });
  assert.equal(editor().settings.showRecentFiles, true);
  await editor().openFileByPath('C:/notes/a.md');
  editor().updateSettings({ showRecentFiles: false });
  assert.equal(JSON.parse(localStorage.getItem('mdkit.settings.v1')).showRecentFiles, false);
  await editor().openFileByPath('D:/notes/b.md');
  assert.equal(editor().recentFiles.length, 2);
  const { tabs, activeTabId } = editor();
  editor().removeRecentFile('c:\\NOTES\\a.md');
  assert.deepEqual(editor().recentFiles.map(item => item.name), ['b.md']);
  assert.deepEqual(JSON.parse(localStorage.getItem('mdkit.recent.v1')), editor().recentFiles);
  assert.equal(editor().tabs, tabs);
  assert.equal(editor().activeTabId, activeTabId);
  assert.deepEqual(commands, ['read_text_file', 'read_text_file']);
  editor().resetSettings();
  assert.equal(editor().settings.showRecentFiles, true);
  assert.equal(editor().recentFiles.length, 1);
});

test('file actions outside workspaces update tabs and history without scanning unrelated folders', async () => {
  const commands = [];
  mockIPC((cmd, args) => {
    commands.push([cmd, args]);
    if (cmd === 'read_text_file') return 'text';
    if (cmd === 'rename_entry') return 'D:/renamed.md';
    if (cmd === 'duplicate_entry') return 'D:/renamed 副本.md';
  });
  useEditorStore.setState({
    workspaces: [{ name: 'notes', path: 'C:/notes', tree: [] }],
    recentFiles: [{ path: 'd:\\RENAMED.md', name: 'RENAMED.md', openedAt: 1 }],
  });
  await editor().openFileByPath('D:/original.md');
  const id = editor().activeTabId;
  const path = await editor().renameEntryInWorkspace('D:/original.md', null, 'renamed.md');
  assert.equal(editor().activeTabId, id);
  assert.equal(editor().tabs[0].filePath, path);
  assert.equal(editor().recentFiles.length, 1);
  assert.equal(editor().recentFiles[0].path, path);
  await editor().duplicateEntryInWorkspace(path, null);
  await editor().deleteEntryInWorkspace(path, null, false);
  assert.deepEqual(editor().tabs, []);
  assert.deepEqual(editor().recentFiles, []);
  assert.deepEqual(commands.map(([cmd]) => cmd), ['read_text_file', 'rename_entry', 'duplicate_entry', 'delete_entry']);
  assert.deepEqual(commands.at(-1)[1], { path, isDir: false });
});

test('welcome opens once by default, and can be enabled for later launches', () => {
  assert.equal(editor().settings.showWelcomeOnStartup, false);
  initializeStartupTabs(false);
  assert.equal(editor().activeTabId, 'tab-welcome');
  assert.deepEqual(editor().recentTabIds, ['tab-welcome']);
  editor().closeTab(editor().activeTabId);
  initializeStartupTabs(false);
  assert.deepEqual(editor().tabs, []);
  editor().updateSettings({ showWelcomeOnStartup: true });
  assert.deepEqual(editor().tabs, []);
  initializeStartupTabs(false);
  assert.equal(editor().activeTabId, 'tab-welcome');
  editor().resetSettings();
  editor().closeTab(editor().activeTabId);
  initializeStartupTabs(false);
  assert.deepEqual(editor().tabs, []);
});

test('a failed first launch offers an inline retry without opening the welcome tab', async () => {
  const errors = [];
  mockIPC(cmd => {
    if (cmd === 'take_open_files') return ['missing.md'];
    if (cmd === 'read_text_file') throw Error('missing');
  }, { shouldMockEvents: true });
  const stop = subscribeOpenFiles(openExplorerFile, e => errors.push(e.message), initializeStartupTabs);
  await setImmediate();
  stop();
  assert.deepEqual(errors, []);
  assert.deepEqual(editor().openingFile, { path: 'missing.md', error: 'Error: missing' });
  assert.deepEqual(editor().tabs, []);
  assert.deepEqual(editor().recentFiles, []);
  useEditorStore.setState({ openingFile: null });
  initializeStartupTabs(false);
  assert.deepEqual(editor().tabs, []);
});

test('an empty startup queue shows welcome only once and respects existing tabs', async () => {
  mockIPC(() => [], { shouldMockEvents: true });
  editor().updateSettings({ showWelcomeOnStartup: true });
  const stop = subscribeOpenFiles(editor().openFileByPath, assert.fail, initializeStartupTabs);
  await setImmediate();
  assert.equal(editor().activeTabId, 'tab-welcome');
  editor().closeTab(editor().activeTabId);
  await emit('open-files');
  await setImmediate();
  stop();
  assert.deepEqual(editor().tabs, []);
  editor().createNewTab();
  const { tabs } = editor();
  initializeStartupTabs(false);
  assert.equal(editor().tabs, tabs);
});

test('a pending Explorer file is not an editable tab or a recent file', async () => {
  const path = 'C:/docs/blank.md';
  const read = Promise.withResolvers();
  mockIPC(command => {
    assert.equal(command, 'read_text_file');
    return read.promise;
  });
  const opened = openExplorerFile(path);
  assert.equal(editor().openingFile.path, path);
  assert.deepEqual(editor().tabs, []);
  assert.deepEqual(editor().recentFiles, []);
  assert.equal(await editor().saveActiveFile(), null);
  read.resolve('');
  await opened;
  assert.equal(editor().openingFile, null);
  assert.equal(editor().tabs[0].filePath, path);
  assert.equal(editor().recentFiles[0].path, path);
});

test('Explorer requests open in order, retain unsaved work and select an already open file', async () => {
  const first = 'C:/docs/说明 文档.md';
  const second = 'C:/docs/other.markdown';
  const queue = [first];
  const errors = [];
  const reads = [];
  editor().updateSettings({ showWelcomeOnStartup: true });
  mockIPC((cmd, args) => {
    if (cmd === 'take_open_files') return queue.splice(0);
    if (cmd === 'read_text_file') {
      reads.push(args.path);
      if (args.path === 'missing.md') throw new Error('missing');
      return 'original';
    }
    throw new Error(cmd);
  }, { shouldMockEvents: true });
  const stop = subscribeOpenFiles(openExplorerFile, e => errors.push(e.message), initializeStartupTabs);
  await setImmediate();
  assert.deepEqual(editor().tabs.map(t => t.filePath), [first]);
  const tab = editor().tabs.find(t => t.id === editor().activeTabId);
  assert.equal(tab.filePath, first);
  editor().updateTabContent(tab.id, 'edited', tab.revision);
  editor().setActiveSettingsSection('updates');
  queue.push('missing.md', second, first);
  await emit('open-files');
  await setImmediate();
  assert.deepEqual(errors, ['missing']);
  assert.deepEqual(reads, [first, 'missing.md', second]);
  assert.equal(editor().activeTabId, tab.id);
  assert.equal(editor().activeView, 'editor');
  assert.equal(editor().tabs.find(t => t.id === tab.id).content, 'edited');
  stop();
  await setImmediate();
  queue.push('ignored.md');
  await emit('open-files');
  await setImmediate();
  assert.deepEqual(queue, ['ignored.md']);
});
