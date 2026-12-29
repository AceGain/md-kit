import type { DiskFormat, DocumentTab } from '../types/editor.ts';
import { invoke, isTauri } from '@tauri-apps/api/core';

type Eol = DocumentTab['eol'];
type DiskState = Pick<DocumentTab, 'nativeFormat' | 'savedDisk' | 'savedContent' | 'eol' | 'mixedEol'>;

type Snapshot = { content: string; format: DiskFormat };
export type DocumentRead = string | (Snapshot & { key: string });

export function nativeFormat(format: DiskFormat) {
  return { nativeFormat: format, eol: format.eol, mixedEol: !!format.separators, savedDisk: undefined };
}

export function diskSnapshot(raw: string | Snapshot) {
  if (typeof raw !== 'string') {
    return { content: raw.content, savedContent: raw.content, ...nativeFormat(raw.format) };
  }
  const content = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  return { content, savedContent: content, ...diskFormat(raw) };
}

export function diskFormat(savedDisk: string, fallback: Eol = '\n') {
  const eol = (savedDisk.match(/\r\n?|\n/)?.[0] as Eol | undefined) ?? fallback;
  const mixedEol = eol === '\n' ? savedDisk.includes('\r')
    : eol === '\r' ? savedDisk.includes('\n') : /\r(?!\n)|(?<!\r)\n/.test(savedDisk);
  return { savedDisk, eol, mixedEol, nativeFormat: undefined };
}

// Match unchanged lines across insertions and deletions. Within a replacement
// keep the old separators in order, and use the document default for new lines.
async function mixedText(tab: DiskState, text: string) {
  const endings = tab.savedDisk!.match(/\r\n?|\n/g)!;
  const lines = text.split('\n');
  // A line diff can match a repeated line to the wrong occurrence. When no
  // separators were added or removed, keep their exact sequence by position.
  if (endings.length === lines.length - 1) {
    return lines.map((line, i) => line + (endings[i] ?? '')).join('');
  }
  const { diffArrays } = await import('diff');
  const old = tab.savedContent.split('\n');
  const changes = diffArrays(old, lines, { maxEditLength: 2048 });
  const result: string[] = [];
  if (changes) {
    let source = 0;
    let removed = 0;
    for (const change of changes) {
      if (change.removed) {
        removed = change.count;
        source += removed;
        continue;
      }
      for (let i = 0; i < change.count; i++) {
        const pos = change.added ? (i < removed ? source - removed + i : -1) : source + i;
        result.push(endings[pos] ?? tab.eol);
      }
      if (!change.added) source += change.count;
      removed = 0;
    }
  } else {
    // Bound the diff cost for large rewrites. Keep both unchanged ends anchored.
    let end = lines.length;
    let previous = old.length;
    while (end && previous && lines[end - 1] === old[previous - 1]) {
      result[--end] = endings[--previous] ?? tab.eol;
    }
    for (let i = 0; i < end; i++) result[i] = i < previous ? endings[i] ?? tab.eol : tab.eol;
  }
  return lines.map((line, i) => i + 1 === lines.length ? line : line + result[i]).join('');
}

// Compare with the last completed write, including for a queued save. A clean
// file can go straight back to disk without rebuilding any line endings.
export function diskText(tab: DiskState, text: string): string | Promise<string> {
  if (tab.nativeFormat) {
    if (!tab.mixedEol || text === tab.savedContent) return text;
    return invoke<string>('encode_mixed_text', { original: tab.savedContent, source: tab.nativeFormat, text });
  }
  if (tab.savedDisk !== undefined && text === tab.savedContent) return tab.savedDisk;
  // The native adapters share mixed-EOL alignment. Keep the synchronous
  // uniform-EOL fast path and a local fallback for Web-only consumers.
  if (tab.mixedEol && typeof document !== 'undefined' && isTauri()) {
    return invoke<string>('encode_mixed_text', { original: tab.savedDisk, text });
  }
  const bom = tab.savedDisk?.startsWith('\uFEFF') ? '\uFEFF' : '';
  if (tab.mixedEol) return mixedText(tab, text).then(body => bom + body);
  return bom + (tab.eol === '\n' ? text : text.replace(/\n/g, tab.eol));
}
