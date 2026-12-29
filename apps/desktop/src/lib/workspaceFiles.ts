import type { FileNode, WorkspaceFolder } from '../types/editor.ts';

// Use the key returned with the file read for the tab, recent list and watcher.
// Old sessions and browser-only views also need synchronous path comparisons.
const diskKeys = new Map<string, string>();
export function rememberPathKey(path: string, key: string) {
  if (diskKeys.size >= 256) diskKeys.delete(diskKeys.keys().next().value!);
  diskKeys.set(path, key);
}

export function normalizeFsPath(p: string): string {
  const key = diskKeys.get(p);
  if (key !== undefined) return key;
  const windows = /^(?:[a-z]:|\\\\|\/\/)/i.test(p);
  const normalized = p.replace(/[\\/]+$/, '').replace(/\\/g, '/');
  return windows ? normalized.toLowerCase() : normalized;
}

export function isSameOrInsidePath(candidate: string, base: string): boolean {
  const normCand = normalizeFsPath(candidate);
  const normBase = normalizeFsPath(base);
  return normCand === normBase || normCand.startsWith(`${normBase}/`);
}

export function workspaceForFile(workspaces: WorkspaceFolder[], path: string) {
  let best: WorkspaceFolder | undefined;
  for (const ws of workspaces) {
    if (isSameOrInsidePath(path, ws.path) &&
        (!best || normalizeFsPath(ws.path).length > normalizeFsPath(best.path).length)) best = ws;
  }
  return best;
}

export function isAttachment(kind: FileNode['kind']) {
  return kind === 'image' || kind === 'media' || kind === 'office';
}

// Workspace paths come from the directory scan. Markdown links instead start at the
// saved document's parent and can cross workspace roots on the same volume.
export function relativeFilePath(directory: string, file: string): string | null {
  const from = directory.replace(/\\/g, '/');
  const to = file.replace(/\\/g, '/');
  const volume = /^(?:[a-z]:|\/\/[^/]+\/[^/]+|\/)/i;
  const root = from.match(volume)?.[0];
  const destination = to.match(volume)?.[0];
  if (!root || root.toLowerCase() !== destination?.toLowerCase()) return null;
  const parts = from.slice(root.length).split('/').filter(Boolean);
  const target = to.slice(destination.length).split('/').filter(Boolean);
  let i = 0;
  const matches = (a: string, b: string) => root === '/' ? a === b : a.toLowerCase() === b.toLowerCase();
  while (i < parts.length && i < target.length - 1 && matches(parts[i], target[i])) i++;
  return [...parts.slice(i).map(() => '..'), ...target.slice(i)].join('/');
}

export function attachmentUrl(document: string, file: string) {
  const parent = document.slice(0, Math.max(document.lastIndexOf('/'), document.lastIndexOf('\\')) + 1);
  const path = relativeFilePath(parent, file);
  return path?.split('/').map((part) => encodeURIComponent(part)
    .replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/');
}
