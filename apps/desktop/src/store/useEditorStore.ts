import { readThemePreferences, themeDefaults, type Family } from '../themes/preferences.ts';
import { preloadEditors } from '../editors/editorLoader.ts';
import {
  firstLaunch, STORAGE_SETTINGS_KEY, STORAGE_LAUNCHED_KEY,
  STORAGE_RECENT_KEY, STORAGE_WORKSPACE_KEY, STORAGE_WORKSPACES_KEY,
} from '../lib/launch.ts';
import { SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH } from '../lib/outlineLayout.ts';
import { languagePreference } from '../i18n/languages.ts';
import { applyLanguage, t } from '../i18n/index.ts';
import { normalizeFsPath, isSameOrInsidePath } from '../lib/workspaceFiles.ts';
import { create } from 'zustand';
import { diskFormat, diskSnapshot, diskText, nativeFormat, type DocumentRead } from '../lib/lineEndings.ts';
import { welcomeMarkdown } from '../lib/sampleDoc.ts';
import { DEFAULT_SHORTCUTS, loadShortcuts } from '../lib/shortcuts.ts';
import {
  copyEntryTo,
  createDirectory,
  createMarkdownFile,
  deleteEntry,
  duplicateEntry,
  getFileNameFromPath,
  isDocumentLaunch,
  moveEntryTo,
  openFolderDialog,
  openMarkdownFileDialog,
  readDirTree,
  readDocument,
  renameEntry,
  saveMarkdownFileDialog,
  searchWorkspaceFiles,
  writeDocument,
} from '../lib/tauri.ts';
import type {
  AppSettings,
  CursorInfo,
  DocumentTab,
  EditorViewMode,
  RecentFile,
  RecentSortOrder,
  SearchHit,
  SettingsSection,
  WorkspaceFolder,
  WorkspaceSortOrder,
} from '../types/editor';

const STORAGE_RECENT_SORT_KEY = 'mdkit.recentSort.v1';
const STORAGE_WORKSPACE_SORT_KEY = 'mdkit.workspaceSort.v1';
const STORAGE_SIDEBAR_MANUAL_WIDTH_KEY = 'mdkit.sidebarManualWidth.v1';
const STORAGE_SPLIT_RATIO_KEY = 'mdkit.splitRatio.v1';

export const SPLIT_RATIO_MIN = 0.25;
export const SPLIT_RATIO_MAX = 0.75;
export const SPLIT_RATIO_DEFAULT = 0.5;

function loadStoredSplitRatio(): number {
  try {
    const stored = localStorage.getItem(STORAGE_SPLIT_RATIO_KEY);
    if (stored === null) return SPLIT_RATIO_DEFAULT;
    const raw = Number(stored);
    if (Number.isFinite(raw) && raw >= SPLIT_RATIO_MIN && raw <= SPLIT_RATIO_MAX) {
      return raw;
    }
    return SPLIT_RATIO_DEFAULT;
  } catch {
    return SPLIT_RATIO_DEFAULT;
  }
}

function loadStoredSidebarManualWidth(): number | null {
  try {
    const stored = localStorage.getItem(STORAGE_SIDEBAR_MANUAL_WIDTH_KEY);
    if (stored === null) return null;
    const raw = Number(stored);
    if (
      Number.isFinite(raw) &&
      raw >= SIDEBAR_MIN_WIDTH &&
      raw <= SIDEBAR_MAX_WIDTH
    ) {
      return Math.round(raw);
    }
    return null;
  } catch {
    return null;
  }
}

const DEFAULT_SETTINGS: AppSettings = {
  language: 'system',
  shortcuts: DEFAULT_SHORTCUTS,
  markdown: {
    tables: true,
    taskLists: true,
    math: true,
    mermaid: true,
    codeHighlight: true,
    relativeImages: true,
    frontmatter: true,
  },
  ...themeDefaults,
  colorMode: 'system',
  fontSize: 15,
  lineHeight: 1.75,
  contentWidth: 'standard',
  integratedTitleBar: false,
  autoResizeSidebar: true,
  autoCollapseSidebar: true,
  showTreeGuides: false,
  showRecentFiles: true,
  showOtherFiles: false,
  showOutline: true,
  autoCollapseOutline: true,
  showEditorToolbar: true,
  nativePreview: false,
  showYamlInPreview: true,
  showSourceLineNumbers: true,
  splitScrollSync: true,
  showWelcomeOnStartup: false,
  autoSave: false,
  checkUpdatesOnStartup: true,
  autoDownloadUpdates: true,
  spellCheck: false,
  defaultAssetsDir: './assets',
};

function loadStoredSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    // Migrate separate light/dark choices to the currently visible family.
    const { showFrontmatter: _show, propertyDisplay: _display, modeThemes,
      accent: _accent, ...stored } = JSON.parse(raw);
    if (modeThemes) {
      const dark = stored.colorMode === 'dark' || (stored.colorMode !== 'light' &&
        window.matchMedia?.('(prefers-color-scheme: dark)').matches);
      stored.theme = modeThemes[dark ? 'dark' : 'light'] ?? stored.theme;
    }
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      ...readThemePreferences(stored),
      colorMode: stored.colorMode === 'light' || stored.colorMode === 'dark' ? stored.colorMode : 'system',
      language: languagePreference(stored.language),
      shortcuts: loadShortcuts(stored.shortcuts),
      markdown: { ...DEFAULT_SETTINGS.markdown, ...stored.markdown },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

