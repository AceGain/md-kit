import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { emit } from '@tauri-apps/api/event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { subscribeOpenFiles } from '../src/lib/tauri.ts';
import { initializeStartupTabs, useEditorStore } from '../src/store/useEditorStore.ts';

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

test('document launch consumes first use even when the file cannot be read', async () => {
  const errors = [];
  mockIPC(cmd => {
    if (cmd === 'take_open_files') return ['missing.md'];
    if (cmd === 'read_text_file') throw Error('missing');
  }, { shouldMockEvents: true });
  const stop = subscribeOpenFiles(editor().openFileByPath, e => errors.push(e.message), initializeStartupTabs);
  await setImmediate();
  stop();
  assert.deepEqual(errors, ['missing']);
  assert.deepEqual(editor().tabs, []);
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
  const stop = subscribeOpenFiles(editor().openFileByPath, e => errors.push(e.message), initializeStartupTabs);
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
