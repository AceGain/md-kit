import { t } from './i18n/index.ts';
import React from 'react';
import ReactDOM from 'react-dom/client';

// 1. Astryx base reset, component styles, and ejected neutral theme
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import './themes/neutral/neutral.css';

// 2. KaTeX math styles & Milkdown Crepe base styles
import 'katex/dist/katex.min.css';
import '@milkdown/crepe/theme/common/style.css';
import '@milkdown/crepe/theme/frame.css';

// 3. App bridge styles mapping Milkdown/Mermaid/CodeMirror to Astryx tokens
import './index.css';

import App from './App';
import { confirm } from '@tauri-apps/plugin-dialog';
import { destroyWindow, guardWindowClose } from './lib/tauri';
import { dirtyTabs, finishWrites } from './store/useEditorStore';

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

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <EditorBoundary>
      <App />
    </EditorBoundary>
  </React.StrictMode>,
);
