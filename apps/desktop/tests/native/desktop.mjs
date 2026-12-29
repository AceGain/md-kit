// From the repository root: pnpm --dir apps/desktop exec node tests/native/desktop.mjs
// Run the actual desktop commands and WebView against a disposable workspace.
// A separate application ID keeps this instance out of the user's editor.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const port = 14378;
const origin = 'http://127.0.0.1:' + port;
const config = { identifier: 'com.acegain.mdkit.regression', build: { devUrl: origin + '/' } };
const output = execFileSync('cargo', ['build', '--locked', '-p', 'md-kit', '--example', 'native_desktop', '--message-format=json'], {
  env: { ...process.env, TAURI_CONFIG: JSON.stringify(config) }, encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 32 * 1024 * 1024, windowsHide: true,
});
const binary = output.trim().split('\n').map(line => JSON.parse(line)).find(item => item.executable && item.target.name === 'native_desktop');
assert.ok(binary?.executable);
const sandbox = mkdtempSync(join(tmpdir(), 'mdkit-native-'));
const root = join(sandbox, 'notes');
const original = join(root, '笔记.md');
const single = join(root, 'single.md');
const large = join(root, 'large.md');
const largeText = 'text 文档 line\r\n'.repeat(60000) + 'end';
const result = Promise.withResolvers();
let app, server, timeout;
try {
  mkdirSync(root);
  writeFileSync(original, '\uFEFFa\r\nb\nc\r');
  writeFileSync(single, '\uFEFFa\r\nb');
  writeFileSync(large, largeText);
  const comparisons = [];
  if (process.argv.includes('--compare-io')) {
    // Alternate the order and give each writer its own disposable input.
    for (const kind of ['legacy', 'current']) mkdirSync(join(sandbox, kind));
    for (let i = 0; i < 9; i++) {
      for (const kind of i % 2 ? ['current', 'legacy'] : ['legacy', 'current']) {
        const path = join(sandbox, kind, i + '.md');
        writeFileSync(path, largeText);
        comparisons.push({ kind, path });
      }
    }
  }
  const paths = { root, original, single, large, renamed: join(root, 'renamed.md'), comparisons };
  server = await createServer({
    cacheDir: 'node_modules/.vite-native-desktop',
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
    plugins: [{
      name: 'desktop-regression',
      configureServer(vite) {
        vite.middlewares.use((req, res, next) => {
          if (req.url === '/') {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.end('<!doctype html><script type="module">' +
              'import("/tests/native/scenario.mjs").then(m => m.run(' + JSON.stringify(paths).replaceAll('<', '\\u003c') + '))' +
              '.catch(e => ({error:String(e),stack:e.stack})).then(data => fetch("/result",{method:"POST",body:JSON.stringify(data)}))' +
              '</script>');
          } else if (req.url === '/result' && req.method === 'POST' && req.headers.origin === origin) {
            let body = '';
            req.setEncoding('utf8').on('data', part => body += part).on('end', () => {
              res.end();
              result.resolve(body);
            });
          } else next();
        });
      },
    }],
  });
  await server.listen();
  app = spawn(binary.executable, [], {
    windowsHide: true, stdio: 'inherit',
    env: { ...process.env, HOME: sandbox, USERPROFILE: sandbox, WEBVIEW2_USER_DATA_FOLDER: join(sandbox, 'webview') },
  });
  app.once('error', result.reject);
  app.once('exit', code => result.reject(new Error('Desktop exited early: ' + code)));
  timeout = setTimeout(() => result.reject(new Error('Timed out waiting for native scenario')), 30000);
  const report = JSON.parse(await result.promise);
  assert.ifError(report.error ? new Error(report.error + '\n' + report.stack) : null);
  assert.deepEqual(readdirSync(root).sort(), ['large.md', 'media dir', 'single.md']);
  const media = join(root, 'media dir');
  const images = readdirSync(media);
  assert.equal(images.length, 1);
  assert.equal(readFileSync(join(media, images[0]), 'utf8'), 'image');
  assert.deepEqual(readFileSync(single), Buffer.from('\uFEFFa\r\nb\r\n'));
  const expected = Buffer.from(largeText + 'ing');
  assert.deepEqual(readFileSync(large), expected);
  for (const { path } of comparisons) assert.deepEqual(readFileSync(path), expected);
  console.log('Desktop passed. Large-document timings (ms) and JS heap (bytes)', report);
} finally {
  clearTimeout(timeout);
  if (app?.pid && app.exitCode === null) {
    const exit = once(app, 'exit');
    app.kill();
    await exit;
  }
  await server?.close();
  rmSync(sandbox, { recursive: true, force: true, maxRetries: 10 });
}
