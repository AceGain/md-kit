import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import type { Plugin } from "vite";
import ts from "typescript";

// The parser ships a single generated module with all the Langium grammars.
// Pack just its data literals together, preserving the original lazy calls to
// loadGrammarFromJson and leaving executable code to the bundler.
export function packGrammars(code: string) {
  const file = ts.createSourceFile("parser.mjs", code, ts.ScriptTarget.Latest);
  const grammars: string[] = [];
  const parts: string[] = [];
  let start = 0;
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
        node.expression.text === "loadGrammarFromJson" && node.arguments.length === 1) {
      const arg = node.arguments[0];
      if (ts.isStringLiteralLike(arg)) {
        parts.push(code.slice(start, arg.getStart(file)), `mdkitGrammars[${grammars.length}]`);
        grammars.push(arg.text);
        start = arg.end;
        return;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  if (!grammars.length) return;
  const data = gzipSync(JSON.stringify(grammars), { level: 9 }).toString("base64");
  return `import { gunzipSync as unpack } from "fflate";
    const mdkitGrammars = JSON.parse(new TextDecoder().decode(
      unpack(Uint8Array.from(atob("${data}"), c => c.charCodeAt(0)))
    ));\n${parts.join("")}${code.slice(start)}`;
}

export function mermaidAssets(): Plugin {
  return {
    name: "mdkit-mermaid-assets",
    apply: "build",
    enforce: "pre",
    transform(code, id) {
      if (id.includes("/@mermaid-js/parser/dist/") && code.includes("loadGrammarFromJson(")) {
        return packGrammars(code);
      }
    },
    async load(id) {
      if (!id.endsWith("/elkjs/lib/elk-worker.min.js?url")) return;
      // The offline webview serves local files without HTTP compression.
      const path = id.split("?")[0];
      this.addWatchFile(path);
      const ref = this.emitFile({
        type: "asset",
        name: "elk-worker.gz",
        source: gzipSync(await readFile(path), { level: 9 }),
      });
      return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
    },
  };
}
