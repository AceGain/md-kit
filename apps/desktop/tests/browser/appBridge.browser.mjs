import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

// Use the real editors and undo stacks, mocking only the desktop transport.
const server = await createServer({
  cacheDir: 'node_modules/.vite-app-bridge',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });
  const page = await browser.newPage({ locale: 'zh-CN' });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator('.milkdown .ordered').first().waitFor();
  await page.evaluate(async () => {
    const { subscribeAppBridge } = await import('/src/store/appBridge.ts');
    const { mockIPC, mockWindows } = await import('/node_modules/@tauri-apps/api/mocks.js');
    const { emit } = await import('/node_modules/@tauri-apps/api/event.js');
    const ready = Promise.withResolvers();
    const requests = new Map();
    window.isTauri = true;
    mockWindows('main');
    mockIPC((cmd, args) => {
      if (cmd === 'mdkit_ready') ready.resolve();
      if (cmd === 'mdkit_reply') requests.get(args.id)(args.response);
      if (cmd === 'read_text_file') return '**original**';
    }, { shouldMockEvents: true });
    subscribeAppBridge();
    await ready.promise;
    window.request = async (method, params) => {
      const id = crypto.randomUUID();
      const result = new Promise(resolve => requests.set(id, resolve));
      await emit('mdkit-request', { id, method, params, expiresAt: Date.now() + 5000 });
      return result;
    };
  });
  const request = (method, params = {}) => page.evaluate(([m, p]) => window.request(m, p), [method, params]);
  assert.equal((await request('open', { path: 'C:/docs/a.md' })).ok, true);
  for (const mode of ['preview', 'source']) {
    await request('view', { mode });
    const rich = mode === 'preview';
    const target = page.locator(rich ? '.ProseMirror strong' : '.cm-line').filter({ hasText: 'original' }).first();
    if (rich) await target.dblclick();
    else {
      await target.click();
      await page.keyboard.press('ControlOrMeta+a');
    }
    const snapshot = await request('selection');
    assert.equal(snapshot.text, rich ? 'original' : '**original**');
    assert.equal(snapshot.replaceable, true);
    const edit = { ...snapshot, text: '已修改' };
    assert.equal((await request('replace-selection', { ...edit, dryRun: true })).wouldChange, true);
    assert.equal((await request('active')).content, '**original**');
    const result = await request('replace-selection', edit);
    assert.equal(result.changed, true, JSON.stringify(result));
    assert.equal((await request('active')).content, rich ? '**已修改**' : '已修改');
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal((await request('active')).content, '**original**');
  }
  assert.deepEqual(errors, []);
  console.log('Milkdown and CodeMirror selection, dry run, replacement and undo passed');
} finally {
  await browser?.close();
  await server.close();
}
