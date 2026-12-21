import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { mockIPC } from '@tauri-apps/api/mocks';
import { useEditorStore } from '../../src/store/useEditorStore.ts';
import { cancelInstall, checkForUpdate, downloadUpdate, installUpdate, scheduleUpdates, useUpdateStore } from '../../src/store/useUpdateStore.ts';
import { restoreUpdateSession, restoredPosition, saveUpdateSession, trackPosition } from '../../src/store/updateSession.ts';
import { setImmediate } from 'node:timers/promises';

globalThis.window = globalThis;
const state = useUpdateStore.getState;
const editor = useEditorStore.getState;
const release = { rid: 21, version: '1.0.1', body: '修复编辑器问题' };
const calls = [];

beforeEach(t => {
  t.mock.method(console, 'warn', () => {});
  globalThis.isTauri = true;
  useEditorStore.setState(useEditorStore.getInitialState(), true);
  useUpdateStore.setState({ phase: 'idle' }, true);
  calls.length = 0;
  mockIPC((cmd, args) => {
    calls.push(cmd);
    if (cmd === 'plugin:updater|check') return release;
    if (cmd === 'plugin:updater|download') {
      args.onEvent.onmessage({ event: 'Started', data: { contentLength: 100 } });
      args.onEvent.onmessage({ event: 'Progress', data: { chunkLength: 42 } });
      args.onEvent.onmessage({ event: 'Progress', data: { chunkLength: 58 } });
      args.onEvent.onmessage({ event: 'Finished' });
      return 22;
    }
    if (cmd === 'plugin:updater|install') {
      assert.equal(args.updateRid, 21);
      assert.equal(args.bytesRid, 22);
    }
  });
});

test('app version agrees across frontend, Tauri, Cargo and lockfile', () => {
  const read = path => readFileSync(new URL('../../../../' + path, import.meta.url), 'utf8');
  const { version } = JSON.parse(read('package.json'));
  assert.equal(JSON.parse(read('apps/desktop/src-tauri/tauri.conf.json')).version, version);
  for (const file of ['apps/desktop/src-tauri/Cargo.toml', 'Cargo.lock']) {
    assert.equal(read(file).match(/name = "md-kit"\s+version = "([^"]+)"/)?.[1], version);
  }
});

test('browser preview and disabled startup checks do not contact the updater', async () => {
  globalThis.isTauri = false;
  await checkForUpdate();
  globalThis.isTauri = true;
  editor().updateSettings({ checkUpdatesOnStartup: false });
  await checkForUpdate(true);
  assert.deepEqual(calls, []);
  assert.equal(await checkForUpdate(), release.version);
});

test('duplicate requests are ignored, download progress accumulates, install requires a separate action', async () => {
  const progress = [];
  const unsubscribe = useUpdateStore.subscribe(s => {
    if (s.phase === 'downloading' && s.total) progress.push(s.received);
  });
  await Promise.all([checkForUpdate(true), checkForUpdate(), checkForUpdate(true)]);
  assert.equal(state().update.body, release.body);
  unsubscribe();
  assert.ok(progress.includes(42) && progress.includes(100));
  assert.equal(state().phase, 'ready');
  assert.deepEqual(calls, ['plugin:updater|check', 'plugin:updater|download']);
  await Promise.all([installUpdate(), installUpdate()]);
  assert.deepEqual(calls.slice(-5), ['plugin:store|set', 'plugin:store|save', 'plugin:updater|install', 'plugin:resources|close', 'plugin:process|restart']);
});

test('turning off automatic downloads still announces updates and allows one manual download', async () => {
  editor().updateSettings({ autoDownloadUpdates: false });
  assert.equal(await checkForUpdate(true), release.version);
  assert.equal(state().phase, 'available');
  assert.deepEqual(calls, ['plugin:updater|check']);
  await Promise.all([downloadUpdate(), downloadUpdate()]);
  assert.equal(state().phase, 'ready');
  assert.deepEqual(calls, ['plugin:updater|check', 'plugin:updater|download']);
});

test('a failed background download does not announce a ready update', async () => {
  mockIPC(cmd => {
    if (cmd === 'plugin:updater|check') return release;
    if (cmd === 'plugin:updater|download') throw new Error('network disconnected');
  });
  assert.equal(await checkForUpdate(true), undefined);
  assert.equal(state().phase, 'retry');
  assert.ok(state().retryAt > Date.now());
});

test('unreachable feed is retryable and distinct from an up-to-date result', async () => {
  mockIPC(() => { throw new Error('offline'); });
  await checkForUpdate(true);
  assert.equal(state().phase, 'error');
  mockIPC(() => null);
  await checkForUpdate();
  assert.equal(state().phase, 'current');
});

