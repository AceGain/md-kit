import { t } from '../i18n/index.ts';
import {
  checkDocument, readTextFile, documentStamps, getFileNameFromPath, isTauriRuntime, listenDocumentChanges, readDocument,
  setDocumentWatches, type DocumentChange,
} from '../lib/tauri.ts';
import { normalizeFsPath } from '../lib/workspaceFiles.ts';
import type { DocumentTab } from '../types/editor.ts';
import {
  diskSnapshot, flushEditors, isWriting, remapDocumentPaths, useEditorStore, waitForDocumentWrite,
} from './useEditorStore.ts';

function currentTab(snapshot: DocumentTab) {
  const tab = useEditorStore.getState().tabs.find(t => t.id === snapshot.id);
  if (tab && !isWriting(tab.id) && tab.filePath === snapshot.filePath &&
      tab.savedDisk === snapshot.savedDisk && tab.nativeFormat === snapshot.nativeFormat) return tab;
}

function replaceTab(tab: DocumentTab, changes: Partial<DocumentTab>) {
  useEditorStore.setState(state => ({
    tabs: state.tabs.map(t => t === tab ? { ...t, ...changes } : t),
  }));
}

function loadSnapshot(tab: DocumentTab, disk: ReturnType<typeof diskSnapshot>) {
  replaceTab(tab, {
    ...disk, diskChange: undefined, revision: tab.revision + 1, updatedAt: Date.now(),
  });
}

// Only discard the exact revision for which the user confirmed a reload.
export async function reloadFromDisk(snapshot: DocumentTab) {
  if (!snapshot.filePath) return;
  const disk = diskSnapshot(await readDocument(snapshot.filePath));
  flushEditors(snapshot.id);
  const tab = currentTab(snapshot);
  if (!tab || tab.revision !== snapshot.revision) {
    throw new Error(t($ => $.workspace.stale));
  }
  loadSnapshot(tab, disk);
}

export function createDocumentChecker(notify: (message: string) => void) {
  const known = new Map<string, { path: string; stamp: string }>();

  async function check(snapshot: DocumentTab, signal?: AbortSignal, stamp?: string, force = false) {
    const { id, filePath } = snapshot;
    if (!filePath) return;
    const last = known.get(id);
    const reverted = snapshot.diskChange === 'modified' && snapshot.content === snapshot.savedContent;
    if (stamp && !force && !reverted && last?.path === filePath && last.stamp === stamp) return;
    if (!currentTab(snapshot)) return;

    let disk: ReturnType<typeof diskSnapshot> | undefined;
    let diskChange: DocumentTab['diskChange'];
    if (stamp === 'missing' || stamp === 'unreadable') {
      diskChange = stamp;
    } else if (snapshot.nativeFormat) {
      const result = await checkDocument(filePath, snapshot.nativeFormat);
      if (result.kind === 'missing' || result.kind === 'unreadable') {
        diskChange = result.kind;
      } else if (result.kind === 'modified' || result.kind === 'formatOnly') {
        disk = diskSnapshot({
          content: result.kind === 'formatOnly' ? snapshot.savedContent : result.content,
          format: result.format,
        });
      }
    } else {
      // Legacy and verbatim snapshots carry the original bytes instead of a revision.
      const raw = await readTextFile(filePath).catch(() => undefined);
      if (raw === undefined) {
        if (signal?.aborted) return;
        [stamp] = await documentStamps([filePath]);
        diskChange = stamp === 'missing' ? 'missing' : 'unreadable';
      } else if (raw !== snapshot.savedDisk) {
        disk = diskSnapshot(raw);
      }
    }
    if (signal?.aborted || !currentTab(snapshot)) return;
    // Flush debounced edits only when a new disk snapshot could replace them.
    if (disk) flushEditors(id);
    const tab = currentTab(snapshot);
    if (!tab) return;
    if (!stamp || stamp === 'unknown' || diskChange) known.delete(id);
    else known.set(id, { path: filePath, stamp });

    if (disk) {
      if (tab.content === tab.savedContent || tab.content === disk.content) {
        loadSnapshot(tab, disk);
        if (tab.content !== disk.content) notify(t($ => $.workspace.synced, { title: tab.title }));
        return;
      }
      if (disk.content === tab.savedContent) {
        // Only the BOM or line endings changed. Preserve the pending edits.
        replaceTab(tab, { ...disk, content: tab.content, diskChange: undefined });
        return;
      }
      diskChange = 'modified';
    }
    if (diskChange !== tab.diskChange) {
      replaceTab(tab, { diskChange });
      if (diskChange && useEditorStore.getState().activeTabId !== id) {
        notify(t($ => $.workspace.external, { title: tab.title }));
      }
    }
  }

  return async ({ signal, target, forceActive = false }: {
    signal?: AbortSignal; target?: DocumentTab; forceActive?: boolean;
  } = {}) => {
    // Native events bypass timestamps entirely. Atomic replacements can retain
    // both the old file length and its modification time.
    if (target) return check(target, signal);
    const { tabs, activeTabId } = useEditorStore.getState();
    const files = tabs.filter(t => t.filePath && !isWriting(t.id));
    const ids = new Set(tabs.map(t => t.id));
    for (const id of known.keys()) if (!ids.has(id)) known.delete(id);
    if (!files.length) return;
    const stamps = await documentStamps(files.map(t => t.filePath!));
    if (signal?.aborted) return;
    await Promise.all(files.map((tab, index) =>
      check(tab, signal, stamps[index], forceActive && tab.id === activeTabId)));
  };
}

