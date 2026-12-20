import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { mermaidAssets } from "./build/mermaidAssets.ts";
import startupEN from './src/i18n/locales/en/startup.json' with { type: 'json' };
import startupCN from './src/i18n/locales/zh-CN/startup.json' with { type: 'json' };
import startupTW from './src/i18n/locales/zh-TW/startup.json' with { type: 'json' };
import { resolveLocale } from './src/i18n/languages.ts';
import { startupSurfaces } from './src/themes/palette.ts';
import { launchKeys } from './src/lib/launch.ts';

const host = process.env.TAURI_DEV_HOST;

// Split the startup graph along library boundaries for parallel loading.
// Shared runtimes and primitives take priority over their consumers.
const startupGroups: [string, RegExp][] = [
  ["locales", /(?:src\/i18n\/locales\/|@astryxdesign\/core\/dist\/i18n\/generated-locales\/|node_modules\/(?:react-)?i18next\/)/],
  ["react", /node_modules\/(?:react(?:-dom)?|scheduler)\//],
  ["primitives", /@astryxdesign\/core\/dist\/(?:Button|Icon|Stack|Text|Layout)\//],
  ["menus", /@astryxdesign\/core\/dist\/(?:ContextMenu|DropdownMenu|Tooltip|Toast|Dialog)\//],
  ["astryx", /node_modules\/@astryxdesign\/core\//],
];

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), mermaidAssets(), {
    name: 'mdkit-document-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        // The native file hint is available before the main module executes.
        // Request (but don't evaluate) just the preview's static dependencies.
        const preview = Object.values(ctx.bundle ?? {}).find(chunk => chunk.type === 'chunk'
          && chunk.facadeModuleId?.endsWith('/components/MilkdownEditor.tsx'));
        if (!preview || preview.type !== 'chunk') return html;
        const files = [preview.fileName, ...preview.imports, ...(preview.viteMetadata?.importedCss ?? [])]
          .filter(file => !html.includes('"/' + file + '"'));
        // Start before the shell stylesheet. Let the dynamic import install the
        // real stylesheet so Vite waits for it and can retry a failed request.
        return html.replace('</title>', `</title>
        <script>
          (() => {
            if (!window.__MDKIT_OPEN_ON_START__) {
              try {
                if (${JSON.stringify(launchKeys)}.some(key => localStorage.getItem(key) !== null)) return;
              } catch { return; }
            }
            for (const file of ${JSON.stringify(files)}) {
              const link = document.createElement('link');
              link.rel = file.endsWith('.css') ? 'preload' : 'modulepreload';
              if (link.rel === 'preload') link.as = 'style';
              link.crossOrigin = '';
              link.href = '/' + file;
              document.head.appendChild(link);
            }
          })();
        </script>`);
      },
    },
  }, {
    name: "mdkit-startup-language",
    transformIndexHtml(html) {
      // Recovery must work even when the JS bundle fails to load.
      const messages = JSON.stringify({ en: startupEN, 'zh-CN': startupCN, 'zh-TW': startupTW });
      return html.replace('__STARTUP_MESSAGES__', () => messages.replace(/</g, '\\u003c'))
        .replace('__STARTUP_SURFACES__', () => JSON.stringify(startupSurfaces))
        .replace('__RESOLVE_LOCALE__', () => resolveLocale.toString());
    },
  }],
  resolve: {
    alias: [{
      find: /^elkjs\/lib\/elk\.bundled\.js$/,
      replacement: fileURLToPath(new URL("./src/lib/elkLayout.ts", import.meta.url)),
    }],
  },
  // Let Vite resolve the adapter's worker URL outside dependency prebundling.
  optimizeDeps: {
    entries: ["index.html"],
    exclude: ["elkjs/lib/elk.bundled.js"],
    include: [
      "elkjs/lib/elk-api.js", "fflate", "@astryxdesign/core/ContextMenu", "@astryxdesign/core/CodeBlock",
      "@astryxdesign/core/theme/syntax", "@astryxdesign/core/i18n", "@astryxdesign/core/locales/zh-CN.generated.js",
      "@astryxdesign/core/locales/zh-TW.generated.js", "react-i18next", "@vue/reactivity",
    ],
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Leave lazy languages and diagrams on demand, and CSS in import order.
          groups: startupGroups.map(([name, pattern], index) => ({
            name,
            priority: startupGroups.length - index,
            tags: ["$initial" as const],
            test: (id: string) => pattern.test(id) && /\.(?:[cm]?js|json|ts)$/.test(id),
          })),
        },
      },
    },
  },
  // Milkdown uses Vue internally. Keep Vue's default feature flags explicit.
  define: {
    __VUE_OPTIONS_API__: true,
    __VUE_PROD_DEVTOOLS__: false,
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**", "**/target/**"],
    },
  },
}));
