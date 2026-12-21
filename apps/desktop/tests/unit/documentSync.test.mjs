import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { mockIPC } from '@tauri-apps/api/mocks';
import { emit } from '@tauri-apps/api/event';
import { createDocumentChecker, reloadFromDisk, watchDocuments } from '../../src/store/documentSync.ts';
import { dirtyTabs, registerEditor, useEditorStore as store, watchAutoSave } from '../../src/store/useEditorStore.ts';

globalThis.window = globalThis;
globalThis.isTauri = true;
const state = store.getState;
const current = () => state().tabs.find(t => t.id === state().activeTabId);
const edit = text => state().updateTabContent(current().id, text, current().revision);
let disk, check, messages, writes, reads, subscriptions, saveGate;
const events = new EventTarget();
globalThis.addEventListener = events.addEventListener.bind(events);
globalThis.removeEventListener = events.removeEventListener.bind(events);
const settle = () => new Promise(resolve => setImmediate(resolve));
async function changed(...changes) {
  await emit('documents-changed', changes);
  await settle();
}

beforeEach(async () => {
  store.setState(store.getInitialState(), true);
  disk = new Map([['a.md', 'original'], ['b.md', 'other']]);
  messages = [];
  writes = [];
  reads = [];
  subscriptions = [];
  saveGate = undefined;
  check = createDocumentChecker(message => messages.push(message));
  mockIPC((command, args) => {
    if (command === 'set_document_watches') subscriptions.push(args.paths);
    if (command === 'document_stamps') return args.paths.map(path => disk.has(path) ? String(disk.get(path)) : 'missing');
    if (command === 'read_text_file') {
      reads.push(args.path);
      const text = disk.get(args.path);
      if (text === 'unreadable' || text === undefined) throw new Error('Cannot read file');
      return typeof text === 'function' ? text() : text;
    }
    if (command === 'plugin:dialog|save') return 'copy.md';
    if (command === 'write_text_file') {
      writes.push(args);
      disk.set(args.path, args.content);
      return saveGate?.promise;
    }
  }, { shouldMockEvents: true });
  await state().openFileByPath('a.md');
});

test('native subscriptions stay idle, refresh only notified files and follow tab lifecycle', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const stop = watchDocuments(message => messages.push(message));
  t.after(stop);
  await settle();
  assert.deepEqual(subscriptions, [['a.md']]);
  const first = current().id;
  await state().openFileByPath('b.md');
  await settle();
  assert.deepEqual(subscriptions.at(-1), ['a.md', 'b.md']);
  reads.length = 0;
  t.mock.timers.tick(60000);
  await settle();
  assert.deepEqual(reads, []);
  disk.set('a.md', 'new background');
  await changed({ path: 'a.md' }, { path: 'other.md' });
  assert.deepEqual(reads, ['a.md']);
  assert.equal(state().tabs.find(t => t.id === first).content, 'new background');
  disk.set('b.md', 'focus');
  events.dispatchEvent(new Event('focus'));
  await settle();
  assert.equal(current().content, 'focus');
  disk.set('a.md', 'activated');
  state().selectTab(first);
  await settle();
  assert.equal(current().content, 'activated');
  state().requestCloseTab(first);
  await settle();
  assert.deepEqual(subscriptions.at(-1), ['b.md']);
  edit('pending');
  assert.equal(subscriptions.length, 3);
  await state().saveActiveFile(true);
  await settle();
  assert.deepEqual(subscriptions.at(-1), ['copy.md']);
});

test('a case-only Windows rename updates the active tab and recent entry without losing edits', async t => {
  const path = 'C:\\Notes\\entry.md';
  const renamedTo = 'C:\\Notes\\ENTRY.MD';
  disk.set(path, 'original');
  await state().openFileByPath(path);
  const id = current().id;
  edit('my edits');
  t.after(watchDocuments(message => messages.push(message)));
  await settle();
  disk.set(renamedTo, 'original');
  await changed({ path: path.toLowerCase(), renamedTo });
  assert.equal(current().id, id);
  assert.equal(current().title, 'ENTRY.MD');
  assert.equal(current().filePath, renamedTo);
  assert.equal(current().content, 'my edits');
  assert.equal(current().diskChange, undefined);
  assert.equal(state().recentFiles[0].path, renamedTo);
  assert.equal(state().recentFiles[0].name, 'ENTRY.MD');
  assert.equal(reads.at(-1), renamedTo);
});