test('finished transfer with invalid signature cannot be installed', async () => {
  await checkForUpdate();
  let beforeVerification;
  let transferring;
  mockIPC((cmd, args) => {
    calls.push(cmd);
    if (cmd === 'plugin:updater|download') {
      args.onEvent.onmessage({ event: 'Started', data: {} });
      args.onEvent.onmessage({ event: 'Progress', data: { chunkLength: 12 } });
      transferring = state();
      args.onEvent.onmessage({ event: 'Finished' });
      beforeVerification = state();
      throw new Error('invalid signature');
    }
  });
  await downloadUpdate();
  assert.equal(beforeVerification.phase, 'verifying');
  assert.equal(transferring.received, 12);
  assert.equal(transferring.total, undefined);
  await installUpdate();
  assert.equal(state().phase, 'error');
  assert.deepEqual(calls.slice(1), ['plugin:updater|download', 'plugin:resources|close']);
});

test('failed installation releases downloaded resources and does not restart', async () => {
  await checkForUpdate();
  await downloadUpdate();
  const closed = [];
  mockIPC((cmd, args) => {
    calls.push(cmd);
    if (cmd === 'plugin:updater|install') throw new Error('install failed');
    if (cmd === 'plugin:resources|close') closed.push(args.rid);
  });
  await installUpdate();
  assert.equal(state().phase, 'error');
  assert.deepEqual(closed, [22, 21]);
  assert.ok(!calls.includes('plugin:process|restart'));
});

test('a failed save keeps the verified package ready without exiting', async () => {
  await checkForUpdate();
  await downloadUpdate();
  const { promise, reject } = Promise.withResolvers();
  mockIPC(cmd => {
    calls.push(cmd);
    if (cmd === 'write_text_file') return promise;
  });
  editor().createNewTab();
  const tab = editor().tabs[0];
  useEditorStore.setState({ tabs: [{ ...tab, filePath: 'example.md', content: 'pending' }] });
  const saving = editor().saveActiveFile();
  const installing = installUpdate();
  reject(new Error('write failed'));
  await assert.rejects(saving, /write failed/);
  await installing;
  assert.equal(state().phase, 'ready');
  assert.equal(state().messageKey, 'writeFailed');
  assert.ok(!calls.includes('plugin:updater|install'));
});

test('installation waits for writes and rechecks unsaved tabs before restarting', async () => {
  await checkForUpdate();
  await downloadUpdate();
  const { promise, resolve } = Promise.withResolvers();
  mockIPC(cmd => {
    calls.push(cmd);
    if (cmd === 'write_text_file') return promise;
  });
  editor().createNewTab();
  const tab = editor().tabs[0];
  useEditorStore.setState({ tabs: [{ ...tab, filePath: 'example.md', content: 'pending' }] });
  const saving = editor().saveActiveFile();
  const installing = installUpdate();
  await Promise.resolve();
  assert.equal(state().phase, 'installing');
  editor().createNewTab();
  editor().selectTab(tab.id);
  resolve();
  await Promise.all([saving, installing]);
  assert.equal(state().phase, 'confirm');
  assert.deepEqual(state().names, [editor().tabs.at(-1).title]);
  cancelInstall();
  assert.equal(state().phase, 'ready');
  assert.ok(!calls.includes('plugin:updater|install'));
  assert.ok(!calls.includes('plugin:process|restart'));
});

test('failed relaunch asks for a manual restart without repeating installation', async () => {
  await checkForUpdate();
  await downloadUpdate();
  mockIPC(cmd => {
    if (cmd === 'plugin:process|restart') throw new Error('restart failed');
  });
  await installUpdate();
  assert.equal(state().phase, 'installed');
  assert.equal(state().messageKey, 'manualRestart');
});

test('checks after three seconds, then six hours, and respects opt-out and cleanup', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  let checks = 0;
  mockIPC(() => { checks++; return null; });
  const stop = scheduleUpdates();
  const period = 6 * 60 * 60 * 1000;
  t.mock.timers.tick(2999);
  assert.equal(checks, 0);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.equal(checks, 1);
  t.mock.timers.tick(period);
  await setImmediate();
  assert.equal(checks, 2);
  editor().updateSettings({ checkUpdatesOnStartup: false });
  t.mock.timers.tick(period);
  await setImmediate();
  assert.equal(checks, 2);
  stop();
  editor().updateSettings({ checkUpdatesOnStartup: true });
  t.mock.timers.tick(period);
  assert.equal(checks, 2);
});

