import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { emit } from '@tauri-apps/api/event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { registerEditorActions } from '../../src/lib/editorActions.ts';
import { subscribeAppBridge } from '../../src/store/appBridge.ts';
import { registerEditor, useEditorStore as store } from '../../src/store/useEditorStore.ts';

globalThis.window = globalThis;
globalThis.isTauri = true;
const state = store.getState;
const current = () => state().tabs.find(t => t.id === state().activeTabId);
const edit = text => state().updateTabContent(current().id, text, current().revision);
const path = 'C:/docs/a.md';
const original = '\uFEFF# A\r\ntext';
let requests, replies, read, save;

beforeEach(async t => {
  store.setState(store.getInitialState(), true);
  requests = [];
  replies = new Map();
  read = () => original;
  save = () => {};
  mockIPC((cmd, args) => {
    requests.push({ cmd, args });
    if (cmd === 'mdkit_reply') replies.get(args.id)(args.response);
    if (cmd === 'read_text_file') return read();
    if (cmd === 'write_text_file') return save();
  }, { shouldMockEvents: true });
  const stop = subscribeAppBridge();
  t.after(stop);
  await setImmediate();
  assert.equal(requests[0].cmd, 'mdkit_ready');
});

async function request(method, params = {}, expiresAt = Date.now() + 5000) {
  const id = crypto.randomUUID();
  const response = new Promise(resolve => replies.set(id, resolve));
  await emit('mdkit-request', { id, method, params, expiresAt });
  return response;
}

test('open navigates to a raw source line and active reads the uncommitted editor buffer', async t => {
  assert.equal((await request('active')).error.code, 'NO_ACTIVE_DOCUMENT');
  const tab = await request('open', { path, line: 2 });
  assert.equal(tab.mode, 'source');
  assert.deepEqual(state().searchTarget, { tabId: tab.tabId, line: 2 });
  t.after(registerEditor(tab.tabId, () => edit('unsaved')));
  const active = await request('active');
  assert.equal(active.content, 'unsaved');
  assert.equal(active.revision, tab.revision + 1);
  assert.equal(active.dirty, true);
  const tabs = await request('tabs');
  assert.equal(tabs.activeTabId, tab.tabId);
  assert.equal(tabs.tabs[0].content, undefined);
  assert.equal((await request('view', { mode: 'preview' })).ok, true);
  assert.equal(state().viewMode, 'wysiwyg');
  assert.equal((await request('view', { mode: 'other' })).ok, false);
});

test('desktop requests run in order and expired requests do nothing', async () => {
  const gate = Promise.withResolvers();
  read = () => gate.promise;
  const open = request('open', { path });
  const active = request('active');
  await setImmediate();
  gate.resolve(original);
  assert.equal((await active).tabId, (await open).tabId);
  assert.equal((await request('open', { path: 'b.md' }, 0)).error.code, 'APP_TIMEOUT');
  assert.equal(state().tabs.length, 1);
});

test('noninteractive save requires the same tab and revision, uses the original disk snapshot and never prompts', async () => {
  const initial = await request('open', { path });
  edit('A\nB');
  assert.equal((await request('save', initial)).error.code, 'DOCUMENT_CONFLICT');
  const active = await request('active');
  assert.equal((await request('save', active)).ok, true);
  assert.deepEqual(requests.find(r => r.cmd === 'write_text_file').args,
    { path, content: '\uFEFFA\r\nB', expected: original });
  state().createNewTab();
  assert.equal((await request('save', active)).error.code, 'DOCUMENT_CONFLICT');
  assert.equal((await request('save', await request('active'))).error.code, 'SAVE_AS_REQUIRED');
  assert.equal(requests.some(r => r.cmd.startsWith('plugin:dialog')), false);
});

test('a queued save rechecks conflicts before starting another write', async () => {
  const active = await request('open', { path });
  const gate = Promise.withResolvers();
  save = () => gate.promise;
  const writing = state().saveTabById(active.tabId);
  const queued = request('save', active);
  await setImmediate();
  edit('later edit');
  gate.resolve();
  await writing;
  assert.equal((await queued).error.code, 'DOCUMENT_CONFLICT');
  assert.equal(requests.filter(r => r.cmd === 'write_text_file').length, 1);
});

test('a known disk conflict blocks both kinds of edit without opening a dialog', async () => {
  const active = await request('open', { path });
  store.setState({ tabs: [{ ...current(), diskChange: 'modified' }] });
  assert.equal((await request('save', active)).error.code, 'DOCUMENT_CONFLICT');
  assert.equal((await request('replace-selection', { ...active, selectionId: 'stale', text: 'edit' }))
    .error.code, 'DOCUMENT_CONFLICT');
  assert.equal(requests.some(r => r.cmd === 'write_text_file' || r.cmd.startsWith('plugin:dialog')), false);
});

test('replacing a selection checks its identity and revision and a dry run never edits the buffer', async t => {
  const { tabId } = await request('open', { path, line: 2 });
  let range = { from: 4, to: 8 };
  t.after(registerEditorActions(tabId, 'source', {
    selectedText: () => current().content.slice(range.from, range.to),
    selection: () => ({ editor: 'source', range, replace: text => edit('# A\n' + text) }),
  }));
  const first = await request('selection');
  assert.equal(first.text, 'text');
  range = { from: 4, to: 7 };
  assert.equal((await request('replace-selection', first)).error.code, 'SELECTION_CHANGED');
  const update = { ...await request('selection'), text: 'one\r\ntwo' };
  const dry = await request('replace-selection', { ...update, dryRun: true });
  assert.equal(dry.wouldChange, true);
  assert.equal(current().content, '# A\ntext');
  const replaced = await request('replace-selection', update);
  assert.equal(replaced.revision, first.revision + 1);
  assert.equal(current().content, '# A\none\ntwo');
  assert.equal((await request('replace-selection', update)).error.code, 'DOCUMENT_CONFLICT');
});
