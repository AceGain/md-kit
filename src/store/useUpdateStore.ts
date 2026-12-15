import { create } from 'zustand';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { isTauriRuntime } from '../lib/tauri.ts';
import { dirtyTabs, finishWrites, flushEditors, useEditorStore } from './useEditorStore.ts';
import { clearUpdateSession, saveUpdateSession } from './updateSession.ts';

export type UpdateState =
  | { phase: 'idle' | 'checking' | 'current' }
  | { phase: 'error' | 'installed'; message: string }
  | { phase: 'available' | 'installing' | 'verifying'; update: Update }
  | { phase: 'downloading'; update: Update; received: number; total?: number }
  | { phase: 'retry'; update: Update; attempt: number; retryAt?: number }
  | { phase: 'ready'; update: Update; message?: string }
  | { phase: 'confirm'; update: Update; names: string[] };

export const useUpdateStore = create<UpdateState>(() => ({ phase: 'idle' }));
const state = useUpdateStore.getState;
const set = (next: UpdateState) => useUpdateStore.setState(next, true);
const retryDelays = [30_000, 120_000, 600_000];
const checkedKey = 'mdkit.last-update-check';

export function lastChecked() {
  try {
    const time = Number(localStorage.getItem(checkedKey));
    if (time > 0 && Number.isFinite(time)) return new Date(time).toLocaleString();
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
    const message = /platform|target/i.test(String(error))
      ? '最新版本暂未提供适用于此设备的安装包。'
      : /valid release JSON/i.test(String(error))
        ? '更新清单暂不可用，请稍后重试。'
        : '无法连接更新服务，请检查网络后重试。';
    set({ phase: 'error', message });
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
      set({ phase: 'error', message: '更新包校验失败，已阻止安装。请重新检查更新。' });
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
  const stop = (message: string) => set({ phase: 'ready', update, message });
  try {
    flushEditors(useEditorStore.getState().activeTabId);
    await finishWrites();
    if (saveAll && current.phase === 'confirm') {
      for (const tab of dirtyTabs()) {
        if (!await useEditorStore.getState().saveTabById(tab.id)) {
          stop('已取消保存，更新尚未安装。');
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
    stop('文档写入失败，请确认已保存所有更改后重试。');
    return;
  }

  try {
    const before = useEditorStore.getState().tabs;
    await saveUpdateSession(update.version);
    await finishWrites();
    if (dirtyTabs().length || before !== useEditorStore.getState().tabs) {
      await clearUpdateSession();
      stop('文档发生变化，请保存后重试。');
      return;
    }
  } catch {
    await clearUpdateSession().catch(() => {});
    stop('未能保存重启前的工作状态，请检查磁盘空间后重试。');
    return;
  }

  try {
    // On Windows the installer takes over and restarts the process.
    await update.install();
  } catch (error) {
    console.warn('Update installation failed', error);
    await clearUpdateSession().catch(() => {});
    await update.close().catch(() => {});
    set({ phase: 'error', message: '安装失败，请检查安装权限后重新检查更新。' });
    return;
  }
  await update.close().catch(() => {});
  try {
    await relaunch();
  } catch {
    set({ phase: 'installed', message: '更新已安装，请手动重启 MD Kit。' });
  }
}
