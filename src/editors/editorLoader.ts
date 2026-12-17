import { lazy, type ComponentType } from 'react';
import type { EditorViewMode } from '../types/editor.ts';

// File reads and renders share one import. React.lazy also caches a rejection,
// so retry must replace both the promise and the lazy component.
function editorModule<P extends object>(load: () => Promise<ComponentType<P>>) {
  let pending: Promise<{ default: ComponentType<P> }> | undefined;
  const read = () => pending ??= load().then(component => ({ default: component }));
  let Editor = lazy(read);
  return {
    get Editor() { return Editor; },
    preload() {
      // The pane reports any failure once its document is visible.
      void read().catch(() => {});
    },
    retry() {
      pending = undefined;
      Editor = lazy(read);
    },
  };
}

export const source = editorModule(async () => (await import('../components/SourceEditor')).SourceEditor);
export const preview = editorModule(async () => (await import('../components/MilkdownEditor')).MilkdownEditor);

export function preloadEditors(mode: EditorViewMode) {
  if (typeof document === 'undefined') return;
  if (mode !== 'wysiwyg') source.preload();
  if (mode !== 'source') preview.preload();
}
