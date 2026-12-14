import type { FileNode } from '../types/editor.ts';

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
  while (i < parts.length && i < target.length - 1 && parts[i] === target[i]) i++;
  return [...parts.slice(i).map(() => '..'), ...target.slice(i)].join('/');
}

export function attachmentUrl(document: string, file: string) {
  const parent = document.slice(0, Math.max(document.lastIndexOf('/'), document.lastIndexOf('\\')) + 1);
  const path = relativeFilePath(parent, file);
  return path?.split('/').map((part) => encodeURIComponent(part)
    .replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/');
}
