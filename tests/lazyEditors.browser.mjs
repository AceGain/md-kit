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

try {
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });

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
