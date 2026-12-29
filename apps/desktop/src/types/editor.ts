import type { ThemePreferences } from '../themes/preferences';
import type { Shortcuts } from '../lib/shortcuts';

export interface FileNode {
  path: string;
  name: string;
  kind: 'folder' | 'document' | 'image' | 'media' | 'office' | 'other';
  children?: DirectoryListing;
}

export interface DirectoryListing {
  truncated?: boolean;
  tree: FileNode[];
}

export interface WorkspaceFolder extends DirectoryListing {
  path: string;
  name: string;
  readError?: boolean;
}

export interface SearchHit {
  path: string;
  name: string;
  line: number;
  snippet: string;
}

export interface OutlineHeading {
  id: string;
  label: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  /** 1-based line number in raw markdown (used for source mode navigation) */
  line?: number;
}

export interface CursorInfo {
  line: number;
  column: number;
  selectedChars: number;
}

export interface DiskFormat {
  textHash: string;
  bom: boolean;
  eol: '\n' | '\r\n' | '\r';
  /** Packed separator sequence for mixed line endings only. */
  separators?: string;
}

export interface DocumentTab {
  id: string;
  title: string;
  filePath: string | null;
  /** Full raw markdown including YAML frontmatter */
  content: string;
  /** Last saved raw markdown for dirty checking */
  savedContent: string;
  /** Editors work in LF. Restore the original separator on disk. */
  eol: '\n' | '\r\n' | '\r';
  /** Rust restores the exact disk bytes from savedContent and this format. */
  nativeFormat?: DiskFormat;
  /** Original text for the browser adapter and non-normalized editor input. */
  savedDisk?: string;
  diskChange?: 'modified' | 'missing' | 'unreadable';
  mixedEol?: boolean;
  /** Monotonic content version, independent of the active view. */
  revision: number;
  updatedAt: number;
}

export interface RecentFile {
  path: string;
  name: string;
  openedAt: number;
}

export type EditorViewMode = 'wysiwyg' | 'split' | 'source';
export type ColorMode = 'system' | 'light' | 'dark';
export type ContentWidthPreset = 'compact' | 'standard' | 'wide' | 'full';
export type SettingsSection = 'appearance' | 'layout' | 'editor' | 'markdown' | 'workspace' | 'shortcuts' | 'ai' | 'updates';
export type RecentSortOrder = 'recent' | 'name-asc' | 'name-desc';
export type WorkspaceSortOrder = 'added' | 'name-asc' | 'name-desc';

export interface MarkdownExtensions {
  tables: boolean;
  taskLists: boolean;
  math: boolean;
  mermaid: boolean;
  codeHighlight: boolean;
  relativeImages: boolean;
  frontmatter: boolean;
}

export interface AppSettings extends ThemePreferences {
  language: import('../i18n/languages').Language;
  shortcuts: Shortcuts;
  markdown: MarkdownExtensions;
  colorMode: ColorMode;
  fontSize: number;
  lineHeight: number;
  contentWidth: ContentWidthPreset;
  integratedTitleBar: boolean;
  autoResizeSidebar: boolean;
  autoCollapseSidebar: boolean;
  showTreeGuides: boolean;
  showRecentFiles: boolean;
  showOtherFiles: boolean;
  showOutline: boolean;
  autoCollapseOutline: boolean;
  showEditorToolbar: boolean;
  nativePreview: boolean;
  showYamlInPreview: boolean;
  showSourceLineNumbers: boolean;
  splitScrollSync: boolean;
  showWelcomeOnStartup: boolean;
  autoSave: boolean;
  checkUpdatesOnStartup: boolean;
  autoDownloadUpdates: boolean;
  spellCheck: boolean;
  defaultAssetsDir: string;
}
