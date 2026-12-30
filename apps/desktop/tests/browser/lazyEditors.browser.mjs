// Run after pnpm build to test actual production chunk dependencies and CSS.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: false } });
const milkdown = /\/assets\/MilkdownEditor-.*\.js$/;
const source = /\/assets\/SourceEditor-.*\.js$/;
let browser;

async function emptyWorkspace() {
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(10000);
  const requests = [];
  page.on('request', request => requests.push(request.url()));
  await page.addInitScript(() => localStorage.setItem('mdkit.launched.v1', '1'));
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByText('No Markdown documents open').waitFor();
  await page.keyboard.press('Control+,');
  await page.getByText('No Markdown documents open').waitFor({ state: 'hidden' });
  await page.keyboard.press('Control+,');
  await page.getByText('No Markdown documents open').waitFor();
  assert.deepEqual(requests.filter(url => /\/(?:SourceEditor|MilkdownEditor|editorHighlight|codemirror|katex|prosemirror)-/i.test(url)), []);
  return { page, requests };
}

// Exercise the real startup path. A final screenshot would miss an empty
// workspace that mounted and disappeared while the native file was in flight.
async function documentLaunch(scenario) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1320, height: 860 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(scenario => {
    window.isTauri = true;
    window.__MDKIT_OPEN_ON_START__ = true;
    localStorage.setItem('mdkit.launched.v1', '1');
    localStorage.setItem('mdkit.settings.v1', JSON.stringify({
      integratedTitleBar: scenario === 'fast' || scenario === 'slow',
      autoCollapseSidebar: scenario !== 'fast',
      showWelcomeOnStartup: scenario === 'fast',
    }));
    const queue = Promise.withResolvers();
    const read = Promise.withResolvers();
    window.deliverPaths = queue.resolve;
    window.finishRead = read.resolve;
    window.trace = { empty: false, ready: [], reads: 0, firstWidth: null, visibleWidth: null };
    let editorFrame = false;
    const layout = new ResizeObserver(entries => {
      if (document.documentElement.hasAttribute('data-mdkit-opening')) return;
      window.trace.firstWidth ??= entries[0].target.getBoundingClientRect().width;
      if (entries.some(entry => entry.contentRect.width > 0)) editorFrame = true;
    });
    const observer = new MutationObserver(() => {
      const editor = document.querySelector('.ProseMirror[contenteditable=true]');
      if (editor && !editorFrame) layout.observe(editor);
      if (document.querySelector('.mdkit-document-stage')?.textContent.includes('没有打开的 Markdown 文档')) {
        window.trace.empty = true;
      }
    });
    observer.observe(document, { childList: true, subtree: true, characterData: true });
    window.addEventListener('mdkit:ready', () => {
      // The native window is hidden during layout. From this point on the
      // document should keep its width and the sidebar should stay in place.
      const editor = document.querySelector('.ProseMirror[contenteditable=true]');
      if (editor) window.trace.visibleWidth = editor.getBoundingClientRect().width;
      window.trace.ready.push(editorFrame);
    });
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: () => 1, unregisterCallback() {}, convertFileSrc: path => path,
      async invoke(command) {
        if (command === 'plugin:store|get') return [null, false];
        if (command === 'plugin:store|load' || command === 'plugin:event|listen') return 1;
        if (command === 'document_stamps') return ['unchanged'];
        if (command === 'take_open_files') {
          if (scenario === 'slow') await queue.promise;
          return scenario === 'stale' ? [] : ['C:/docs/文档 1.md'];
        }
        if (command === 'read_text_file') {
          window.trace.reads++;
          if (scenario === 'slow') await read.promise;
          if (scenario === 'retry' && window.trace.reads === 1) throw Error('Read failed');
          return scenario === 'blank' ? '' : '# Launch test';
        }
        return null;
      },
    };
  }, scenario);
  await page.goto(server.resolvedUrls.local[0], { waitUntil: 'commit' });
  const stage = page.locator('.mdkit-document-stage');
  if (scenario === 'stale') {
    await stage.getByText('没有打开的 Markdown 文档').waitFor();
    await page.waitForFunction(() => window.trace.ready.length === 1);
    assert.equal(await page.evaluate(() => window.trace.reads), 0);
  } else {
    let before;
    if (scenario === 'slow') {
      await page.locator('.mdkit-editor-header').waitFor();
      assert.equal(await page.evaluate(() => window.trace.reads), 0);
      await page.evaluate(() => window.deliverPaths());
      await stage.getByText('正在打开文档…').waitFor();
      await page.locator('.mdkit-editor-tab').filter({ hasText: '文档 1.md' }).waitFor();
      assert.equal(await page.locator('.mdkit-editor-header').evaluate(el => el.inert), true);
      assert.equal(await page.locator('.mdkit-statusbar').textContent(), 'C:/docs/文档 1.md');
      assert.deepEqual(await page.evaluate(() => window.trace.ready), []);
      assert.equal(await page.locator('.ProseMirror').count(), 0);
      before = await stage.boundingBox();
      await page.evaluate(() => window.finishRead());
    }
    if (scenario === 'retry') {
      await stage.getByText(/Read failed/).waitFor();
      await page.waitForFunction(() => window.trace.ready.length === 1);
      await stage.getByRole('button', { name: '重试' }).click();
    }
    const editor = stage.locator('.ProseMirror[contenteditable=true]');
    if (scenario === 'blank') await editor.waitFor();
    else await editor.getByText('Launch test').waitFor();
    await page.waitForFunction(() => window.trace.ready.length > 0);
    const trace = await page.evaluate(() => window.trace);
    assert.equal(trace.empty, false, scenario);
    assert.equal(trace.reads, scenario === 'retry' ? 2 : 1);
    assert.deepEqual(trace.ready, [scenario !== 'retry']);
    if (trace.visibleWidth !== null) {
      assert.equal(trace.firstWidth, trace.visibleWidth, scenario);
      assert.equal(trace.visibleWidth, (await editor.boundingBox()).width, scenario);
    }
    // Cover both integrated and separate document tabs, including the native window controls.
    const logo = await page.locator('.mdkit-titlebar-icon').boundingBox();
    assert.deepEqual([logo.width, logo.height], [20, 20]);
    assert.equal(await page.locator('.mdkit-tab-title').first().evaluate(el => getComputedStyle(el).fontSize), '14px');
    const icons = page.locator('.mdkit-titlebar svg, .mdkit-title-tabs svg');
    assert.ok(await icons.evaluateAll(nodes => nodes.length > 0 && nodes.every(icon => {
      const { width, height } = icon.getBoundingClientRect();
      return width === 14 && height === 14;
    })), scenario);
    if (scenario === 'fast') {
      // A pinned sidebar mounts the search button while the page is hidden.
      // At this width the label fits next to the tabs, but the shortcut does not.
      const search = page.locator('.mdkit-titlebar-search');
      assert.equal(await search.textContent(), '命令 / 搜索');
      assert.ok(await search.evaluate(button => button.scrollWidth <= button.clientWidth));
    }
    if (before) assert.deepEqual(await stage.boundingBox(), before);
    await page.keyboard.press('Control+w');
    await stage.getByText('没有打开的 Markdown 文档').waitFor();
  }
  assert.deepEqual(errors, []);
  await page.close();
}

