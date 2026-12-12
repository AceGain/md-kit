import { create } from 'zustand';
import { WELCOME_MARKDOWN } from '../lib/sampleDoc';
import {
  getFileNameFromPath,
  openFolderDialog,
  openMarkdownFileDialog,
  readDirTree,
  readTextFile,
  saveMarkdownFileDialog,
  searchWorkspaceFiles,
  writeTextFile,
} from '../lib/tauri';
import type {
  AppSettings,
  DocumentTab,
  EditorViewMode,
  FileNode,
  OutlineHeading,
  RecentFile,
  SearchHit,
  SettingsSection,
} from '../types/editor';

const STORAGE_SETTINGS_KEY = 'mdkit.settings.v1';
const STORAGE_RECENT_KEY = 'mdkit.recent.v1';
const STORAGE_WORKSPACE_KEY = 'mdkit.workspace.v1';
const STORAGE_SIDEBAR_MANUAL_WIDTH_KEY = 'mdkit.sidebarManualWidth.v1';

export const SIDEBAR_MIN_WIDTH = 180;
export const SIDEBAR_FIXED_DEFAULT_WIDTH = 260;
export const SIDEBAR_AUTO_MAX_WIDTH = 384;
export const SIDEBAR_MAX_WIDTH = 512;
export const SIDEBAR_AUTO_RATIO_PERCENT = 20;
export const SIDEBAR_NARROW_MAX_PERCENT = 32;
export const MAIN_PANEL_MIN_WIDTH = 520;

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
  showFrontmatter: true,
  showOutline: true,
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

function loadStoredWorkspace(): string | null {
  try {
    return localStorage.getItem(STORAGE_WORKSPACE_KEY) || null;
  } catch {
    return null;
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
  workspaceRoot: string | null;
  fileTree: FileNode[];
  recentFiles: RecentFile[];
  headings: OutlineHeading[];
  activeHeadingId: string;
  searchQuery: string;
  searchHits: SearchHit[];
  isSearching: boolean;
  isSearchOpen: boolean;
  isCommandPaletteOpen: boolean;
  isSidebarCollapsed: boolean;
  sidebarManualWidth: number | null;
  settings: AppSettings;

  // Tab & document actions
  createNewTab: () => void;
  selectTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  updateActiveContent: (content: string, bumpRevision?: boolean) => void;
  openFileByPath: (filePath: string) => Promise<void>;
  openFileViaDialog: () => Promise<string | null>;
  saveActiveFile: (forceSaveAs?: boolean) => Promise<string | null>;

  // Workspace & search
  openWorkspaceFolder: () => Promise<string | null>;
  loadWorkspaceTree: (root: string) => Promise<void>;
  refreshWorkspaceTree: () => Promise<void>;
  runWorkspaceSearch: (query: string) => Promise<void>;
  setSearchOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSidebarManualWidth: (width: number) => void;
  resetSidebarWidth: () => void;
  clearRecentFiles: () => void;

  // View & outline
  setViewMode: (mode: EditorViewMode) => void;
  setActiveView: (view: 'editor' | 'settings') => void;
  setActiveSettingsSection: (section: SettingsSection) => void;
  setSettingsSearchQuery: (query: string) => void;
  setHeadings: (headings: OutlineHeading[]) => void;
  setActiveHeadingId: (id: string) => void;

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
  workspaceRoot: loadStoredWorkspace(),
  fileTree: [],
  recentFiles: loadStoredRecent(),
  headings: [],
  activeHeadingId: '',
  searchQuery: '',
  searchHits: [],
  isSearching: false,
  isSearchOpen: false,
  isCommandPaletteOpen: false,
  isSidebarCollapsed: false,
  sidebarManualWidth: loadStoredSidebarManualWidth(),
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
    }));
  },

  selectTab: (tabId) => {
    set({
      activeTabId: tabId,
      activeView: 'editor',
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
      };
    });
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

  saveActiveFile: async (forceSaveAs = false) => {
    const { tabs, activeTabId } = get();
    const activeTab = tabs.find((t) => t.id === activeTabId);
    if (!activeTab) return null;

    let targetPath = forceSaveAs ? null : activeTab.filePath;
    if (!targetPath) {
      targetPath = await saveMarkdownFileDialog(activeTab.title || 'Untitled.md');
      if (!targetPath) return null;
    }

    await writeTextFile(targetPath, activeTab.content);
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
          tab.id === activeTab.id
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

    const root = get().workspaceRoot;
    if (root && targetPath.startsWith(root)) {
      await get().refreshWorkspaceTree();
    }

    return targetPath;
  },

  openWorkspaceFolder: async () => {
    const folder = await openFolderDialog();
    if (!folder) return null;
    try {
      localStorage.setItem(STORAGE_WORKSPACE_KEY, folder);
    } catch {
      // ignore
    }
    await get().loadWorkspaceTree(folder);
    return folder;
  },

  loadWorkspaceTree: async (root) => {
    try {
      const tree = await readDirTree(root);
      set({ workspaceRoot: root, fileTree: tree });
    } catch {
      set({ workspaceRoot: root, fileTree: [] });
    }
  },

  refreshWorkspaceTree: async () => {
    const root = get().workspaceRoot;
    if (!root) return;
    await get().loadWorkspaceTree(root);
  },

  runWorkspaceSearch: async (query) => {
    const root = get().workspaceRoot;
    set({ searchQuery: query });
    if (!query.trim()) {
      set({ searchHits: [], isSearching: false });
      return;
    }
    set({ isSearching: true });
    try {
      const hits: SearchHit[] = [];
      if (root) {
        const fsHits = await searchWorkspaceFiles(root, query);
        hits.push(...fsHits);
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

  clearRecentFiles: () => {
    try {
      localStorage.removeItem(STORAGE_RECENT_KEY);
    } catch {
      // ignore
    }
    set({ recentFiles: [] });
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

  setActiveHeadingId: (id) => set({ activeHeadingId: id }),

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
    } catch {
      // ignore
    }
    set({ settings: DEFAULT_SETTINGS, sidebarManualWidth: null });
  },
}));
