import { t } from '../i18n/index.ts';
import { convertFileSrc, invoke as invokeNative, isTauri } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { attachmentUrl, rememberPathKey } from './workspaceFiles.ts';
import type { DocumentRead } from './lineEndings.ts';
import type { DirectoryListing, SearchHit, DiskFormat, DocumentTab } from '../types/editor';
import { resources } from '../i18n/resources.ts';

export function fileError(error: unknown) {
  if (!error || typeof error !== 'object' || !('code' in error)) return error;
  const { code, params, detail } = error as { code: string; params?: { name?: string; path?: string }; detail?: string };
  const messages = resources.en.translation.native;
  if (!Object.prototype.hasOwnProperty.call(messages, code)) return error;
  const message = t($ => $.native[code as keyof typeof messages], { name: params?.name, path: params?.path });
  return Object.assign(new Error(detail ? message + ' (' + detail + ')' : message), { code, detail });
}

function invoke<T>(command: string, args?: Record<string, unknown>) {
  return invokeNative<T>(command, args).catch(error => { throw fileError(error); });
}

export function isTauriRuntime(): boolean {
  try {
    return isTauri();
  } catch {
    return false;
  }
}

// Only an early intent hint. Paths still come from the native queue after
// update recovery, with the listener installed before the first drain.
export function isDocumentLaunch() {
  return isTauriRuntime() && '__MDKIT_OPEN_ON_START__' in window;
}

export async function setWallpaperBackdrop(dark: boolean): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>('set_wallpaper_backdrop', { dark }).catch(() => false);
}

export function subscribeOpenFiles(
  openFile: (path: string) => Promise<unknown>,
  onError: (error: unknown) => void,
  onStartup: (hasFiles: boolean) => void,
) {
  if (!isTauriRuntime()) return;
  let disposed = false;
  let firstDrain = true;
  let pending = Promise.resolve();
  const drain = () => {
    pending = pending.then(async () => {
      if (disposed) return;
      const paths = await invoke<string[]>('take_open_files');
      if (firstDrain && !disposed) {
        firstDrain = false;
        onStartup(paths.length > 0);
      }
      for (const path of paths) await openFile(path).catch(onError);
    }).catch(onError);
  };
  // Subscribe before draining the startup queue so no later request falls in the gap.
  const subscription = listen('open-files', drain);
  void subscription.then(drain, onError);
  return () => {
    disposed = true;
    void subscription.then((unlisten) => unlisten()).catch(onError);
  };
}

export async function openMarkdownFileDialog(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    multiple: false,
    filters: [
      {
        name: 'Markdown',
        extensions: ['md', 'markdown', 'mdx', 'mdown', 'mkd', 'txt'],
      },
    ],
  });
  return typeof selected === 'string' ? selected : null;
}

export async function openFolderDialog(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    directory: true,
    multiple: false,
  });
  return typeof selected === 'string' ? selected : null;
}

export async function saveMarkdownFileDialog(
  defaultName = 'Untitled.md',
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const target = await save({
    defaultPath: defaultName,
    filters: [
      {
        name: 'Markdown',
        extensions: ['md', 'markdown', 'txt'],
      },
    ],
  });
  return target ?? null;
}

export async function readDirTree(root: string, showOtherFiles: boolean): Promise<DirectoryListing> {
  if (!isTauriRuntime()) return { tree: [] };
  return invoke<DirectoryListing>('read_dir_tree', { root, showOtherFiles });
}

export async function openWorkspaceAttachment(root: string, path: string): Promise<void> {
  if (!isTauriRuntime()) throw new Error(t($ => $.errors.attachment));
  await invoke<void>('open_workspace_attachment', { root, path });
}

export function documentStamps(paths: string[]) {
  return invoke<string[]>('document_stamps', { paths });
}

export interface DocumentChange {
  path: string;
  renamedTo?: string | null;
}

export function listenDocumentChanges(receive: (changes: DocumentChange[]) => void) {
  return listen<DocumentChange[]>('documents-changed', event => receive(event.payload));
}

export function setDocumentWatches(paths: string[]) {
  return invoke<void>('set_document_watches', { paths });
}

export async function readTextFile(path: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error('Not running inside Tauri desktop runtime');
  }
  return invoke<string>('read_text_file', { path });
}

type Observation =
  | { kind: 'unchanged' | 'missing' | 'unreadable' }
  | { kind: 'formatOnly'; format: DiskFormat }
  | { kind: 'modified'; content: string; format: DiskFormat };

export function checkDocument(path: string, previous: DiskFormat) {
  return invoke<Observation>('check_document', { path, previous });
}

export function readDocument(path: string) {
  if (!isTauriRuntime()) throw new Error('Not running inside Tauri desktop runtime');
  return invoke<DocumentRead>('read_text_file', { path, snapshot: true }).then(result => {
    if (typeof result !== 'string') rememberPathKey(path, result.key);
    return result;
  });
}

export function writeDocument(path: string, content: string, tab: DocumentTab, sameFile: boolean, text: string) {
  if (!isTauriRuntime()) throw new Error(t($ => $.errors.write));
  const source = tab.nativeFormat ?? (tab.savedDisk === undefined ? { bom: false, eol: tab.eol } : undefined);
  const expected = sameFile ? tab.savedDisk ?? tab.savedContent : undefined;
  const encoded = !!tab.mixedEol && text !== tab.savedContent;
  const args = { path, content, expected };
  return invoke<{ format: DiskFormat; savedDisk?: string } | null>('write_text_file', source ? {
    ...args, encoding: {
      source, encoded, editorLength: encoded ? text.length : undefined,
      verbatim: text.includes('\r') || text.startsWith('\uFEFF'),
    },
  } : args);
}