try {
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });

  for (const scenario of ['fast', 'blank', 'slow', 'retry', 'stale']) await documentLaunch(scenario);
  console.log('File launch, blank file, slow queue and read, retry and stale startup hint passed');

  // Even if the main module never runs, a file launch must still expose
  // the standalone loading and recovery UI.
  const stalled = await browser.newPage({ locale: 'zh-CN' });
  await stalled.addInitScript(() => {
    window.__MDKIT_OPEN_ON_START__ = true;
    window.__TAURI_INTERNALS__ = { invoke: async () => null };
  });
  const releaseEntry = Promise.withResolvers();
  await stalled.route(/\/assets\/index-[^/]+\.js$/, async route => {
    await releaseEntry.promise;
    await route.abort();
  });
  await stalled.goto(server.resolvedUrls.local[0], { waitUntil: 'commit' });
  try {
    await stalled.locator('#startup').getByText('正在启动 MD Kit…').waitFor({ timeout: 3000 });
  } finally {
    releaseEntry.resolve();
  }
  await stalled.locator('#startup').getByText('MD Kit 界面加载失败').waitFor({ timeout: 3000 });
  await stalled.close();

  // A document launch can begin fetching preview assets before React even
  // executes. Hold the entry to distinguish this from a post-mount import.
  const opening = await browser.newPage({ locale: 'en-US' });
  await opening.addInitScript(() => {
    localStorage.setItem('mdkit.launched.v1', '1');
    window.__MDKIT_OPEN_ON_START__ = true;
  });
  const boot = Promise.withResolvers();
  const early = [];
  opening.on('request', request => early.push(request.url()));
  await opening.route(/\/assets\/index-[^/]+\.js$/, async route => {
    await boot.promise;
    await route.continue();
  });
  const hinted = opening.waitForRequest(milkdown, { timeout: 10000 });
  await opening.goto(server.resolvedUrls.local[0], { waitUntil: 'commit' });
  try {
    await hinted;
    assert.ok(!early.some(url => source.test(url)));
  } finally {
    boot.resolve();
  }
  await opening.getByText('No Markdown documents open').waitFor();
  assert.equal(await opening.locator('.milkdown, .cm-editor').count(), 0);
  await opening.close();

  // A stalled first-launch download cannot trap the user behind startup.
  const welcome = await browser.newPage({ locale: 'en-US' });
  const delayed = Promise.withResolvers();
  await welcome.route(milkdown, async route => {
    await delayed.promise;
    await route.continue();
  });
  await welcome.goto(server.resolvedUrls.local[0], { waitUntil: 'commit' });
  try {
    await welcome.locator('#startup').waitFor({ state: 'hidden', timeout: 5000 });
    await welcome.getByText('Loading editor…').first().waitFor({ timeout: 5000 });
  } finally {
    delayed.resolve();
  }
  await welcome.locator('.milkdown .ProseMirror').first().waitFor();
  await welcome.close();

  // The early CSS request is only a preload. Vite must still observe failures
  // and replace the failed stylesheet before an editor can mount on retry.
  const unstyled = await browser.newPage({ locale: 'en-US' });
  const css = /\/assets\/MilkdownEditor-.*\.css$/;
  await unstyled.route(css, route => route.abort());
  await unstyled.goto(server.resolvedUrls.local[0], { waitUntil: 'commit' });
  const retryStyle = unstyled.getByRole('button', { name: 'Retry', exact: true });
  await retryStyle.waitFor({ timeout: 5000 });
  assert.equal(await unstyled.locator('.milkdown .ProseMirror').count(), 0);
  await unstyled.unroute(css);
  await retryStyle.click();
  await unstyled.locator('.milkdown .ProseMirror').first().waitFor({ timeout: 5000 });
  assert.ok(await unstyled.evaluate(() => [...document.styleSheets].some(s => s.href?.includes('MilkdownEditor-'))));
  await unstyled.close();

  // An unused pane must not pull in its styles, even on an empty mode change.
  const { page, requests } = await emptyWorkspace();
  await page.keyboard.press('Control+/');
  await page.keyboard.press('Control+/');
  await page.keyboard.press('Control+n');
  const editor = page.locator('.mdkit-source-host .cm-content');
  await editor.waitFor();
  assert.ok(requests.some(url => source.test(url)));
  assert.ok(requests.some(url => /SourceEditor-.*\.css$/.test(url)));
  assert.ok(!requests.some(url => /MilkdownEditor-|KaTeX-/.test(url)));
  const draft = 'Draft retained through an editor failure';
  await editor.click();
  await page.keyboard.type(draft);
  await page.route(milkdown, route => route.abort());
  await page.keyboard.press('Control+/');
  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await retry.waitFor();
  await page.unroute(milkdown);
  await retry.click();
  await page.locator('.milkdown .ProseMirror').getByText(draft).first().waitFor();
  assert.ok(requests.some(url => /MilkdownEditor-.*\.css$/.test(url)));
  await page.close();

  // Hold one split import. The other must remain usable, and closing the tab
  // before the delayed response arrives must not resurrect the old editor.
  const { page: split, requests: splitRequests } = await emptyWorkspace();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await split.route(milkdown, async route => {
    await gate;
    await route.continue();
  });
  await split.keyboard.press('Control+/');
  await split.keyboard.press('Control+n');
  await split.getByText('Loading editor…').first().waitFor();
  await split.locator('.mdkit-source-host .cm-content').waitFor();
  assert.ok(splitRequests.some(url => milkdown.test(url)));
  await split.keyboard.press('Control+w');
  await split.getByRole('button', { name: "Don't save", exact: true }).click();
  await split.getByText('No Markdown documents open').waitFor();
  const loaded = split.waitForResponse(milkdown);
  release();
  await loaded;
  await split.waitForLoadState('networkidle');
  assert.equal(await split.locator('.mdkit-source-host, .mdkit-milkdown-host').count(), 0);
  await split.keyboard.press('Control+n');
  await split.locator('.milkdown .ProseMirror').waitFor();
  assert.equal(splitRequests.filter(url => milkdown.test(url)).length, 1);
  assert.equal(splitRequests.filter(url => source.test(url)).length, 1);
  console.log('Production editor loading, CSS, retry, draft recovery, split concurrency and tab cancellation passed');
} finally {
  await browser?.close();
  await server.close();
}
