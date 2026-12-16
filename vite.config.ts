import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { mermaidAssets } from "./build/mermaidAssets.ts";
const host = process.env.TAURI_DEV_HOST;

// Split the startup graph along library boundaries for parallel loading.
// Shared runtimes and primitives take priority over their consumers.
const startupGroups: [string, RegExp][] = [
  ["react", /node_modules\/(?:react(?:-dom)?|scheduler)\//],
  ["primitives", /@astryxdesign\/core\/dist\/(?:Button|Icon|Stack|Text|Layout)\//],
  ["menus", /@astryxdesign\/core\/dist\/(?:ContextMenu|DropdownMenu|Tooltip|Toast|Dialog)\//],
  ["astryx", /node_modules\/@astryxdesign\/core\//],
  ["katex", /node_modules\/katex\//],
  ["cm-view", /node_modules\/@codemirror\/(?:view|state|commands)\//],
  ["codemirror", /node_modules\/(?:@lezer|@codemirror)\//],
  ["prosemirror", /node_modules\/prosemirror-[^/]+\//],
  ["vue", /node_modules\/(?:@vue|vue)\//],
  ["milkdown", /node_modules\/@milkdown\//],
];

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), mermaidAssets()],
  resolve: {
    alias: [{
      find: /^elkjs\/lib\/elk\.bundled\.js$/,
      replacement: fileURLToPath(new URL("./src/lib/elkLayout.ts", import.meta.url)),
    }],
  },
  // Let Vite resolve the adapter's worker URL outside dependency prebundling.
  optimizeDeps: {
    exclude: ["elkjs/lib/elk.bundled.js"],
    include: ["elkjs/lib/elk-api.js", "fflate", "@astryxdesign/core/ContextMenu"],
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
            test: (id: string) => pattern.test(id) && /\.[cm]?js$/.test(id),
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
      ignored: ["**/src-tauri/**"],
    },
  },
}));
