import { useSyncExternalStore, type ComponentType } from 'react';
import type { EditorViewMode } from '../types/editor.ts';

// File reads and mounts share a single import. Publish the loaded component
// immediately so the first keystroke needn't wait for a Suspense reveal.
function editorModule<P extends object>(load: () => Promise<ComponentType<P>>) {
  const listeners = new Set<() => void>();
  let state: ComponentType<P> | 'failed' | undefined;
  let loading = false;
  const snapshot = () => state;
  function publish(next: typeof state) {
    state = next;
    loading = false;
    listeners.forEach(listener => listener());
  }
  function preload() {
    if (loading || state) return;
    loading = true;
    void load().then(publish, () => publish('failed'));
  }
  function subscribe(listener: () => void) {
    listeners.add(listener);
    preload();
    return () => { listeners.delete(listener); };
  }
  return {
    preload,
    useEditor: () => useSyncExternalStore(subscribe, snapshot),
    retry() {
      if (state === 'failed') {
        publish(undefined);
        preload();
      }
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