export async function writeTextFile(path: string, content: string, expected?: string): Promise<void> {
  if (!isTauriRuntime()) throw new Error(t($ => $.errors.write));
  await invoke<void>('write_text_file', { path, content, expected });
}

export async function createMarkdownFile(
  parentDir: string,
  name: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error(t($ => $.errors.newFile));
  }
  return invoke<string>('create_markdown_file', { parentDir, name });
}

export async function createDirectory(
  parentDir: string,
  name: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error(t($ => $.errors.newDirectory));
  }
  return invoke<string>('create_directory', { parentDir, name });
}

export async function deleteEntry(path: string, isDir: boolean): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error(t($ => $.errors.delete));
  }
  await invoke<void>('delete_entry', { path, isDir });
}

export async function renameEntry(
  path: string,
  newName: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error(t($ => $.errors.rename));
  }
  return invoke<string>('rename_entry', { path, newName });
}

export async function duplicateEntry(path: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error(t($ => $.errors.copy));
  }
  return invoke<string>('duplicate_entry', { path });
}

export async function copyEntryTo(
  srcPath: string,
  destDir: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error(t($ => $.errors.copy));
  }
  return invoke<string>('copy_entry_to', { srcPath, destDir });
}

export async function moveEntryTo(
  srcPath: string,
  destDir: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error(t($ => $.errors.move));
  }
  return invoke<string>('move_entry_to', { srcPath, destDir });
}

export async function searchDocuments(roots: string[], query: string, tabs: DocumentTab[]) {
  const documents = tabs.map(({ id, filePath, title, content }) => ({ id, path: filePath, name: title, content }));
  const { hits, openCount, remainingDisk = [] } = await invoke<{
    hits: SearchHit[]; openCount: number; remainingDisk?: SearchHit[];
  }>(
    'search_documents', { roots, query, documents },
  );
  // Open-buffer excerpts have always been capped in UTF-16 units. Disk
  // excerpts use Unicode scalar values, as in the standalone CLI.
  for (let i = 0; i < openCount; i++) hits[i].snippet = hits[i].snippet.slice(0, 120);
  return { hits, openCount, remainingDisk };
}

export async function searchWorkspaceFiles(
  root: string,
  query: string,
  exclude: string[] = [],
): Promise<SearchHit[]> {
  if (!isTauriRuntime()) return [];
  return invoke<SearchHit[]>('search_workspace', { root, query, exclude });
}

export function documentAttachmentUrl(document: string, file: string) {
  return isTauriRuntime()
    ? invoke<string | null>('attachment_url', { document, file })
    : attachmentUrl(document, file);
}

export async function resolveImageUrl(
  docPath: string | null,
  src: string,
): Promise<string> {
  const trimmed = src.trim();
  if (!trimmed) return '';
  if (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('asset:') ||
    trimmed.startsWith('http://asset.localhost') ||
    trimmed.startsWith('https://asset.localhost')
  ) {
    return trimmed;
  }
  if (!isTauriRuntime()) {
    return trimmed;
  }
  try {
    const absPath = await invoke<string>('resolve_asset_path', {
      docPath,
      src: trimmed,
    });
    if (!absPath) return trimmed;
    return convertFileSrc(absPath);
  } catch {
    return trimmed;
  }
}

export async function saveUploadedImage(
  docPath: string | null,
  file: File,
  assetsDir: string,
): Promise<string> {
  if (!isTauriRuntime()) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  const buffer = await file.arrayBuffer();
  const bytes = Array.from(new Uint8Array(buffer));
  return invoke<string>('save_image_asset', {
    docPath,
    assetsDir,
    originalName: file.name,
    bytes,
  });
}

export async function openExternalLink(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await openUrl(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export async function windowMinimize(): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().minimize();
}

export async function windowIsMaximized(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return getCurrentWindow().isMaximized();
}

export async function windowToggleMaximize(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  const win = getCurrentWindow();
  await win.toggleMaximize();
  return win.isMaximized();
}

export function guardWindowClose(request: () => void) {
  if (!isTauriRuntime()) return;
  const subscription = getCurrentWindow().onCloseRequested((event) => {
    event.preventDefault();
    request();
  });
  return () => { void subscription.then((unlisten) => unlisten()); };
}

export async function destroyWindow() {
  if (isTauriRuntime()) await getCurrentWindow().destroy();
}

export async function windowClose(): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().close();
}

export async function windowStartDragging(): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().startDragging();
}

export function subscribeWindowMaximized(
  onChange: (maximized: boolean) => void,
): () => void {
  if (!isTauriRuntime()) return () => {};
  const win = getCurrentWindow();
  let disposed = false;
  let lastValue: boolean | null = null;
  let unlisten: (() => void) | null = null;

  const sync = async () => {
    try {
      const next = await win.isMaximized();
      if (!disposed && next !== lastValue) {
        lastValue = next;
        onChange(next);
      }
    } catch {
      // Ignore transient errors while window is closing
    }
  };

  void sync();

  void win
    .onResized(() => {
      void sync();
    })
    .then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    unlisten?.();
  };
}

export function subscribeWindowFocus(
  onChange: (focused: boolean) => void,
): () => void {
  if (!isTauriRuntime()) return () => {};
  const win = getCurrentWindow();
  let disposed = false;
  let unlisten: (() => void) | null = null;

  void win
    .onFocusChanged(({ payload }) => {
      if (!disposed) {
        onChange(payload);
      }
    })
    .then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    unlisten?.();
  };
}

export function getFileNameFromPath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}
