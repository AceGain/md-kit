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

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
