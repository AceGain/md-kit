import { locale } from '../i18n/index.ts';
import { create } from 'zustand';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { isTauriRuntime } from '../lib/tauri.ts';
import { dirtyTabs, finishWrites, flushEditors, useEditorStore } from './useEditorStore.ts';
import { clearUpdateSession, saveUpdateSession } from './updateSession.ts';

type UpdateMessage = 'platform' | 'manifest' | 'network' | 'invalid' | 'canceled' |
  'writeFailed' | 'changed' | 'session' | 'installFailed' | 'manualRestart';

export type UpdateState =
  | { phase: 'idle' | 'checking' | 'current' }
  | { phase: 'error' | 'installed'; messageKey: UpdateMessage }
  | { phase: 'available' | 'installing' | 'verifying'; update: Update }
  | { phase: 'downloading'; update: Update; received: number; total?: number }
  | { phase: 'retry'; update: Update; attempt: number; retryAt?: number }
  | { phase: 'ready'; update: Update; messageKey?: UpdateMessage }
  | { phase: 'confirm'; update: Update; names: string[] };

export const useUpdateStore = create<UpdateState>(() => ({ phase: 'idle' }));
const state = useUpdateStore.getState;
const set = (next: UpdateState) => useUpdateStore.setState(next, true);
const retryDelays = [30_000, 120_000, 600_000];
const checkedKey = 'mdkit.last-update-check';

export function lastChecked() {
  try {
    const time = Number(localStorage.getItem(checkedKey));
    if (time > 0 && Number.isFinite(time)) return new Date(time).toLocaleString(locale());
  } catch { /* Storage may be unavailable in preview. */ }
}

export function scheduleUpdates() {
  const run = () => void checkForUpdate(true);
  const startup = setTimeout(run, 3000);
  const periodic = setInterval(run, 6 * 60 * 60 * 1000);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsubscribe = useUpdateStore.subscribe(next => {
    clearTimeout(timer);
    if (next.phase === 'retry' && next.retryAt) {
      timer = setTimeout(() => {
        if (state() === next) void downloadUpdate(next.attempt);
      }, Math.max(0, next.retryAt - Date.now()));
    }
  });
  return () => {
    clearTimeout(startup);
    clearInterval(periodic);
    clearTimeout(timer);
    unsubscribe();
  };
}

export async function checkForUpdate(automatic = false) {
  if (!isTauriRuntime() || (automatic && !useEditorStore.getState().settings.checkUpdatesOnStartup)) return;
  if (!['idle', 'current', 'error'].includes(state().phase)) return;
  set({ phase: 'checking' });
  let update: Update | null;
  try {
    update = await check({ timeout: 15_000 });
  } catch (error) {
    console.warn('Update check failed', error);
    const messageKey = /platform|target/i.test(String(error))
      ? 'platform'
      : /valid release JSON/i.test(String(error))
        ? 'manifest'
        : 'network';
    set({ phase: 'error', messageKey });
    return;
  }
  try { localStorage.setItem(checkedKey, String(Date.now())); } catch { /* optional */ }
  set(update ? { phase: 'available', update } : { phase: 'current' });
  const settings = useEditorStore.getState().settings;
  if (update && automatic && settings.checkUpdatesOnStartup && settings.autoDownloadUpdates) {
    await downloadUpdate();
    if (state().phase !== 'ready') return;
  }
  return update?.version;
}

export async function downloadUpdate(attempt = 0) {
  const current = state();
  if (current.phase !== 'available' && current.phase !== 'retry') return;
  const { update } = current;
  let received = 0;
  let total: number | undefined;
  let transferred = false;
  set({ phase: 'downloading', update, received });
  try {
    await update.download((event) => {
      const active = state();
      if (active.phase !== 'downloading' || active.update !== update) return;
      if (event.event === 'Finished') {
        transferred = true;
        set({ phase: 'verifying', update });
        return;
      }
      if (event.event === 'Started') total = event.data.contentLength;
      if (event.event === 'Progress') received += event.data.chunkLength;
      set({ phase: 'downloading', update, received, total });
    }, { timeout: 300_000 });
    // The transfer finishes before the native signature and version checks.
    set({ phase: 'ready', update });
  } catch (error) {
    console.warn('Update download failed', error);
    if (transferred || /signature|signed version|public key|verification|minisign/i.test(String(error))) {
      await update.close().catch(() => {});
      set({ phase: 'error', messageKey: 'invalid' });
      return;
    }
    const delay = retryDelays[attempt];
    set({ phase: 'retry', update, attempt: attempt + 1, retryAt: delay ? Date.now() + delay : undefined });
  }
}

export function cancelInstall() {
  const current = state();
  if (current.phase === 'confirm') set({ phase: 'ready', update: current.update });
}

export async function installUpdate(saveAll = false) {
  const current = state();
  if (current.phase !== 'ready' && current.phase !== 'confirm') return;
  const { update } = current;
  set({ phase: 'installing', update });
  const stop = (messageKey: UpdateMessage) => set({ phase: 'ready', update, messageKey });
  try {
    flushEditors(useEditorStore.getState().activeTabId);
    await finishWrites();
    if (saveAll && current.phase === 'confirm') {
      for (const tab of dirtyTabs()) {
        if (!await useEditorStore.getState().saveTabById(tab.id)) {
          stop('canceled');
          return;
        }
      }
      await finishWrites();
    }
    const unsaved = dirtyTabs();
    if (unsaved.length) {
      set({ phase: 'confirm', update, names: unsaved.map(tab => tab.title) });
      return;
    }
  } catch {
    stop('writeFailed');
    return;
  }

  try {
    const before = useEditorStore.getState().tabs;
    await saveUpdateSession(update.version);
    await finishWrites();
    if (dirtyTabs().length || before !== useEditorStore.getState().tabs) {
      await clearUpdateSession();
      stop('changed');
      return;
    }
  } catch {
    await clearUpdateSession().catch(() => {});
    stop('session');
    return;
  }

  try {
    // On Windows the installer takes over and restarts the process.
    await update.install();
  } catch (error) {
    console.warn('Update installation failed', error);
    await clearUpdateSession().catch(() => {});
    await update.close().catch(() => {});
    set({ phase: 'error', messageKey: 'installFailed' });
    return;
  }
  await update.close().catch(() => {});
  try {
    await relaunch();
  } catch {
    set({ phase: 'installed', messageKey: 'manualRestart' });
  }
}