test('a rename cannot take over a path belonging to another open tab', async t => {
  const id = current().id;
  await state().openFileByPath('b.md');
  t.after(watchDocuments(message => messages.push(message)));
  await settle();
  disk.delete('a.md');
  await changed({ path: 'a.md', renamedTo: 'b.md' });
  const old = state().tabs.find(t => t.id === id);
  assert.equal(old.filePath, 'a.md');
  assert.equal(old.diskChange, 'missing');
  assert.equal(current().filePath, 'b.md');
});

test('external rename follows the same tab and recent file, preserving unsaved work', async t => {
  t.after(watchDocuments(message => messages.push(message)));
  await settle();
  const original = current().id;
  edit('my edits');
  disk.set('moved.md', disk.get('a.md'));
  disk.delete('a.md');
  await changed({ path: 'a.md', renamedTo: 'moved.md' });
  assert.equal(current().id, original);
  assert.equal(current().title, 'moved.md');
  assert.equal(current().content, 'my edits');
  assert.equal(current().diskChange, undefined);
  assert.equal(state().recentFiles[0].path, 'moved.md');
  assert.deepEqual(subscriptions.at(-1), ['moved.md']);
  disk.set('moved.md', 'external');
  await changed({ path: 'moved.md' });
  assert.equal(current().diskChange, 'modified');
  edit('original');
  await settle();
  assert.equal(current().content, 'external');
});

test('bursts during a read coalesce into a final targeted read, disposal drops late events', async () => {
  const stop = watchDocuments(message => messages.push(message));
  await settle();
  const gate = Promise.withResolvers();
  disk.set('a.md', () => gate.promise);
  reads.length = 0;
  await changed({ path: 'a.md' });
  disk.set('a.md', 'last');
  await changed({ path: 'a.md' }, { path: 'a.md' });
  gate.resolve('first');
  await settle();
  assert.equal(current().content, 'last');
  assert.deepEqual(reads, ['a.md', 'a.md']);
  stop();
  disk.set('a.md', 'ignored');
  await changed({ path: 'a.md' });
  assert.equal(current().content, 'last');
  assert.deepEqual(subscriptions.at(-1), []);
});

test('a locked file is retried independently and stops retrying once readable', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(watchDocuments(message => messages.push(message)));
  await settle();
  disk.set('a.md', 'unreadable');
  await changed({ path: 'a.md' });
  disk.set('a.md', 'available');
  t.mock.timers.tick(100);
  await settle();
  assert.equal(current().content, 'available');
  reads.length = 0;
  t.mock.timers.tick(60000);
  await settle();
  assert.deepEqual(reads, []);
});

test('an event during a save is checked after the write settles, without a false self-save alert', async t => {
  t.after(watchDocuments(message => messages.push(message)));
  await settle();
  saveGate = Promise.withResolvers();
  edit('mine');
  const save = state().saveActiveFile();
  await changed({ path: 'a.md' });
  assert.equal(messages.length, 0);
  saveGate.resolve();
  await save;
  await settle();
  assert.equal(messages.length, 0);
  assert.equal(current().diskChange, undefined);
  saveGate = Promise.withResolvers();
  edit('another edit');
  const next = state().saveActiveFile();
  disk.set('a.md', 'external after write');
  await changed({ path: 'a.md' });
  assert.equal(current().content, 'another edit');
  saveGate.resolve();
  await next;
  await settle();
  assert.equal(current().content, 'external after write');
  assert.equal(messages.length, 1);
});

test('scans all open files, skips unchanged stamps and rechecks the active document on focus', async () => {
  const a = current();
  await state().openFileByPath('b.md');
  await check();
  reads.length = 0;
  await check();
  assert.deepEqual(reads, []);
  await check({ forceActive: true });
  assert.deepEqual(reads, ['b.md']);
  disk.set('a.md', '\uFEFFnew\r\ntext');
  disk.set('b.md', 'also new');
  await check();
  const next = state().tabs.find(t => t.id === a.id);
  assert.equal(next.content, 'new\ntext');
  assert.equal(next.eol, '\r\n');
  assert.equal(next.savedDisk, disk.get('a.md'));
  assert.equal(next.revision, a.revision + 1);
  assert.equal(current().content, 'also new');
  assert.equal(messages.length, 2);
  assert.deepEqual(dirtyTabs(), []);
});

