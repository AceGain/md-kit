import { preloadEditors } from '../editors/editorLoader.ts';
import { LazyStore } from '@tauri-apps/plugin-store';
import { readTextFile } from '../lib/tauri.ts';
import { normalizeFsPath } from '../lib/workspaceFiles.ts';
import type { DocumentTab, EditorViewMode } from '../types/editor.ts';
import { diskTab, tabSelection, useEditorStore } from './useEditorStore.ts';

type Pane = 'source' | 'preview';
type Position = { cursor: number; scroll: number };
type Positions = Partial<Record<Pane, Position>>;
interface Session {
  version: string;
  files: { path: string; positions: Positions }[];
  active: string | null;
  mode: EditorViewMode;
  collapsed: boolean;
}

const store = new LazyStore('update-session.json', { autoSave: false });
const sessionKey = 'restart';
const positions = new Map<string, Positions>();
const mounted = new Set<() => void>();
const restored = new Map<string, Positions>();

// Detached panes retain their last location. Mounted panes are sampled just before restart.
export function trackPosition(id: string, pane: Pane, read: () => Position) {
  const capture = () => {
    if (useEditorStore.getState().tabs.some(tab => tab.id === id)) {
      positions.set(id, { ...positions.get(id), [pane]: read() });
    }
  };
  mounted.add(capture);
  return () => {
    mounted.delete(capture);
    capture();
  };
}

export function restoredPosition(id: string, pane: Pane) {
  const entry = restored.get(id);
  const position = entry?.[pane];
  if (!position || !Number.isFinite(position.scroll) || !Number.isSafeInteger(position.cursor)) return;
  return { ...position, done: () => { delete entry[pane]; } };
}

useEditorStore.subscribe(({ tabs }, prev) => {
  if (tabs.length >= prev.tabs.length) return;
  const open = new Set(tabs.map(t => t.id));
  for (const tab of prev.tabs) {
    if (!open.has(tab.id)) {
      positions.delete(tab.id);
      restored.delete(tab.id);
    }
  }
});

export async function saveUpdateSession(version: string) {
  for (const capture of mounted) capture();
  const { tabs, activeTabId, viewMode, isSidebarCollapsed } = useEditorStore.getState();
  // Workspace paths, split ratio and sidebar width are already persisted by the editor.
  const session: Session = {
    version,
    files: tabs.flatMap(tab => tab.filePath ? [{
      path: tab.filePath,
      positions: { ...positions.get(tab.id), ...restored.get(tab.id) },
    }] : []),
    active: tabs.find(tab => tab.id === activeTabId)?.filePath ?? null,
    mode: viewMode,
    collapsed: isSidebarCollapsed,
  };
  await store.set(sessionKey, session);
  await store.save();
}

export async function clearUpdateSession() {
  await store.delete(sessionKey);
  await store.save();
}

export async function restoreUpdateSession() {
  const session = await store.get<Session>(sessionKey);
  if (!session) return;
  if (!Array.isArray(session.files) || !['source', 'split', 'wysiwyg'].includes(session.mode)) {
    await clearUpdateSession();
    return;
  }
  if (session.files.length) preloadEditors(session.mode);
  const tabs: DocumentTab[] = [];
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const file of session.files) {
    if (!file || typeof file.path !== 'string') continue;
    const key = normalizeFsPath(file.path);
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const tab = diskTab(file.path, await readTextFile(file.path));
      tabs.push(tab);
      restored.set(tab.id, file.positions ?? {});
    } catch {
      missing.push(file.path);
    }
  }
  useEditorStore.setState(current => {
    // Never discard work if the user began editing while files were being read.
    const pristine = current.tabs === useEditorStore.getInitialState().tabs;
    const existing = new Set(current.tabs.map(t => t.filePath && normalizeFsPath(t.filePath)));
    const next = [...current.tabs];
    for (const tab of tabs) {
      if (tab.filePath && !existing.has(normalizeFsPath(tab.filePath))) next.push(tab);
      else restored.delete(tab.id);
    }
    const active = next.find(tab => tab.filePath === session.active) ?? next[0];
    const selection = tabSelection(next, pristine ? active?.id ?? null : current.activeTabId, current.recentTabIds);
    return pristine ? {
      ...selection, viewMode: session.mode,
      isSidebarCollapsed: session.collapsed === true,
    } : selection;
  });
  await clearUpdateSession();
  return { version: session.version, missing };
}
