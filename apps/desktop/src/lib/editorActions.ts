export type EditorAction =
  | 'undo' | 'redo' | 'bold' | 'italic' | 'strikethrough' | 'bulletList' | 'orderedList'
  | 'paragraph' | 'heading1' | 'heading2' | 'heading3' | 'heading4' | 'heading5' | 'heading6'
  | 'taskList' | 'link' | 'image' | 'table' | 'blockquote' | 'codeBlock' | 'inlineCode'
  | 'math' | 'mermaid' | 'hr';

export interface ActionPayload { url: string; text: string }
type EditorKind = 'source' | 'preview';
export interface EditorSelection {
  editor: EditorKind;
  range: { from: number; to: number };
  replace?: (text: string) => void;
}

export interface EditorActionTarget {
  run: (action: EditorAction, payload?: ActionPayload) => boolean;
  selectedText: () => string;
  selection: (content: string) => EditorSelection | null;
  editHeader: (before: string, after: string) => boolean;
  status: () => { canUndo: boolean; canRedo: boolean; heading?: number } & Partial<Record<EditorAction, boolean>>;
}

const targets = new Map<string, Map<EditorKind, EditorActionTarget>>();
const focused = new Map<string, EditorKind>();
const listeners = new Set<() => void>();
let version = 0;

export function publishEditorActions() {
  version++;
  listeners.forEach((listener) => listener());
}
export const subscribeEditorActions = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const editorActionsVersion = () => version;

export function focusEditorActions(tabId: string, kind: EditorKind) {
  if (focused.get(tabId) === kind) return;
  focused.set(tabId, kind);
  publishEditorActions();
}

export function registerEditorActions(tabId: string, kind: EditorKind, target: EditorActionTarget) {
  const editors = targets.get(tabId) ?? new Map();
  editors.set(kind, target);
  targets.set(tabId, editors);
  publishEditorActions();
  return () => {
    if (editors.get(kind) === target) editors.delete(kind);
    if (!editors.size) {
      targets.delete(tabId);
      focused.delete(tabId);
    }
    publishEditorActions();
  };
}

export function getEditorActionTarget(tabId: string | null, mode: 'source' | 'split' | 'wysiwyg') {
  if (!tabId) return;
  const kind = mode === 'split' ? (focused.get(tabId) ?? 'preview')
    : mode === 'source' ? 'source' : 'preview';
  return targets.get(tabId)?.get(kind);
}
