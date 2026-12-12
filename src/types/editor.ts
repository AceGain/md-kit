export interface FileNode {
  path: string;
  name: string;
  isDir: boolean;
  children?: FileNode[];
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

export interface DocumentTab {
  id: string;
  title: string;
  filePath: string | null;
  /** Full raw markdown including YAML frontmatter */
  content: string;
  /** Last saved raw markdown for dirty checking */
  savedContent: string;
  /** Incremented whenever external content load / mode switch requires editor re-sync */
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
export type SettingsSection = 'appearance' | 'editor' | 'workspace' | 'shortcuts';

export interface AppSettings {
  colorMode: ColorMode;
  fontSize: number;
  lineHeight: number;
  contentWidth: ContentWidthPreset;
  autoResizeSidebar: boolean;
  showFrontmatter: boolean;
  showOutline: boolean;
  autoSave: boolean;
  spellCheck: boolean;
  defaultAssetsDir: string;
}