// A rename can land on a stale recent path. Keep one record per file, in
// recency order, including across Windows casing or slash changes.
function uniqueRecent(files: RecentFile[]) {
  const seen = new Set<string>();
  return files.filter(file => {
    if (typeof file?.path !== 'string' || !file.path || typeof file.name !== 'string') return false;
    const key = normalizeFsPath(file.path);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 15);
}

function loadStoredRecent(): RecentFile[] {
  try {
    const raw = localStorage.getItem(STORAGE_RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? uniqueRecent(parsed) : [];
  } catch {
    return [];
  }
}

function persistRecent(files: RecentFile[]) {
  const recentFiles = uniqueRecent(files);
  try {
    localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(recentFiles));
  } catch {
    // A storage quota error should not block file operations.
  }
  return recentFiles;
}

function recordRecent(files: RecentFile[], path: string, name: string) {
  return persistRecent([{ path, name, openedAt: Date.now() }, ...files]);
}

function loadStoredRecentSort(): RecentSortOrder {
  try {
    const raw = localStorage.getItem(STORAGE_RECENT_SORT_KEY);
    if (raw === 'recent' || raw === 'name-asc' || raw === 'name-desc') {
      return raw;
    }
    return 'recent';
  } catch {
    return 'recent';
  }
}

function loadStoredWorkspaceSort(): WorkspaceSortOrder {
  try {
    const raw = localStorage.getItem(STORAGE_WORKSPACE_SORT_KEY);
    if (raw === 'added' || raw === 'name-asc' || raw === 'name-desc') {
      return raw;
    }
    return 'added';
  } catch {
    return 'added';
  }
}

function remapMovedPath(
  candidate: string,
  oldBase: string,
  newBase: string,
): string | null {
  const normCand = normalizeFsPath(candidate);
  const normOld = normalizeFsPath(oldBase);
  if (normCand === normOld) {
    return newBase;
  }
  if (normCand.startsWith(`${normOld}/`)) {
    const cleanOld = oldBase.replace(/[\\/]+$/, '');
    const cleanNew = newBase.replace(/[\\/]+$/, '');
    const suffix = candidate.slice(cleanOld.length);
    return `${cleanNew}${suffix}`;
  }
  return null;
}

function loadStoredWorkspaces(): WorkspaceFolder[] {
  try {
    const rawList = localStorage.getItem(STORAGE_WORKSPACES_KEY);
    if (rawList) {
      const parsed = JSON.parse(rawList);
      if (Array.isArray(parsed)) {
        const seen = new Set<string>();
        const list: WorkspaceFolder[] = [];
        for (const item of parsed) {
          if (typeof item === 'string' && item.trim()) {
            const norm = normalizeFsPath(item);
            if (!seen.has(norm)) {
              seen.add(norm);
              list.push({
                path: item,
                name: getFileNameFromPath(item),
                tree: [],
              });
            }
          }
        }
        return list;
      }
    }
    // Migrate legacy single workspace path if present
    const legacy = localStorage.getItem(STORAGE_WORKSPACE_KEY);
    if (legacy && legacy.trim()) {
      const migrated: WorkspaceFolder[] = [
        { path: legacy, name: getFileNameFromPath(legacy), tree: [] },
      ];
      localStorage.setItem(STORAGE_WORKSPACES_KEY, JSON.stringify([legacy]));
      return migrated;
    }
    return [];
  } catch {
    return [];
  }
}

function persistWorkspacePaths(workspaces: WorkspaceFolder[]): void {
  try {
    localStorage.setItem(
      STORAGE_WORKSPACES_KEY,
      JSON.stringify(workspaces.map((w) => w.path)),
    );
  } catch {
    // ignore
  }
}

function createWelcomeTab(): DocumentTab {
  const content = welcomeMarkdown();
  return {
    id: 'tab-welcome',
    title: t($ => $.editor.welcome),
    filePath: null,
    content,
    savedContent: content,
    eol: '\n',
    revision: 0,
    updatedAt: Date.now(),
  };
}

let tabCounter = 1;

export { diskSnapshot };

export function diskTab(filePath: string, raw: DocumentRead): DocumentTab {
  return {
    id: `tab-${Date.now()}-${++tabCounter}`,
    title: getFileNameFromPath(filePath),
    filePath,
    ...diskSnapshot(raw),
    revision: 1,
    updatedAt: Date.now(),
  };
}

let searchGeneration = 0;
const workspaceReads = new Map<string, symbol>();
const deleting = new Set<string>();
const writingPaths = new Set<string>();
const writes = new Map<string, Promise<string | null>>();
export const isWriting = (id: string) => writes.has(id);
const flushers = new Map<string, Set<() => void>>();

export function registerEditor(tabId: string, flush: () => void) {
  const editors = flushers.get(tabId) ?? new Set();
  editors.add(flush);
  flushers.set(tabId, editors);
  return () => {
    editors.delete(flush);
    if (!editors.size) flushers.delete(tabId);
  };
}

export function flushEditors(tabId?: string | null) {
  if (!tabId) return;
  flushers.get(tabId)?.forEach((flush) => flush());
}

export function needsSave(tab: DocumentTab) {
  return tab.content !== tab.savedContent || tab.diskChange === 'missing';
}

export function dirtyTabs() {
  const state = useEditorStore.getState();
  flushEditors(state.activeTabId);
  return useEditorStore.getState().tabs.filter(needsSave);
}

// Share path updates between workspace actions and confirmed external renames.
// Preserve tab IDs, pending edits, selection history and the saved disk baseline.
export function remapDocumentPaths(srcPath: string, movedPath: string) {
  useEditorStore.setState((state) => {
    const nextTabs = state.tabs.map((tab) => {
      if (!tab.filePath) return tab;
      const remapped = remapMovedPath(tab.filePath, srcPath, movedPath);
      if (!remapped) return tab;
      return {
        ...tab,
        filePath: remapped,
        title: getFileNameFromPath(remapped),
      };
    });
    const nextRecent = state.recentFiles.map((item) => {
      const remapped = remapMovedPath(item.path, srcPath, movedPath);
      if (!remapped) return item;
      return {
        ...item,
        path: remapped,
        name: getFileNameFromPath(remapped),
      };
    });
    return { tabs: nextTabs, recentFiles: persistRecent(nextRecent) };
  });
}

export async function waitForDocumentWrite(id: string) {
  while (writes.has(id)) await writes.get(id)!.catch(() => null);
}

export async function finishWrites() {
  while (writes.size) await Promise.all([...writes.values()]);
}

// Keep the tab strip in opening order. Only the switcher and overflow
// priority use the separate, most-recent-first list.
export function tabSelection(tabs: DocumentTab[], activeTabId: string | null, previous: readonly string[]) {
  const remaining = new Set(tabs.map(tab => tab.id));
  const recentTabIds = [];
  if (activeTabId && remaining.delete(activeTabId)) recentTabIds.push(activeTabId);
  for (const id of previous) {
    if (remaining.delete(id)) recentTabIds.push(id);
  }
  recentTabIds.push(...remaining);
  return { tabs, activeTabId, recentTabIds };
}

type EntryTarget = {
  path: string;
  name: string;
  isDir: boolean;
  // Recently opened files can be outside every workspace.
  workspaceRoot: string | null;
};

export type OpeningFile = { path: string | null; error?: never } | { path: string; error: string };

interface EditorStore {
  tabs: DocumentTab[];
  // Presentation only. Never expose a not-yet-read file to save or the CLI.
  openingFile: OpeningFile | null;
  activeTabId: string | null;
  recentTabIds: string[];
  viewMode: EditorViewMode;
  activeView: 'editor' | 'settings';
  activeSettingsSection: SettingsSection;
  settingsSearchQuery: string;
  workspaces: WorkspaceFolder[];
  workspaceSortOrder: WorkspaceSortOrder;
  recentFiles: RecentFile[];
  recentSortOrder: RecentSortOrder;
  activeHeadingId: string;
  cursorInfo: CursorInfo;
  searchQuery: string;
  searchTarget: { tabId: string; line: number } | null;
  searchHits: SearchHit[];
  isSearching: boolean;
  isSearchOpen: boolean;
  isCommandPaletteOpen: boolean;
  isSidebarCollapsed: boolean;
  sidebarManualWidth: number | null;
  splitRatio: number;
  pendingCloseTabIds: readonly string[];
  pendingRemoveWorkspacePath: string | null;
  pendingCreateEntry: {
    kind: 'file' | 'folder';
    parentDir: string;
    workspaceRoot: string;
    parentName: string;
  } | null;
  pendingRenameEntry: EntryTarget | null;
  pendingDeleteEntry: EntryTarget | null;
  themePreview?: Family;
  settings: AppSettings;

  // Tab & document actions
  createNewTab: () => void;
  selectTab: (tabId: string, cycleOrder?: readonly string[]) => void;
  closeTab: (tabId: string) => void;
  requestCloseTab: (tabId: string) => void;
  requestCloseTabs: (tabIds: readonly string[]) => void;
  closeTabs: (tabIds: readonly string[]) => void;
  cancelCloseTab: () => void;
  updateTabContent: (tabId: string, content: string, revision: number) => void;
  openFileByPath: (filePath: string, expiresAt?: number) => Promise<void>;
  openFileViaDialog: () => Promise<string | null>;
  saveTabById: (tabId: string, forceSaveAs?: boolean, canSave?: (tab: DocumentTab) => boolean) => Promise<string | null>;
  saveActiveFile: (forceSaveAs?: boolean) => Promise<string | null>;

  // Workspace & search
  openWorkspaceFolder: () => Promise<string | null>;
  removeWorkspaceFolder: (rootPath: string) => void;
  requestRemoveWorkspace: (rootPath: string) => void;
  cancelRemoveWorkspace: () => void;
  requestCreateEntry: (payload: {
    kind: 'file' | 'folder';
    parentDir: string;
    workspaceRoot: string;
    parentName: string;
  }) => void;
  cancelCreateEntry: () => void;
  createEntryInWorkspace: (
    kind: 'file' | 'folder',
    parentDir: string,
    workspaceRoot: string,
    name: string,
  ) => Promise<string>;
  requestRenameEntry: (payload: EntryTarget) => void;
  cancelRenameEntry: () => void;
  renameEntryInWorkspace: (
    path: string,
    workspaceRoot: string | null,
    newName: string,
  ) => Promise<string>;
  requestDeleteEntry: (payload: EntryTarget) => void;
  cancelDeleteEntry: () => void;
  deleteEntryInWorkspace: (
    path: string,
    workspaceRoot: string | null,
    isDir: boolean,
  ) => Promise<void>;
  duplicateEntryInWorkspace: (
    path: string,
    workspaceRoot: string | null,
  ) => Promise<string>;
  copyEntryToFolder: (srcPath: string) => Promise<string | null>;
  moveEntryToFolder: (srcPath: string) => Promise<string | null>;
  loadAllWorkspaces: () => Promise<void>;
  refreshWorkspaceTree: (rootPath?: string) => Promise<void>;
  setSearchQuery: (query: string) => void;
  runWorkspaceSearch: (query: string) => Promise<void>;
  setSearchOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSidebarManualWidth: (width: number) => void;
  resetSidebarWidth: () => void;
  setSplitRatio: (ratio: number) => void;
  resetSplitRatio: () => void;
  removeRecentFile: (path: string) => void;
  clearRecentFiles: () => void;
  setRecentSortOrder: (order: RecentSortOrder) => void;
  setWorkspaceSortOrder: (order: WorkspaceSortOrder) => void;

  // View & outline
  setViewMode: (mode: EditorViewMode) => void;
  setActiveView: (view: 'editor' | 'settings') => void;
  setActiveSettingsSection: (section: SettingsSection) => void;
  setSettingsSearchQuery: (query: string) => void;
  setActiveHeadingId: (id: string) => void;
  setCursorInfo: (info: CursorInfo) => void;

  // Settings
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetSettings: () => void;
}

export function preloadStartupEditor() {
  const { settings, viewMode } = useEditorStore.getState();
  if (firstLaunch() || settings.showWelcomeOnStartup || '__MDKIT_OPEN_ON_START__' in window) {
    return preloadEditors(viewMode);
  }
}

export function initializeStartupTabs(hasStartupFiles: boolean) {
  // Launching through a document counts as first use, even if the read fails.
  const first = firstLaunch();
  try { localStorage.setItem(STORAGE_LAUNCHED_KEY, '1'); } catch { /* Storage unavailable */ }
  const { tabs, settings, openingFile } = useEditorStore.getState();
  if (hasStartupFiles) return;
  if (!tabs.length && (first || settings.showWelcomeOnStartup)) {
    const tab = createWelcomeTab();
    useEditorStore.setState({ ...tabSelection([tab], tab.id, []), openingFile: null });
  } else if (openingFile?.path === null) {
    // The WebView may have reloaded after the native queue was consumed.
    useEditorStore.setState({ openingFile: null });
  }
}

// Explorer requests are serialized by subscribeOpenFiles. Leave an existing
// editor usable until its replacement has actually been read.
export async function openExplorerFile(path: string) {
  const { activeTabId, openFileByPath } = useEditorStore.getState();
  if (activeTabId) return openFileByPath(path);
  const openingFile = { path };
  useEditorStore.setState({ openingFile });
  try {
    await openFileByPath(path);
  } catch (error) {
    if (useEditorStore.getState().openingFile !== openingFile) throw error;
    useEditorStore.setState({ openingFile: { path, error: String(error) } });
  }
}

export const useEditorStore = create<EditorStore>((set, get) => ({
  tabs: [],
  openingFile: isDocumentLaunch() ? { path: null } : null,
  activeTabId: null,
  recentTabIds: [],
  viewMode: 'wysiwyg',
  activeView: 'editor',
  activeSettingsSection: 'appearance',
  settingsSearchQuery: '',
  workspaces: loadStoredWorkspaces(),
  workspaceSortOrder: loadStoredWorkspaceSort(),
  recentFiles: loadStoredRecent(),
  recentSortOrder: loadStoredRecentSort(),
  activeHeadingId: '',
  cursorInfo: { line: 1, column: 1, selectedChars: 0 },
  searchQuery: '',
  searchTarget: null,
  searchHits: [],
  isSearching: false,
  isSearchOpen: false,
  isCommandPaletteOpen: false,
  isSidebarCollapsed: false,
  sidebarManualWidth: loadStoredSidebarManualWidth(),
  splitRatio: loadStoredSplitRatio(),
  pendingCloseTabIds: [],
  pendingRemoveWorkspacePath: null,
  pendingCreateEntry: null,
  pendingRenameEntry: null,
  pendingDeleteEntry: null,
  settings: loadStoredSettings(),

  createNewTab: () => {
    flushEditors(get().activeTabId);
    const num = ++tabCounter;
    const metadata = get().settings.markdown.frontmatter
      ? t($ => $.editor.metadata, { num, date: new Date().toISOString().slice(0, 10) })
      : '';
    const content = metadata + t($ => $.editor.initialTitle, { num });
    const tab: DocumentTab = {
      id: `tab-${Date.now()}-${num}`,
      title: t($ => $.editor.initialFile, { num }),
      filePath: null,
      content,
      savedContent: '',
      eol: '\n',
      revision: 0,
      updatedAt: Date.now(),
    };
    set((state) => ({
      ...tabSelection([...state.tabs, tab], tab.id, state.recentTabIds),
      openingFile: null,
      activeView: 'editor',
      cursorInfo: { line: 1, column: 1, selectedChars: 0 },
    }));
  },

  selectTab: (tabId, cycleOrder) => {
    if (!get().tabs.some(tab => tab.id === tabId)) return;
    flushEditors(get().activeTabId);
    set((state) => ({
      ...tabSelection(state.tabs, tabId, cycleOrder ?? state.recentTabIds),
      openingFile: null,
      activeView: 'editor',
      cursorInfo: { line: 1, column: 1, selectedChars: 0 },
    }));
  },

  closeTab: (tabId) => get().closeTabs([tabId]),

  closeTabs: (tabIds) => {
    const closing = new Set(tabIds);
    set((state) => {
      const tabs = state.tabs.filter(tab => !closing.has(tab.id));
      if (tabs.length === state.tabs.length) return state;
      let active = state.activeTabId;
      if (active && closing.has(active)) {
        const index = state.tabs.findIndex(tab => tab.id === active);
        active = state.tabs.slice(index + 1).find(tab => !closing.has(tab.id))?.id
          ?? tabs[tabs.length - 1]?.id ?? null;
      }
      return {
        ...tabSelection(tabs, active, state.recentTabIds),
        pendingCloseTabIds: state.pendingCloseTabIds.filter(id => !closing.has(id)),
      };
    });
  },

  requestCloseTab: (tabId) => get().requestCloseTabs([tabId]),

  requestCloseTabs: (tabIds) => {
    // Keep the whole selection open until the user decides. A save dialog
    // may open another document, so never infer targets from the active tab.
    const closing = new Set(tabIds);
    tabIds.forEach(flushEditors);
    const targets = get().tabs.filter(tab => closing.has(tab.id));
    for (const tab of targets) {
      const pending = writes.get(tab.id);
      if (pending) {
        // An undo while writing can make an apparently clean tab dirty again.
        void pending.then(() => get().requestCloseTabs(tabIds), () => {});
        return;
      }
    }
    if (targets.some(needsSave)) {
      set({ pendingCloseTabIds: targets.map(tab => tab.id) });
    } else {
      get().closeTabs(tabIds);
    }
  },

  cancelCloseTab: () => {
    set({ pendingCloseTabIds: [] });
  },

  updateTabContent: (tabId, content, revision) => {
    set((state) => {
      const current = state.tabs.find((tab) => tab.id === tabId);
      if (!current || current.revision !== revision || current.content === content) {
        return state;
      }
      return {
        tabs: state.tabs.map((tab) =>
          tab === current
            ? { ...tab, content, revision: revision + 1, updatedAt: Date.now() }
            : tab,
        ),
      };
    });
  },

  openFileByPath: async (filePath, expiresAt = Infinity) => {
    const findOpen = () => get().tabs.find((t) =>
      t.filePath && normalizeFsPath(t.filePath) === normalizeFsPath(filePath),
    );
    const existing = findOpen();
    if (existing) {
      get().selectTab(existing.id);
      return;
    }

    preloadEditors(get().viewMode);
    const raw = await readDocument(filePath);
    if (Date.now() >= expiresAt) return;
    const openedDuringRead = findOpen();
    if (openedDuringRead) {
      get().selectTab(openedDuringRead.id);
      return;
    }
    flushEditors(get().activeTabId);
    const tab = diskTab(filePath, raw);

    set((state) => ({
      ...tabSelection([...state.tabs, tab], tab.id, state.recentTabIds),
      openingFile: null,
      activeView: 'editor',
      recentFiles: recordRecent(state.recentFiles, filePath, tab.title),
    }));
  },

  openFileViaDialog: async () => {
    const selected = await openMarkdownFileDialog();
    if (!selected) return null;
    await get().openFileByPath(selected);
    return selected;
  },

  saveTabById: async (tabId, forceSaveAs = false, canSave) => {
    flushEditors(tabId);
    const snapshot = get().tabs.find((tab) => tab.id === tabId);
    if (!snapshot) return null;

    // Serialize writes per document. A queued save follows a successful Save As
    // but always writes the text captured at the time of the request.
    const previous = writes.get(tabId);
    const write = async () => {
      if (previous) await previous.catch(() => null);
      const current = get().tabs.find((tab) => tab.id === tabId);
      // Recheck a noninteractive request after waiting for any preceding save
      // and again after async encoding. Never fall through to a dialog for it.
      if (!current || (canSave && (forceSaveAs || !current.filePath || current.diskChange || !canSave(current)))) return null;
      const path = (!forceSaveAs && !current.diskChange && current.filePath) ||
        await saveMarkdownFileDialog(current.title || 'Untitled.md');
      if (!path) return null;
      const encoded = diskText(current, snapshot.content);
      const text = typeof encoded === 'string' ? encoded : await encoded;
      const latest = get().tabs.find((tab) => tab.id === tabId);
      if (!latest || latest.filePath !== current.filePath || (canSave && !canSave(latest))) return null;
      if (get().tabs.some((tab) => tab.id !== tabId && tab.filePath &&
          normalizeFsPath(tab.filePath) === normalizeFsPath(path))) {
        throw new Error(t($ => $.errors.alreadyOpen));
      }
      if ([...deleting].some(base => isSameOrInsidePath(path, base))) {
        throw new Error(t($ => $.errors.deleting));
      }
      const sameFile = current.filePath && normalizeFsPath(current.filePath) === normalizeFsPath(path);
      // Save As writes to a path not yet associated with the tab.
      const target = normalizeFsPath(path);
      if (writingPaths.has(target)) throw new Error(t($ => $.errors.saving));
      writingPaths.add(target);
      let result;
      try {
        result = await writeDocument(path, text, current, !!sameFile, snapshot.content);
      } finally {
        writingPaths.delete(target);
      }
      const format = result?.format && result.savedDisk === undefined
        ? nativeFormat(result.format) : diskFormat(result?.savedDisk ?? text, current.eol);
      const name = getFileNameFromPath(path);
      set((state) => ({
        tabs: state.tabs.map((tab) =>
          tab.id === tabId && tab.filePath === current.filePath
            ? { ...tab, title: name, filePath: path, savedContent: snapshot.content, diskChange: undefined, ...format }
            : tab,
        ),
        recentFiles: recordRecent(state.recentFiles, path, name),
      }));

      if (current.filePath !== path) {
        await Promise.all(get().workspaces
          .filter((ws) => isSameOrInsidePath(path, ws.path))
          .map((ws) => get().refreshWorkspaceTree(ws.path)));
      }
      return path;
    };
    const pending = write();
    writes.set(tabId, pending);
    try {
      return await pending;
    } finally {
      if (writes.get(tabId) === pending) writes.delete(tabId);
    }
  },

  saveActiveFile: async (forceSaveAs = false) => {
    const { activeTabId } = get();
    if (!activeTabId) return null;
    return get().saveTabById(activeTabId, forceSaveAs);
  },

  openWorkspaceFolder: async () => {
    const folder = await openFolderDialog();
    if (!folder) return null;

    const normFolder = normalizeFsPath(folder);
    const existing = get().workspaces;
    let nextWorkspaces = existing;

    if (!existing.some((ws) => normalizeFsPath(ws.path) === normFolder)) {
      nextWorkspaces = [
        ...existing,
        { path: folder, name: getFileNameFromPath(folder), tree: [] },
      ];
      persistWorkspacePaths(nextWorkspaces);
      set({ workspaces: nextWorkspaces });
    }

    await get().refreshWorkspaceTree(folder);
    return folder;
  },

  removeWorkspaceFolder: (rootPath) => {
    const normTarget = normalizeFsPath(rootPath);
    set((state) => {
      const next = state.workspaces.filter(
        (ws) => normalizeFsPath(ws.path) !== normTarget,
      );
      persistWorkspacePaths(next);
      return {
        workspaces: next,
        pendingRemoveWorkspacePath:
          state.pendingRemoveWorkspacePath &&
          normalizeFsPath(state.pendingRemoveWorkspacePath) === normTarget
            ? null
            : state.pendingRemoveWorkspacePath,
      };
    });
  },

  requestRemoveWorkspace: (rootPath) => {
    set({ pendingRemoveWorkspacePath: rootPath });
  },

  cancelRemoveWorkspace: () => {
    set({ pendingRemoveWorkspacePath: null });
  },

  requestCreateEntry: (payload) => {
    set({ pendingCreateEntry: payload });
  },

  cancelCreateEntry: () => {
    set({ pendingCreateEntry: null });
  },

  createEntryInWorkspace: async (kind, parentDir, workspaceRoot, name) => {
    const createdPath =
      kind === 'file'
        ? await createMarkdownFile(parentDir, name)
        : await createDirectory(parentDir, name);
    await get().refreshWorkspaceTree(workspaceRoot);
    if (kind === 'file') {
      await get().openFileByPath(createdPath);
    }
    set({ pendingCreateEntry: null });
    return createdPath;
  },

  requestRenameEntry: (payload) => {
    set({ pendingRenameEntry: payload });
  },

  cancelRenameEntry: () => {
    set({ pendingRenameEntry: null });
  },

  renameEntryInWorkspace: async (path, workspaceRoot, newName) => {
    const nextPath = await renameEntry(path, newName);
    if (nextPath !== path) remapDocumentPaths(path, nextPath);
    set({ pendingRenameEntry: null });
    if (workspaceRoot) await get().refreshWorkspaceTree(workspaceRoot);
    return nextPath;
  },

  requestDeleteEntry: (payload) => {
    flushEditors(get().activeTabId);
    set({ pendingDeleteEntry: payload });
  },

  cancelDeleteEntry: () => {
    set({ pendingDeleteEntry: null });
  },

  deleteEntryInWorkspace: async (path, workspaceRoot, isDir) => {
    const affected = (tab: DocumentTab) => tab.filePath && isSameOrInsidePath(tab.filePath, path);
    flushEditors(get().activeTabId);
    if ([...writingPaths].some(target => isSameOrInsidePath(target, path)) ||
        get().tabs.some(tab => affected(tab) &&
        (needsSave(tab) || writes.has(tab.id)))) {
      throw new Error(t($ => $.errors.busy));
    }
    if ([...deleting].some(base => isSameOrInsidePath(path, base) || isSameOrInsidePath(base, path))) {
      throw new Error(t($ => $.errors.removing));
    }
    deleting.add(path);
    try {
      await deleteEntry(path, isDir);
      flushEditors(get().activeTabId);
    } finally {
      deleting.delete(path);
    }
    set((state) => {
      // An edit delivered while the native delete was in flight must survive.
      const nextTabs = state.tabs.flatMap((tab): DocumentTab[] => {
        if (!affected(tab)) return [tab];
        return tab.content === tab.savedContent ? [] : [{ ...tab, filePath: null, diskChange: undefined }];
      });
      let nextActiveId = state.activeTabId;
      if (nextActiveId && !nextTabs.some((t) => t.id === nextActiveId)) {
        nextActiveId = nextTabs[0]?.id ?? null;
      }
      const nextRecent = state.recentFiles.filter(
        (item) => !isSameOrInsidePath(item.path, path),
      );
      return {
        ...tabSelection(nextTabs, nextActiveId, state.recentTabIds),
        recentFiles: persistRecent(nextRecent),
        pendingDeleteEntry: null,
      };
    });
    if (workspaceRoot) await get().refreshWorkspaceTree(workspaceRoot);
  },

  duplicateEntryInWorkspace: async (path, workspaceRoot) => {
    const copiedPath = await duplicateEntry(path);
    if (workspaceRoot) await get().refreshWorkspaceTree(workspaceRoot);
    return copiedPath;
  },

  copyEntryToFolder: async (srcPath) => {
    const destDir = await openFolderDialog();
    if (!destDir) return null;
    const copiedPath = await copyEntryTo(srcPath, destDir);
    await get().refreshWorkspaceTree();
    return copiedPath;
  },

  moveEntryToFolder: async (srcPath) => {
    const destDir = await openFolderDialog();
    if (!destDir) return null;
    const movedPath = await moveEntryTo(srcPath, destDir);
    remapDocumentPaths(srcPath, movedPath);
    await get().refreshWorkspaceTree();
    return movedPath;
  },

  loadAllWorkspaces: async () => {
    await Promise.all(get().workspaces.map((ws) => get().refreshWorkspaceTree(ws.path)));
  },

  refreshWorkspaceTree: async (rootPath) => {
    if (!rootPath) return get().loadAllWorkspaces();
    const key = normalizeFsPath(rootPath);
    const request = Symbol();
    workspaceReads.set(key, request);
    const { showOtherFiles } = get().settings;
    const listing = await readDirTree(rootPath, showOtherFiles)
      .then((result) => ({ ...result, readError: false }))
      .catch(() => ({ tree: [], readError: true }));

    // A newer filter, manual refresh or file operation may have started another scan.
    if (workspaceReads.get(key) !== request) return;
    workspaceReads.delete(key);
    if (get().settings.showOtherFiles !== showOtherFiles) return;
    set((state) => ({
      workspaces: state.workspaces.map((ws) =>
        normalizeFsPath(ws.path) === key ? { ...ws, ...listing } : ws,
      ),
    }));
  },

  setSearchQuery: (query) => {
    if (query === get().searchQuery) return;
    searchGeneration++;
    set({ searchQuery: query, searchHits: [], isSearching: Boolean(query.trim()) });
  },

  runWorkspaceSearch: async (query) => {
    const generation = ++searchGeneration;
    const workspaces = get().workspaces;
    set({ searchQuery: query });
    if (!query.trim()) {
      set({ searchHits: [], isSearching: false });
      return;
    }
    set({ isSearching: true });
    try {
      const needle = query.trim().toLowerCase();
      flushEditors(get().activeTabId);
      const inScope = ({ filePath }: DocumentTab) => !workspaces.length ||
        (filePath !== null && workspaces.some(ws => isSameOrInsidePath(filePath, ws.path)));
      const excluded = get().tabs.filter(inScope).flatMap(tab => tab.filePath ? [tab.filePath] : []);
      // Exclude open documents before the backend applies its result limit.
      const results = await Promise.all(workspaces.map(ws =>
        searchWorkspaceFiles(ws.path, query, excluded).catch(() => [] as SearchHit[])));
      if (generation !== searchGeneration) return;
      // The editor can change while the native directory scan is pending.
      flushEditors(get().activeTabId);
      const open = get().tabs.filter(inScope);
      const hits: SearchHit[] = [];
      const seen = new Set<string>();
      const add = (hit: SearchHit) => {
        const key = normalizeFsPath(hit.path) + ':' + hit.line;
        if (seen.has(key)) return;
        seen.add(key);
        hits.push(hit);
      };
      for (const tab of open) {
        const path = tab.filePath ?? tab.id;
        let line = 0;
        for (const text of tab.content.split('\n')) {
          line++;
          if (text.toLowerCase().includes(needle)) {
            add({ path, name: tab.title, line, snippet: text.trim().slice(0, 120) });
            if (hits.length === 100) break;
          }
        }
        if (hits.length === 100) break;
      }
      const paths = new Set(open.map(tab => normalizeFsPath(tab.filePath ?? tab.id)));
      for (const group of results) {
        for (const hit of group) {
          if (hits.length === 100) break;
          if (!paths.has(normalizeFsPath(hit.path))) add(hit);
        }
      }
      set({ searchHits: hits, isSearching: false });
    } catch {
      if (generation !== searchGeneration) return;
      set({ searchHits: [], isSearching: false });
    }
  },

  setSearchOpen: (open) => {
    flushEditors(get().activeTabId);
    searchGeneration++;
    set({ isSearchOpen: open, isSearching: false, searchHits: [] });
  },
  setCommandPaletteOpen: (open) => set({ isCommandPaletteOpen: open }),
  setSidebarCollapsed: (collapsed) => set({ isSidebarCollapsed: collapsed }),
  setSidebarManualWidth: (width) => {
    const clamped = Math.max(
      SIDEBAR_MIN_WIDTH,
      Math.min(SIDEBAR_MAX_WIDTH, Math.round(width)),
    );
    try {
      localStorage.setItem(STORAGE_SIDEBAR_MANUAL_WIDTH_KEY, String(clamped));
    } catch {
      // ignore
    }
    set({ sidebarManualWidth: clamped });
  },
  resetSidebarWidth: () => {
    try {
      localStorage.removeItem(STORAGE_SIDEBAR_MANUAL_WIDTH_KEY);
    } catch {
      // ignore
    }
    set({ sidebarManualWidth: null });
  },
  setSplitRatio: (ratio) => {
    const clamped = Math.max(
      SPLIT_RATIO_MIN,
      Math.min(SPLIT_RATIO_MAX, Math.round(ratio * 1000) / 1000),
    );
    try {
      localStorage.setItem(STORAGE_SPLIT_RATIO_KEY, String(clamped));
    } catch {
      // ignore
    }
    set({ splitRatio: clamped });
  },
  resetSplitRatio: () => {
    try {
      localStorage.removeItem(STORAGE_SPLIT_RATIO_KEY);
    } catch {
      // ignore
    }
    set({ splitRatio: SPLIT_RATIO_DEFAULT });
  },

  removeRecentFile: (path) => {
    const key = normalizeFsPath(path);
    set(state => ({
      recentFiles: persistRecent(state.recentFiles.filter(file => normalizeFsPath(file.path) !== key)),
    }));
  },

  clearRecentFiles: () => {
    try {
      localStorage.removeItem(STORAGE_RECENT_KEY);
    } catch {
      // ignore
    }
    set({ recentFiles: [] });
  },

  setRecentSortOrder: (order) => {
    try {
      localStorage.setItem(STORAGE_RECENT_SORT_KEY, order);
    } catch {
      // ignore
    }
    set({ recentSortOrder: order });
  },

  setWorkspaceSortOrder: (order) => {
    try {
      localStorage.setItem(STORAGE_WORKSPACE_SORT_KEY, order);
    } catch {
      // ignore
    }
    set({ workspaceSortOrder: order });
  },

  setViewMode: (viewMode) => {
    flushEditors(get().activeTabId);
    set({ viewMode });
  },

  setActiveView: (view) => {
    flushEditors(get().activeTabId);
    set((state) => ({
      activeView: view,
      settingsSearchQuery: view === 'editor' ? '' : state.settingsSearchQuery,
    }));
  },

  setActiveSettingsSection: (section) => {
    flushEditors(get().activeTabId);
    set({ activeSettingsSection: section, activeView: 'settings' });
  },

  setSettingsSearchQuery: (query) => set({ settingsSearchQuery: query }),

  setActiveHeadingId: (id) =>
    set((state) =>
      state.activeHeadingId === id ? state : { activeHeadingId: id },
    ),

  setCursorInfo: (info) =>
    set((state) =>
      state.cursorInfo.line === info.line &&
      state.cursorInfo.column === info.column &&
      state.cursorInfo.selectedChars === info.selectedChars
        ? state
        : { cursorInfo: info },
    ),

  updateSettings: (patch) => {
    set((state) => {
      const next = { ...state.settings, ...patch };
      try {
        localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      if (patch.autoResizeSidebar === true) {
        try {
          localStorage.removeItem(STORAGE_SIDEBAR_MANUAL_WIDTH_KEY);
        } catch {
          // ignore
        }
        return { settings: next, sidebarManualWidth: null };
      }
      return { settings: next };
    });
  },

  resetSettings: () => {
    try {
      localStorage.setItem(
        STORAGE_SETTINGS_KEY,
        JSON.stringify(DEFAULT_SETTINGS),
      );
      localStorage.removeItem(STORAGE_SIDEBAR_MANUAL_WIDTH_KEY);
      localStorage.removeItem(STORAGE_SPLIT_RATIO_KEY);
    } catch {
      // ignore
    }
    set({
      themePreview: undefined,
      settings: DEFAULT_SETTINGS,
      sidebarManualWidth: null,
      splitRatio: SPLIT_RATIO_DEFAULT,
    });
  },
}));

// Keep one debounce per file. Switching tabs and unrelated UI updates leave it alone.
export function watchAutoSave(onError: (message: string) => void) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const sync = (state: EditorStore, prev?: EditorStore) => {
    if (state.tabs === prev?.tabs && state.settings.autoSave === prev.settings.autoSave) return;
    const eligible = new Set(state.settings.autoSave
      ? state.tabs.filter((t) => t.filePath && !t.diskChange && t.content !== t.savedContent).map((t) => t.id)
      : []);
    for (const [id, timer] of timers) {
      if (!eligible.has(id)) {
        clearTimeout(timer);
        timers.delete(id);
      }
    }
    const unchanged = new Set(prev?.settings.autoSave ? prev.tabs : []);
    for (const tab of state.tabs) {
      if (!eligible.has(tab.id) || unchanged.has(tab)) continue;
      clearTimeout(timers.get(tab.id));
      timers.set(tab.id, setTimeout(() => {
        timers.delete(tab.id);
        void useEditorStore.getState().saveTabById(tab.id).catch((err) => onError(
          t($ => $.errors.autoSave, { title: tab.title, error: String(err) }),
        ));
      }, 1500));
    }
  };
  sync(useEditorStore.getState());
  const unsubscribe = useEditorStore.subscribe(sync);
  return () => {
    unsubscribe();
    timers.forEach(clearTimeout);
  };
}

// Reuse the same metadata while edits don't affect tab labels or dirty markers.
export type TabLabel = Pick<DocumentTab, 'id' | 'title' | 'filePath'> & {
  dirty: boolean;
  directory?: string;
};
let labels: TabLabel[] = [];
export function selectTabLabels({ tabs }: EditorStore) {
  if (labels.length !== tabs.length || tabs.some((tab, i) => {
    const old = labels[i];
    return old.id !== tab.id || old.title !== tab.title ||
      old.filePath !== tab.filePath || old.dirty !== needsSave(tab);
  })) {
    const names = new Map<string, number>();
    for (const tab of tabs) {
      const name = tab.title.toLowerCase();
      names.set(name, (names.get(name) ?? 0) + 1);
    }
    labels = tabs.map(tab => {
      const { id, title, filePath } = tab;
      return {
        id, title, filePath, dirty: needsSave(tab),
        directory: filePath && names.get(title.toLowerCase())! > 1
          ? filePath.slice(0, -title.length) : undefined,
      };
    });
  }
  return labels;
}

applyLanguage(useEditorStore.getState().settings.language);
useEditorStore.subscribe(({ settings }, previous) => {
  if (previous.settings.language !== settings.language) applyLanguage(settings.language);
});
if (typeof window !== 'undefined') {
  window.addEventListener?.('languagechange', () => applyLanguage(useEditorStore.getState().settings.language));
}
