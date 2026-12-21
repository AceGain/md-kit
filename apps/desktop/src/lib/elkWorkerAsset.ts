import { gunzipSync } from 'fflate';

// Vite preview serves .gz with Content-Encoding: gzip, so fetch has
// already decoded it. Tauri serves the same asset as raw gzip bytes.
export async function elkWorkerScript(asset: Blob) {
  const header = new Uint8Array(await asset.slice(0, 2).arrayBuffer());
  let script: BlobPart = asset;
  if (header[0] === 0x1f && header[1] === 0x8b) {
    script = typeof DecompressionStream !== 'undefined'
      ? await new Response(asset.stream().pipeThrough(new DecompressionStream('gzip'))).blob()
      : gunzipSync(new Uint8Array(await asset.arrayBuffer())).slice();
  }
  return new Blob([script], { type: 'text/javascript' });
}
