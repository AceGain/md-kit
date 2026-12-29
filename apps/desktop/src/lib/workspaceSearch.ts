import type { DocumentTab, WorkspaceFolder, SearchHit } from '../types/editor.ts';
import { isTauriRuntime, searchDocuments, searchWorkspaceFiles } from './tauri.ts';
import { isSameOrInsidePath, normalizeFsPath } from './workspaceFiles.ts';

// Bound IPC serialization in the WebView. For large open buffers the disk
// scan still runs in Rust and only the in-memory overlay stays in the editor.
const MAX_SEARCH_UNITS = 128 * 1024;

export async function workspaceSearch(
  query: string, workspaces: WorkspaceFolder[], initial: DocumentTab[],
  latest: () => DocumentTab[] | undefined,
): Promise<SearchHit[] | undefined> {
  const inScope = ({ filePath }: DocumentTab) => !workspaces.length ||
    (filePath !== null && workspaces.some(ws => isSameOrInsidePath(filePath, ws.path)));
  if (typeof document !== 'undefined' && isTauriRuntime()) {
    const roots = workspaces.map(ws => ws.path);
    const open = initial.filter(inScope);
    if (open.reduce((size, doc) => size + doc.content.length, 0) <= MAX_SEARCH_UNITS) {
      const hits = await searchDocuments(roots, query, open);
      const current = latest();
      if (!current) return;
      if (current === initial) return hits;
      // Preserve the original disk exclusions if documents closed during the scan.
      // Reconcile against the latest edits once instead of repeatedly rescanning.
    }
  }

  const needle = query.trim().toLowerCase();
  const excluded = initial.filter(inScope).flatMap(tab => tab.filePath ? [tab.filePath] : []);
  // Exclude open documents before the backend applies its result limit.
  const results = await Promise.all(workspaces.map(ws =>
    searchWorkspaceFiles(ws.path, query, excluded).catch(() => [] as SearchHit[])));

  // The editor can change while the native directory scan is pending.
  const current = latest();
  if (!current) return;
  const open = current.filter(inScope);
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
  return hits;
}
