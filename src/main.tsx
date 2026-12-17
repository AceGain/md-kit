import { t } from './i18n/index.ts';
import React from 'react';
import ReactDOM from 'react-dom/client';

// Astryx base reset, component styles, neutral theme and application shell.
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import './themes/neutral/neutral.css';
import './index.css';

import App from './App';
import { confirm } from '@tauri-apps/plugin-dialog';
import { destroyWindow, guardWindowClose } from './lib/tauri';
import { dirtyTabs, finishWrites, preloadStartupEditor } from './store/useEditorStore';

// Remount just the React tree. Reloading the webview would discard the
// Zustand store, including all edits that haven't reached disk.
class EditorBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false };
  private unguard?: () => void;
  private closing = false;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    // ConfirmDialogs was unmounted with the editor.
    this.unguard = guardWindowClose(async () => {
      if (this.closing) return;
      this.closing = true;
      try {
        await finishWrites();
        if (dirtyTabs().length && !await confirm(t($ => $.dialogs.closeWarning), {
          title: 'MD Kit', kind: 'warning', okLabel: t($ => $.dialogs.discardAndClose), cancelLabel: t($ => $.dialogs.cancel),
        })) return;
        if (this.state.failed) await destroyWindow();
      } finally {
        this.closing = false;
      }
    });
    window.dispatchEvent(new CustomEvent('mdkit:render-error', {
      detail: () => {
        this.unguard?.();
        this.setState({ failed: false });
      },
    }));
  }

  componentWillUnmount() {
    this.unguard?.();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function mount() {
  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <EditorBoundary>
        <App />
      </EditorBoundary>
    </React.StrictMode>,
  );
}

// When a document is already known, coalesce the initial editor and shell
// renders. A stalled download must still expose the normal loading/retry UI.
const initialEditor = preloadStartupEditor();
if (initialEditor) {
  const deadline = new Promise<void>(resolve => setTimeout(resolve, 150));
  void Promise.race([initialEditor, deadline]).then(mount);
} else mount();