test('flushes delayed edits before reload, cancels auto-save and saves conflicts to a copy', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  state().updateSettings({ autoSave: true });
  t.after(watchAutoSave(assert.fail));
  const unregister = registerEditor(current().id, () => edit('local'));
  disk.set('a.md', 'elsewhere');
  await check();
  unregister();
  assert.equal(current().diskChange, 'modified');
  assert.equal(current().content, 'local');
  assert.equal(current().savedDisk, 'original');
  t.mock.timers.tick(2000);
  assert.deepEqual(writes, []);
  await state().saveActiveFile();
  assert.equal(disk.get('a.md'), 'elsewhere');
  assert.equal(disk.get('copy.md'), 'local');
  assert.equal(current().diskChange, undefined);
  assert.deepEqual(dirtyTabs(), []);
});

test('missing files retain recoverable content, require close confirmation and recover on reappearance', async () => {
  disk.delete('a.md');
  await check();
  assert.equal(current().diskChange, 'missing');
  assert.equal(current().content, 'original');
  assert.deepEqual(dirtyTabs(), [current()]);
  state().requestCloseTab(current().id);
  assert.deepEqual(state().pendingCloseTabIds, [current().id]);
  state().cancelCloseTab();
  disk.set('a.md', 'restored');
  await check();
  assert.equal(current().content, 'restored');
  assert.equal(current().diskChange, undefined);
  assert.deepEqual(dirtyTabs(), []);
});

test('unreadable files are retried without losing edits, matching disk edits clear the conflict', async () => {
  edit('local');
  disk.set('a.md', 'unreadable');
  await check();
  assert.equal(current().diskChange, 'unreadable');
  disk.set('a.md', 'different');
  await check();
  assert.equal(current().diskChange, 'modified');
  disk.set('a.md', 'local');
  await check();
  assert.equal(current().diskChange, undefined);
  assert.deepEqual(dirtyTabs(), []);
});

test('confirmed reload reads the latest disk version but refuses to drop newer local edits', async () => {
  edit('local');
  disk.set('a.md', 'external');
  await check();
  const request = reloadFromDisk(current());
  edit('more local');
  await assert.rejects(request, /状态已变化/);
  assert.equal(current().content, 'more local');
  disk.set('a.md', 'latest');
  await reloadFromDisk(current());
  assert.equal(current().content, 'latest');
  assert.equal(current().diskChange, undefined);
});

test('external format-only changes preserve local text and the next save uses the new bytes', async () => {
  disk.set('a.md', 'first\nsecond');
  await check();
  edit('local\nsecond');
  disk.set('a.md', '\uFEFFfirst\r\nsecond');
  await check();
  assert.equal(current().diskChange, undefined);
  assert.equal(current().content, 'local\nsecond');
  await state().saveActiveFile();
  assert.equal(writes[0].expected, '\uFEFFfirst\r\nsecond');
  assert.equal(disk.get('a.md'), '\uFEFFlocal\r\nsecond');
});

test('restoring the original disk file resumes auto-save only for the pending local edit', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  state().updateSettings({ autoSave: true });
  t.after(watchAutoSave(assert.fail));
  edit('local');
  disk.set('a.md', 'elsewhere');
  await check();
  t.mock.timers.tick(2000);
  assert.equal(writes.length, 0);
  disk.set('a.md', 'original');
  await check();
  assert.equal(current().diskChange, undefined);
  t.mock.timers.tick(2000);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].expected, 'original');
  assert.equal(writes[0].content, 'local');
});

test('a delayed scan cannot revert a successful save or report it as an external edit', async () => {
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  mockIPC(command => {
    if (command === 'document_stamps') return ['older'];
    if (command === 'read_text_file') {
      started.resolve();
      return gate.promise;
    }
  });
  const pending = check();
  await started.promise;
  edit('mine');
  await state().saveActiveFile();
  gate.resolve('original');
  await pending;
  assert.equal(current().content, 'mine');
  assert.equal(current().savedDisk, 'mine');
  assert.equal(current().diskChange, undefined);
  assert.deepEqual(messages, []);
});