const readRetry = [100, 300, 1000, 5000, 10000, 20000, 30000];

export function watchDocuments(notify: (message: string) => void) {
  if (!isTauriRuntime()) return;
  const checker = createDocumentChecker(notify);
  const controller = new AbortController();
  const { signal } = controller;
  const pending = new Map<string, DocumentChange>();
  const running = new Set<string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const byId = (id: string) => useEditorStore.getState().tabs.find(t => t.id === id);
  let unlisten: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let paths: string[] = [];

  function cancelRetry(id: string) {
    clearTimeout(timers.get(id));
    timers.delete(id);
  }

  // Keep one read in flight per document. An event arriving during a save or
  // another read must be reconciled against the resulting disk baseline.
  async function refresh(id: string, change: DocumentChange, attempt = 0) {
    cancelRetry(id);
    if (running.has(id)) {
      if (!pending.get(id)?.renamedTo || change.renamedTo) pending.set(id, change);
      return;
    }
    running.add(id);
    let retryRead = false;
    try {
      await waitForDocumentWrite(id);
      const tab = byId(id);
      if (signal.aborted || !tab?.filePath || normalizeFsPath(tab.filePath) !== normalizeFsPath(change.path)) return;
      const renamed = change.renamedTo;
      if (renamed && !useEditorStore.getState().tabs.some(t => t.id !== id && t.filePath &&
          normalizeFsPath(t.filePath) === normalizeFsPath(renamed))) {
        // The watcher only confirms same-directory renames. Keep the original
        // directory spelling and drive letter on case-insensitive filesystems.
        const name = getFileNameFromPath(renamed);
        const directory = tab.filePath.slice(0, -getFileNameFromPath(tab.filePath).length);
        remapDocumentPaths(tab.filePath, directory + name);
        notify(t($ => $.workspace.renamed, { title: tab.title, name }));
      }
      const target = byId(id);
      if (!target) return;
      await checker({ signal, target });
      retryRead = byId(id)?.diskChange === 'unreadable';
      if (isWriting(id) && !pending.has(id) && target.filePath) pending.set(id, { path: target.filePath });
    } catch {
      if (!attempt && !signal.aborted) notify(t($ => $.workspace.checkFailed));
      retryRead = true;
    } finally {
      running.delete(id);
      const next = pending.get(id);
      pending.delete(id);
      const path = byId(id)?.filePath;
      if (!signal.aborted && path) {
        if (next) void refresh(id, next);
        else if (retryRead) {
          const delay = readRetry[Math.min(attempt, readRetry.length - 1)];
          timers.set(id, setTimeout(() => void refresh(id, { path }, attempt + 1), delay));
        }
      }
    }
  }

  function receive(changes: DocumentChange[]) {
    if (signal.aborted) return;
    const index = new Map(useEditorStore.getState().tabs.filter(t => t.filePath)
      .map(t => [normalizeFsPath(t.filePath!), t.id]));
    for (const change of changes) {
      const id = index.get(normalizeFsPath(change.path));
      if (id) void refresh(id, change);
    }
  }

  function refreshActive() {
    const id = useEditorStore.getState().activeTabId;
    const path = id && byId(id)?.filePath;
    if (id && path) void refresh(id, { path });
  }

  // Only IPC failures require a frontend fallback. Native watch failures are
  // retried independently by the Rust worker for the affected parent only.
  async function connect(attempt = 0) {
    try {
      if (!unlisten) {
        const stop = await listenDocumentChanges(receive);
        if (signal.aborted) return stop();
        unlisten = stop;
      }
      await setDocumentWatches(paths);
    } catch {
      if (signal.aborted || retry) return;
      if (!attempt) notify(t($ => $.workspace.watchFailed));
      void checker({ forceActive: true, signal }).catch(() => {});
      retry = setTimeout(() => {
        retry = undefined;
        void connect(attempt + 1);
      }, Math.min(5000 * 2 ** attempt, 30000));
    }
  }

  const files = () => useEditorStore.getState().tabs.flatMap(tab => tab.filePath ? [tab.filePath] : []);
  paths = files();
  const unsubscribe = useEditorStore.subscribe((state, prev) => {
    if (state.tabs !== prev.tabs) {
      const next = files();
      if (next.length !== paths.length || next.some((path, index) => paths[index] !== path)) {
        paths = next;
        for (const id of timers.keys()) if (!byId(id)?.filePath) cancelRetry(id);
        if (unlisten && !retry) void connect();
      }
      // Undoing all local edits resolves an outstanding conflict without
      // waiting for a second filesystem event.
      for (const tab of state.tabs) {
        if (tab.filePath && tab.diskChange === 'modified' && tab.content === tab.savedContent &&
            prev.tabs.find(t => t.id === tab.id)?.content !== tab.content) {
          void refresh(tab.id, { path: tab.filePath });
        }
      }
    }
    if ((state.activeTabId !== prev.activeTabId && prev.tabs.some(t => t.id === state.activeTabId)) ||
        (state.activeView === 'editor' && prev.activeView !== 'editor')) refreshActive();
  });
  window.addEventListener('focus', refreshActive);
  void connect();
  return () => {
    controller.abort();
    unsubscribe();
    clearTimeout(retry);
    timers.forEach(clearTimeout);
    window.removeEventListener('focus', refreshActive);
    unlisten?.();
    if (unlisten) void setDocumentWatches([]).catch(() => {});
  };
}
