import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { emit } from '@tauri-apps/api/event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { subscribeOpenFiles } from '../src/lib/tauri.ts';
import { useEditorStore } from '../src/store/useEditorStore.ts';

globalThis.window = globalThis;
globalThis.isTauri = true;

test('Explorer requests open in order, retain unsaved work and select an already open file', async () => {
  const first = 'C:/docs/说明 文档.md';
  const second = 'C:/docs/other.markdown';
  const queue = [first];
  const errors = [];
  const reads = [];
  const editor = useEditorStore.getState;
  mockIPC((cmd, args) => {
    if (cmd === 'take_open_files') return queue.splice(0);
    if (cmd === 'read_text_file') {
      reads.push(args.path);
      if (args.path === 'missing.md') throw new Error('missing');
      return 'original';
    }
    throw new Error(cmd);
  }, { shouldMockEvents: true });
  const stop = subscribeOpenFiles(editor().openFileByPath, e => errors.push(e.message));
  await setImmediate();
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