test('network errors back off three times, then wait for a manual retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  let downloads = 0;
  mockIPC(cmd => {
    if (cmd === 'plugin:updater|check') return release;
    if (cmd === 'plugin:updater|download' && ++downloads < 5) throw new Error('offline');
    return 22;
  });
  const stop = scheduleUpdates();
  await checkForUpdate(true);
  for (const [index, delay] of [30000, 120000, 600000].entries()) {
    assert.equal(state().retryAt, Date.now() + delay);
    t.mock.timers.tick(delay - 1);
    assert.equal(downloads, index + 1);
    t.mock.timers.tick(1);
    await setImmediate();
    assert.equal(downloads, index + 2);
  }
  assert.equal(state().phase, 'retry');
  assert.equal(state().retryAt, undefined);
  await downloadUpdate();
  assert.equal(state().phase, 'ready');
  stop();
});

test('cancelled Save As blocks installation, saving all writes each draft before restart', async () => {
  await checkForUpdate();
  await downloadUpdate();
  editor().createNewTab();
  editor().createNewTab();
  const saved = [];
  let cancel = true;
  mockIPC((cmd, args) => {
    calls.push(cmd);
    if (cmd === 'plugin:dialog|save') return cancel ? null : 'C:/notes/' + saved.length + '.md';
    if (cmd === 'write_text_file') saved.push(args.path);
  });
  await installUpdate();
  assert.equal(state().names.length, 2);
  await installUpdate(true);
  assert.equal(state().phase, 'ready');
  assert.ok(!calls.includes('plugin:updater|install'));
  cancel = false;
  await installUpdate();
  await installUpdate(true);
  assert.deepEqual(saved, ['C:/notes/0.md', 'C:/notes/1.md']);
  assert.ok(calls.indexOf('plugin:updater|install') > calls.lastIndexOf('write_text_file'));
  assert.equal(calls.at(-1), 'plugin:process|restart');
});

test('restart snapshot is consumed once, restores both panes and rereads current disk text', async () => {
  let snapshot;
  let text = 'private editor text';
  mockIPC((cmd, args) => {
    if (cmd === 'read_text_file') {
      if (args.path === 'gone.md' && text === 'changed') throw Error('deleted');
      return text;
    }
    if (cmd === 'plugin:store|set') snapshot = structuredClone(args.value);
    if (cmd === 'plugin:store|get') return [snapshot, !!snapshot];
    if (cmd === 'plugin:store|delete') snapshot = undefined;
  });
  for (const file of ['a.md', 'gone.md', 'z.md']) await editor().openFileByPath(file);
  const first = editor().tabs[0].id;
  editor().selectTab(first);
  editor().setViewMode('split');
  editor().setSidebarCollapsed(true);
  const detach = trackPosition(first, 'source', () => ({ cursor: 2, scroll: 600 }));
  trackPosition(first, 'preview', () => ({ cursor: 3, scroll: 420 }))();
  await saveUpdateSession('1.0.1');
  detach();
  assert.ok(!JSON.stringify(snapshot).includes(text));
  text = 'changed';
  useEditorStore.setState(useEditorStore.getInitialState(), true);
  const result = await restoreUpdateSession();
  assert.deepEqual(result, { version: '1.0.1', missing: ['gone.md'] });
  assert.deepEqual(editor().tabs.map(t => t.filePath), ['a.md', 'z.md']);
  assert.equal(editor().activeTabId, editor().tabs[0].id);
  assert.equal(editor().tabs[0].content, 'changed');
  assert.equal(editor().isSidebarCollapsed, true);
  assert.equal(editor().viewMode, 'split');
  const position = restoredPosition(editor().activeTabId, 'source');
  assert.equal(position.scroll, 600);
  assert.equal(restoredPosition(editor().activeTabId, 'preview').cursor, 3);
  position.done();
  assert.equal(restoredPosition(editor().activeTabId, 'source'), undefined);
  assert.equal(await restoreUpdateSession(), undefined);
});

test('a restart with no saved documents restores an empty editor', async () => {
  const snapshot = { version: '1.0.1', files: [], active: null, mode: 'source', collapsed: false };
  mockIPC(cmd => {
    if (cmd === 'plugin:store|get') return [snapshot, true];
  });
  assert.deepEqual(await restoreUpdateSession(), { version: '1.0.1', missing: [] });
  assert.deepEqual(editor().tabs, []);
  assert.equal(editor().activeTabId, null);
  assert.equal(editor().viewMode, 'source');
});

test('failure to persist restart state never exits the editor', async () => {
  await checkForUpdate();
  await downloadUpdate();
  mockIPC(cmd => {
    calls.push(cmd);
    if (cmd === 'plugin:store|save') throw Error('disk full');
  });
  await installUpdate();
  assert.equal(state().phase, 'ready');
  assert.equal(state().messageKey, 'session');
  assert.ok(!calls.includes('plugin:updater|install'));
});
