import ELK, { type ElkLayoutArguments, type ElkNode } from 'elkjs/lib/elk-api.js';
import workerUrl from 'elkjs/lib/elk-worker.min.js?url';
import { gunzipSync } from 'fflate';

async function createWorker() {
  // The dev server provides the original worker. Packaged apps embed its
  // compressed bytes alongside the other local assets.
  if (!workerUrl.endsWith('.gz')) return new Worker(workerUrl);
  const response = await fetch(workerUrl);
  if (!response.ok) throw new Error(`ELK worker: HTTP ${response.status}`);
  const bytes = response.body && typeof DecompressionStream !== 'undefined'
    ? await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : gunzipSync(new Uint8Array(await response.arrayBuffer())).slice();
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
  try {
    return new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Mermaid creates an ELK instance per render. Share the worker across edits.
let engine: ReturnType<typeof openEngine> | undefined;

async function openEngine() {
  const worker = await createWorker();
  const api = new ELK({ workerFactory: () => worker });
  const pending = new Set<(error: Error) => void>();
  let idleTimer = 0;

  function close() {
    window.clearTimeout(idleTimer);
    worker.removeEventListener('error', close);
    worker.removeEventListener('messageerror', close);
    engine = undefined;
    api.terminateWorker();
    // elk-api only listens for replies. A worker crash must also settle
    // outstanding requests or Mermaid's render queue stalls indefinitely.
    for (const reject of pending) reject(new Error('ELK 布局线程异常'));
    pending.clear();
  }
  worker.addEventListener('error', close);
  worker.addEventListener('messageerror', close);

  return (data: ElkNode, options?: ElkLayoutArguments) => {
    window.clearTimeout(idleTimer);
    return new Promise<ElkNode>((resolve, reject) => {
      pending.add(reject);
      api.layout(data, options).then(resolve, reject).finally(() => {
        if (pending.delete(reject) && !pending.size) {
          idleTimer = window.setTimeout(close, 60_000);
        }
      });
    });
  };
}

export default class ElkLayout {
  async layout(graph: ElkNode, options?: ElkLayoutArguments) {
    // Keep SVG intersection and curve callbacks on the rendering side.
    const data: ElkNode = JSON.parse(JSON.stringify(graph));
    const layout = await (engine ??= openEngine().catch(error => {
      engine = undefined;
      throw error;
    }));
    return layout(data, options);
  }
}
