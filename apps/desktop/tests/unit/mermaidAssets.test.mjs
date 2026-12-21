import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { build } from 'vite';
import { packGrammars } from '../../build/mermaidAssets.ts';
import { elkWorkerScript } from '../../src/lib/elkWorkerAsset.ts';

test('packing preserves escaped grammar strings and lazy initialization', async () => {
  const source = [
    'const loadGrammarFromJson = value => value;',
    'export const read = () => loadGrammarFromJson(\'{"field":"表格\\\\n"}\');',
    'export const next = () => loadGrammarFromJson(`second\\nline`);',
    'export const dynamic = x => loadGrammarFromJson(x);',
  ].join('\n');
  const code = packGrammars(source).replace('"fflate"', JSON.stringify(import.meta.resolve('fflate')));
  const module = await import('data:text/javascript,' + encodeURIComponent(code));
  assert.equal(module.read(), '{"field":"表格\\n"}');
  assert.equal(module.next(), 'second\nline');
  assert.equal(module.dynamic('runtime'), 'runtime');
  assert.equal(packGrammars('loadGrammarFromJson(`dynamic ${name}`)'), undefined);
});

test('Mermaid stays lazy and the complete ELK worker is packaged locally', async () => {
  const { output } = await build({
    logLevel: 'error',
    build: {
      write: false,
      rolldownOptions: { input: 'src/lib/mermaidRenderer.ts', preserveEntrySignatures: 'strict' },
    },
  });
  const worker = output.find(file => file.fileName.endsWith('.gz') && file.fileName.includes('elk-worker'));
  assert.ok(worker);
  const original = await readFile(new URL(import.meta.resolve('elkjs/lib/elk-worker.min.js')));
  assert.deepEqual(gunzipSync(worker.source), original);
  for (const bytes of [worker.source, original]) {
    const script = await elkWorkerScript(new Blob([bytes]));
    assert.equal(script.type, 'text/javascript');
    assert.deepEqual(Buffer.from(await script.arrayBuffer()), original);
  }
  const chunks = output.filter(file => file.type === 'chunk');
  const entry = chunks.find(file => file.isEntry);
  assert.ok(entry.dynamicImports.some(name => name.includes('mermaid.core')));
  assert.ok(!chunks.some(file => file.moduleIds.some(id => id.endsWith('/elk.bundled.js'))));
  assert.ok(chunks.some(file => file.moduleIds.some(id => id.includes('/@mermaid-js/parser/'))));
  for (const file of chunks) assert.ok(Buffer.byteLength(file.code) <= 500_000, file.fileName);
});
