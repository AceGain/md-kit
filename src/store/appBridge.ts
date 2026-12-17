import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getEditorActionTarget } from '../lib/editorActions.ts';
import { isTauriRuntime } from '../lib/tauri.ts';
import { normalizeFsPath } from '../lib/workspaceFiles.ts';
import type { DocumentTab, EditorViewMode } from '../types/editor.ts';
import { flushEditors, needsSave, useEditorStore } from './useEditorStore.ts';

interface Request {
  id: string;
  method: string;
  params: Record<string, unknown>;
  expiresAt: number;
}

const state = useEditorStore.getState;
const modeName = (mode: EditorViewMode) => mode === 'wysiwyg' ? 'preview' : mode;
const metadata = (tab: DocumentTab) => ({
  tabId: tab.id, title: tab.title, path: tab.filePath, revision: tab.revision,
  dirty: needsSave(tab), diskChange: tab.diskChange ?? null,
});
const failure = (code: string, message: string) => ({ ok: false, error: { code, message } });
const conflict = () => failure('DOCUMENT_CONFLICT', '文档已变化，请重新读取当前文档');
const expired = () => failure('APP_TIMEOUT', '请求已超时');

// Both editors expose immutable selection objects. Moving the selection can
// invalidate a request even when the document revision hasn't changed.
const selectionIds = new WeakMap<object, string>();

async function dispatch({ method, params, expiresAt }: Request) {
  if (!Number.isFinite(expiresAt) || Date.now() >= expiresAt) return expired();
  if (params.dryRun !== undefined && (method !== 'replace-selection' || typeof params.dryRun !== 'boolean')) {
    return failure('INVALID_ARGUMENT', '仅替换选区时支持 dryRun');
  }
  if (method === 'view') {
    const { mode } = params;
    if (mode !== 'preview' && mode !== 'source' && mode !== 'split') {
      return failure('INVALID_ARGUMENT', '视图应为 preview、source 或 split');
    }
    state().setViewMode(mode === 'preview' ? 'wysiwyg' : mode);
    state().setActiveView('editor');
    return { ok: true, mode };
  }
  if (method === 'open') {
    const { path, line } = params;
    if (typeof path !== 'string' || !path ||
        (line !== undefined && (typeof line !== 'number' || !Number.isSafeInteger(line) || line < 1))) {
      return failure('INVALID_ARGUMENT', '请指定文档路径和有效的行号');
    }
    await state().openFileByPath(path, expiresAt);
    if (Date.now() >= expiresAt) return expired();
  }

  flushEditors(state().activeTabId);
  const { activeTabId, tabs, viewMode } = state();
  if (method === 'tabs') return { ok: true, tabs: tabs.map(metadata), activeTabId, mode: modeName(viewMode) };
  const tab = tabs.find(t => t.id === activeTabId);
  if (!tab) return failure('NO_ACTIVE_DOCUMENT', '没有活动文档');
  if (method === 'open') {
    if (!tab.filePath || normalizeFsPath(tab.filePath) !== normalizeFsPath(String(params.path))) return conflict();
    if (typeof params.line === 'number') {
      if (params.line > tab.content.split('\n').length) return failure('INVALID_ARGUMENT', '行号超出文档范围');
      if (viewMode === 'wysiwyg') state().setViewMode('source');
      useEditorStore.setState({ searchTarget: { tabId: tab.id, line: params.line } });
    }
    return { ok: true, ...metadata(tab), mode: modeName(state().viewMode) };
  }
  if (method === 'active') return { ok: true, ...metadata(tab), content: tab.content, mode: modeName(viewMode) };

  if (method === 'save' || method === 'replace-selection') {
    if (typeof params.tabId !== 'string' || !Number.isSafeInteger(params.revision)) {
      return failure('INVALID_ARGUMENT', '需要指定 tabId 和 revision');
    }
    if (params.tabId !== tab.id || params.revision !== tab.revision || tab.diskChange) return conflict();
  }
  if (method === 'save') {
    if (!tab.filePath) return failure('SAVE_AS_REQUIRED', '请在桌面端先将文档另存为文件');
    const path = await state().saveTabById(tab.id, false, current =>
      Date.now() < expiresAt && state().activeTabId === tab.id && current.revision === tab.revision &&
      current.filePath === tab.filePath && !current.diskChange);
    if (!path) return Date.now() >= expiresAt ? expired() : conflict();
    return { ok: true, path, tabId: tab.id, revision: tab.revision };
  }
  if (method !== 'selection' && method !== 'replace-selection') {
    return failure('UNKNOWN_METHOD', '不支持的命令');
  }
  const target = getEditorActionTarget(tab.id, viewMode);
  const selection = target?.selection(tab.content);
  if (!target || !selection) return failure('EDITOR_BUSY', '编辑器尚未就绪，请重新读取选区');
  const { editor, range, replace } = selection;
  const selectionId = selectionIds.get(range) ?? crypto.randomUUID();
  selectionIds.set(range, selectionId);
  const text = target.selectedText();
  const version = { tabId: tab.id, revision: tab.revision };
  if (method === 'selection') {
    return { ok: true, ...version, editor, selectionId, text, replaceable: !!replace };
  }
  if (typeof params.text !== 'string' || typeof params.selectionId !== 'string') {
    return failure('INVALID_ARGUMENT', '需要指定 selectionId 和替换文本');
  }
  if (selectionId !== params.selectionId) return failure('SELECTION_CHANGED', '选区已变化，请重新读取');
  const next = params.text.replace(/\r\n?/g, '\n');
  if (!replace || (editor === 'preview' && next.includes('\n'))) {
    return failure('UNSUPPORTED_SELECTION', '请选择单段文本，多行或复杂内容请在源码中替换');
  }
  if (params.dryRun || text === next) {
    return { ok: true, ...version, dryRun: !!params.dryRun, changed: false, wouldChange: text !== next };
  }
  if (Date.now() >= expiresAt) return expired();
  replace(next);
  const updated = state().tabs.find(t => t.id === tab.id);
  if (!updated || updated.revision === tab.revision) return conflict();
  return { ok: true, ...metadata(updated), dryRun: false, changed: true };
}

export function subscribeAppBridge() {
  if (!isTauriRuntime()) return;
  let disposed = false;
  // Client connections can be concurrent. Don't let a read run ahead of an
  // in-flight open, or let a queued edit run after its deadline.
  let pending = Promise.resolve();
  const subscription = listen<Request>('mdkit-request', ({ payload }) => {
    pending = pending.then(async () => {
      if (disposed) return;
      const response = await dispatch(payload)
        .catch(error => failure('APP_ERROR', error instanceof Error ? error.message : String(error)));
      await invoke('mdkit_reply', { id: payload.id, response });
    }).catch(console.error);
  });
  void subscription.then(() => {
    if (!disposed) return invoke('mdkit_ready');
  }).catch(console.error);
  return () => {
    disposed = true;
    void subscription.then(unlisten => unlisten()).catch(console.error);
  };
}
