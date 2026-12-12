import { create } from 'zustand';
import { WELCOME_MARKDOWN } from '../lib/sampleDoc';
import {
  copyEntryTo,
  createDirectory,
  createMarkdownFile,
  deleteEntry,
  duplicateEntry,
  getFileNameFromPath,
  moveEntryTo,
  openFolderDialog,
  openMarkdownFileDialog,
  readDirTree,
  readTextFile,
  renameEntry,
  saveMarkdownFileDialog,
  searchWorkspaceFiles,
  writeTextFile,
} from '../lib/tauri';
import type {
  AppSettings,
  CursorInfo,
  DocumentTab,
  EditorViewMode,
  OutlineHeading,
  RecentFile,
  RecentSortOrder,
  SearchHit,
  SettingsSection,
  WorkspaceFolder,
  WorkspaceSortOrder,
} from '../types/editor';

const STORAGE_SETTINGS_KEY = 'mdkit.settings.v1';
const STORAGE_RECENT_KEY = 'mdkit.recent.v1';
const STORAGE_RECENT_SORT_KEY = 'mdkit.recentSort.v1';
const STORAGE_WORKSPACE_KEY = 'mdkit.workspace.v1';
const STORAGE_WORKSPACES_KEY = 'mdkit.workspaces.v1';
const STORAGE_WORKSPACE_SORT_KEY = 'mdkit.workspaceSort.v1';
const STORAGE_SIDEBAR_MANUAL_WIDTH_KEY = 'mdkit.sidebarManualWidth.v1';
const STORAGE_SPLIT_RATIO_KEY = 'mdkit.splitRatio.v1';

export const SIDEBAR_MIN_WIDTH = 180;
export const SIDEBAR_FIXED_DEFAULT_WIDTH = 260;
export const SIDEBAR_AUTO_MAX_WIDTH = 384;
export const SIDEBAR_MAX_WIDTH = 512;
export const SIDEBAR_AUTO_RATIO_PERCENT = 20;
export const SIDEBAR_NARROW_MAX_PERCENT = 32;
export const MAIN_PANEL_MIN_WIDTH = 520;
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
  colorMode: 'system',
  fontSize: 15,
  lineHeight: 1.75,
  contentWidth: 'standard',
  autoResizeSidebar: true,
  showTreeGuides: false,
  showFrontmatter: true,
  showOutline: true,
  showSourceLineNumbers: true,
  splitScrollSync: true,
  autoSave: false,
  spellCheck: false,
  defaultAssetsDir: './assets',
};

function loadStoredSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadStoredRecent(): RecentFile[] {
  try {
    const raw = localStorage.getItem(STORAGE_RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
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

function normalizeFsPath(p: string): string {
  return p.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
}

function isSameOrInsidePath(candidate: string, base: string): boolean {
  const normCand = normalizeFsPath(candidate);
  const normBase = normalizeFsPath(base);
  return normCand === normBase || normCand.startsWith(`${normBase}/`);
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
  return {
    id: 'tab-welcome',
    title: '欢迎使用.md',
    filePath: null,
    content: WELCOME_MARKDOWN,
    savedContent: WELCOME_MARKDOWN,
    revision: 0,
    updatedAt: Date.now(),
  };
}

let tabCounter = 1;

interface EditorStore {
  tabs: DocumentTab[];
  activeTabId: string | null;
  viewMode: EditorViewMode;
  activeView: 'editor' | 'settings';
  activeSettingsSection: SettingsSection;
  settingsSearchQuery: string;
  workspaces: WorkspaceFolder[];
  workspaceSortOrder: WorkspaceSortOrder;
  recentFiles: RecentFile[];
  recentSortOrder: RecentSortOrder;
  headings: OutlineHeading[];
  activeHeadingId: string;
  cursorInfo: CursorInfo;
  searchQuery: string;
  searchHits: SearchHit[];
  isSearching: boolean;
  isSearchOpen: boolean;
  isCommandPaletteOpen: boolean;
  isSidebarCollapsed: boolean;
  sidebarManualWidth: number | null;
  splitRatio: number;
  pendingCloseTabId: string | null;
  pendingRemoveWorkspacePath: string | null;
  pendingCreateEntry: {
    kind: 'file' | 'folder';
    parentDir: string;
    workspaceRoot: string;
    parentName: string;
  } | null;
  pendingRenameEntry: {
    path: string;
    name: string;
    isDir: boolean;
    workspaceRoot: string;
  } | null;
  pendingDeleteEntry: {
    path: string;
    name: string;
    isDir: boolean;
    workspaceRoot: string;
  } | null;
  settings: AppSettings;

  // Tab & document actions
  createNewTab: () => void;
  selectTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  requestCloseTab: (tabId: string) => void;
  cancelCloseTab: () => void;
  updateActiveContent: (content: string, bumpRevision?: boolean) => void;
  openFileByPath: (filePath: string) => Promise<void>;
  openFileViaDialog: () => Promise<string | null>;
  saveTabById: (tabId: string, forceSaveAs?: boolean) => Promise<string | null>;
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
  requestRenameEntry: (payload: {
    path: string;
    name: string;
    isDir: boolean;
    workspaceRoot: string;
  }) => void;
  cancelRenameEntry: () => void;
  renameEntryInWorkspace: (
    path: string,
    workspaceRoot: string,
    newName: string,
  ) => Promise<string>;
  requestDeleteEntry: (payload: {
    path: string;
    name: string;
    isDir: boolean;
    workspaceRoot: string;
  }) => void;
  cancelDeleteEntry: () => void;
  deleteEntryInWorkspace: (
    path: string,
    workspaceRoot: string,
  ) => Promise<void>;
  duplicateEntryInWorkspace: (
    path: string,
    workspaceRoot: string,
  ) => Promise<string>;
  copyEntryToFolder: (srcPath: string) => Promise<string | null>;
  moveEntryToFolder: (srcPath: string) => Promise<string | null>;
  loadAllWorkspaces: () => Promise<void>;
  refreshWorkspaceTree: (rootPath?: string) => Promise<void>;
  runWorkspaceSearch: (query: string) => Promise<void>;
  setSearchOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSidebarManualWidth: (width: number) => void;
  resetSidebarWidth: () => void;
  setSplitRatio: (ratio: number) => void;
  resetSplitRatio: () => void;
  clearRecentFiles: () => void;
  setRecentSortOrder: (order: RecentSortOrder) => void;
  setWorkspaceSortOrder: (order: WorkspaceSortOrder) => void;

  // View & outline
  setViewMode: (mode: EditorViewMode) => void;
  setActiveView: (view: 'editor' | 'settings') => void;
  setActiveSettingsSection: (section: SettingsSection) => void;
  setSettingsSearchQuery: (query: string) => void;
  setHeadings: (headings: OutlineHeading[]) => void;
  setActiveHeadingId: (id: string) => void;
  setCursorInfo: (info: CursorInfo) => void;

  // Settings
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetSettings: () => void;
}

const initialTab = createWelcomeTab();

export const useEditorStore = create<EditorStore>((set, get) => ({
  tabs: [initialTab],
  activeTabId: initialTab.id,
  viewMode: 'wysiwyg',
  activeView: 'editor',
  activeSettingsSection: 'appearance',
  settingsSearchQuery: '',
  workspaces: loadStoredWorkspaces(),
  workspaceSortOrder: loadStoredWorkspaceSort(),
  recentFiles: loadStoredRecent(),
  recentSortOrder: loadStoredRecentSort(),
  headings: [],
  activeHeadingId: '',
  cursorInfo: { line: 1, column: 1, selectedChars: 0 },
  searchQuery: '',
  searchHits: [],
  isSearching: false,
  isSearchOpen: false,
  isCommandPaletteOpen: false,
  isSidebarCollapsed: false,
  sidebarManualWidth: loadStoredSidebarManualWidth(),
  splitRatio: loadStoredSplitRatio(),
  pendingCloseTabId: null,
  pendingRemoveWorkspacePath: null,
  pendingCreateEntry: null,
  pendingRenameEntry: null,
  pendingDeleteEntry: null,
  settings: loadStoredSettings(),

  createNewTab: () => {
    const num = ++tabCounter;
    const content = `---\ntitle: 未命名文档 ${num}\ndate: ${new Date().toISOString().slice(0, 10)}\ntags:\n  - 笔记\n---\n\n# 未命名文档 ${num}\n\n`;
    const tab: DocumentTab = {
      id: `tab-${Date.now()}-${num}`,
      title: `未命名-${num}.md`,
      filePath: null,
      content,
      savedContent: '',
      revision: 0,
      updatedAt: Date.now(),
    };
    set((state) => ({
      tabs: [...state.tabs, tab],
      activeTabId: tab.id,
      activeView: 'editor',
      cursorInfo: { line: 1, column: 1, selectedChars: 0 },
    }));
  },

  selectTab: (tabId) => {
    set({
      activeTabId: tabId,
      activeView: 'editor',
      cursorInfo: { line: 1, column: 1, selectedChars: 0 },
    });
  },

  closeTab: (tabId) => {
    set((state) => {
      const idx = state.tabs.findIndex((t) => t.id === tabId);
      if (idx === -1) return state;
      const nextTabs = state.tabs.filter((t) => t.id !== tabId);
      let nextActiveId = state.activeTabId;
      if (state.activeTabId === tabId) {
        if (nextTabs.length === 0) {
          nextActiveId = null;
        } else {
          const fallbackIdx = Math.min(idx, nextTabs.length - 1);
          nextActiveId = nextTabs[fallbackIdx].id;
        }
      }
      return {
        tabs: nextTabs,
        activeTabId: nextActiveId,
        headings: nextActiveId ? state.headings : [],
        pendingCloseTabId:
          state.pendingCloseTabId === tabId ? null : state.pendingCloseTabId,
      };
    });
  },

  requestCloseTab: (tabId) => {
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!tab) return;
    if (tab.content !== tab.savedContent) {
      set({ pendingCloseTabId: tabId });
      return;
    }
    get().closeTab(tabId);
  },

  cancelCloseTab: () => {
    set({ pendingCloseTabId: null });
  },

  updateActiveContent: (content, bumpRevision = false) => {
    const { activeTabId } = get();
    if (!activeTabId) return;
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === activeTabId
          ? {
              ...tab,
              content,
              revision: bumpRevision ? tab.revision + 1 : tab.revision,
              updatedAt: Date.now(),
            }
          : tab,
      ),
    }));
  },

  openFileByPath: async (filePath) => {
    const existing = get().tabs.find((t) => t.filePath === filePath);
    if (existing) {
      set({ activeTabId: existing.id, activeView: 'editor' });
      return;
    }

    const content = await readTextFile(filePath);
    const name = getFileNameFromPath(filePath);
    const tab: DocumentTab = {
      id: `tab-${Date.now()}-${++tabCounter}`,
      title: name,
      filePath,
      content,
      savedContent: content,
      revision: 1,
      updatedAt: Date.now(),
    };

    set((state) => {
      const nextRecent: RecentFile[] = [
        { path: filePath, name, openedAt: Date.now() },
        ...state.recentFiles.filter((r) => r.path !== filePath),
      ].slice(0, 15);
      try {
        localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(nextRecent));
      } catch {
        // ignore storage quota errors
      }
      return {
        tabs: [...state.tabs, tab],
        activeTabId: tab.id,
        activeView: 'editor',
        recentFiles: nextRecent,
      };
    });
  },

  openFileViaDialog: async () => {
    const selected = await openMarkdownFileDialog();
    if (!selected) return null;
    await get().openFileByPath(selected);
    return selected;
  },

  saveTabById: async (tabId, forceSaveAs = false) => {
    const { tabs } = get();
    const targetTab = tabs.find((t) => t.id === tabId);
    if (!targetTab) return null;

    let targetPath = forceSaveAs ? null : targetTab.filePath;
    if (!targetPath) {
      targetPath = await saveMarkdownFileDialog(targetTab.title || 'Untitled.md');
      if (!targetPath) return null;
    }

    await writeTextFile(targetPath, targetTab.content);
    const nextTitle = getFileNameFromPath(targetPath);

    set((state) => {
      const nextRecent: RecentFile[] = [
        { path: targetPath!, name: nextTitle, openedAt: Date.now() },
        ...state.recentFiles.filter((r) => r.path !== targetPath),
      ].slice(0, 15);
      try {
        localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(nextRecent));
      } catch {
        // ignore
      }
      return {
        tabs: state.tabs.map((tab) =>
          tab.id === targetTab.id
            ? {
                ...tab,
                title: nextTitle,
                filePath: targetPath,
                savedContent: tab.content,
              }
            : tab,
        ),
        recentFiles: nextRecent,
      };
    });

    const normalizedTarget = normalizeFsPath(targetPath);
    const matchingWorkspace = get().workspaces.find((ws) =>
      normalizedTarget.startsWith(normalizeFsPath(ws.path)),
    );
    if (matchingWorkspace) {
      await get().refreshWorkspaceTree(matchingWorkspace.path);
    }

    return targetPath;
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
    if (normalizeFsPath(nextPath) !== normalizeFsPath(path) || nextPath !== path) {
      set((state) => {
        const nextTabs = state.tabs.map((tab) => {
          if (!tab.filePath) return tab;
          const remapped = remapMovedPath(tab.filePath, path, nextPath);
          if (!remapped) return tab;
          return {
            ...tab,
            filePath: remapped,
            title: getFileNameFromPath(remapped),
          };
        });
        const nextRecent = state.recentFiles.map((item) => {
          const remapped = remapMovedPath(item.path, path, nextPath);
          if (!remapped) return item;
          return {
            ...item,
            path: remapped,
            name: getFileNameFromPath(remapped),
          };
        });
        try {
          localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(nextRecent));
        } catch {
          // ignore
        }
        return {
          tabs: nextTabs,
          recentFiles: nextRecent,
          pendingRenameEntry: null,
        };
      });
    } else {
      set({ pendingRenameEntry: null });
    }
    await get().refreshWorkspaceTree(workspaceRoot);
    return nextPath;
  },

  requestDeleteEntry: (payload) => {
    set({ pendingDeleteEntry: payload });
  },

  cancelDeleteEntry: () => {
    set({ pendingDeleteEntry: null });
  },

  deleteEntryInWorkspace: async (path, workspaceRoot) => {
    await deleteEntry(path);
    set((state) => {
      const nextTabs = state.tabs.filter(
        (tab) => !tab.filePath || !isSameOrInsidePath(tab.filePath, path),
      );
      let nextActiveId = state.activeTabId;
      if (nextActiveId && !nextTabs.some((t) => t.id === nextActiveId)) {
        nextActiveId = nextTabs[0]?.id ?? null;
      }
      const nextRecent = state.recentFiles.filter(
        (item) => !isSameOrInsidePath(item.path, path),
      );
      try {
        localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(nextRecent));
      } catch {
        // ignore
      }
      return {
        tabs: nextTabs,
        activeTabId: nextActiveId,
        headings: nextActiveId ? state.headings : [],
        recentFiles: nextRecent,
        pendingDeleteEntry: null,
      };
    });
    await get().refreshWorkspaceTree(workspaceRoot);
  },

  duplicateEntryInWorkspace: async (path, workspaceRoot) => {
    const copiedPath = await duplicateEntry(path);
    await get().refreshWorkspaceTree(workspaceRoot);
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
    set((state) => {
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
      try {
        localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(nextRecent));
      } catch {
        // ignore
      }
      return { tabs: nextTabs, recentFiles: nextRecent };
    });
    await get().refreshWorkspaceTree();
    return movedPath;
  },

  loadAllWorkspaces: async () => {
    const current = get().workspaces;
    if (current.length === 0) return;
    const loaded = await Promise.all(
      current.map(async (ws) => {
        try {
          const tree = await readDirTree(ws.path);
          return { ...ws, tree };
        } catch {
          return { ...ws, tree: [] };
        }
      }),
    );
    set({ workspaces: loaded });
  },

  refreshWorkspaceTree: async (rootPath) => {
    if (!rootPath) {
      await get().loadAllWorkspaces();
      return;
    }
    const normTarget = normalizeFsPath(rootPath);
    try {
      const tree = await readDirTree(rootPath);
      set((state) => ({
        workspaces: state.workspaces.map((ws) =>
          normalizeFsPath(ws.path) === normTarget ? { ...ws, tree } : ws,
        ),
      }));
    } catch {
      set((state) => ({
        workspaces: state.workspaces.map((ws) =>
          normalizeFsPath(ws.path) === normTarget ? { ...ws, tree: [] } : ws,
        ),
      }));
    }
  },

  runWorkspaceSearch: async (query) => {
    const workspaces = get().workspaces;
    set({ searchQuery: query });
    if (!query.trim()) {
      set({ searchHits: [], isSearching: false });
      return;
    }
    set({ isSearching: true });
    try {
      const hits: SearchHit[] = [];
      if (workspaces.length > 0) {
        const results = await Promise.all(
          workspaces.map((ws) =>
            searchWorkspaceFiles(ws.path, query).catch(() => [] as SearchHit[]),
          ),
        );
        const seen = new Set<string>();
        for (const group of results) {
          for (const hit of group) {
            const key = `${hit.path}:${hit.line}`;
            if (!seen.has(key)) {
              seen.add(key);
              hits.push(hit);
            }
          }
        }
      } else {
        const qLower = query.toLowerCase();
        for (const tab of get().tabs) {
          tab.content.split(/\r?\n/).forEach((line, idx) => {
            if (line.toLowerCase().includes(qLower)) {
              hits.push({
                path: tab.filePath ?? tab.id,
                name: tab.title,
                line: idx + 1,
                snippet: line.trim().slice(0, 120),
              });
            }
          });
        }
      }
      set({ searchHits: hits.slice(0, 100), isSearching: false });
    } catch {
      set({ searchHits: [], isSearching: false });
    }
  },

  setSearchOpen: (open) => set({ isSearchOpen: open }),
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

  setViewMode: (mode) => {
    set((state) => ({
      viewMode: mode,
      tabs: state.tabs.map((tab) =>
        tab.id === state.activeTabId
          ? { ...tab, revision: tab.revision + 1 }
          : tab,
      ),
    }));
  },

  setActiveView: (view) =>
    set((state) => ({
      activeView: view,
      settingsSearchQuery: view === 'editor' ? '' : state.settingsSearchQuery,
    })),

  setActiveSettingsSection: (section) =>
    set({ activeSettingsSection: section, activeView: 'settings' }),

  setSettingsSearchQuery: (query) => set({ settingsSearchQuery: query }),

  setHeadings: (headings) => set({ headings }),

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
      settings: DEFAULT_SETTINGS,
      sidebarManualWidth: null,
      splitRatio: SPLIT_RATIO_DEFAULT,
    });
  },
}));
