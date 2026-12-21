import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({
  cacheDir: 'node_modules/.vite-startup',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });
  const page = await browser.newPage({ locale: 'zh-CN' });
  page.setDefaultTimeout(10000);
  const startup = page.locator('#startup');
  const opaque = async () => {
    assert.equal(await startup.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      return bounds.width === innerWidth && bounds.height === innerHeight
        && getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)';
    }), true);
  };
  const entry = '**/src/main.tsx*';
  await page.route(entry, route => route.abort());
  await page.goto(server.resolvedUrls.local[0]);
  await startup.getByText('MD Kit 界面加载失败').waitFor();
  await opaque();
  assert.equal(await startup.getByRole('button').count(), 0);
  await page.unroute(entry);
  await startup.getByRole('link', { name: '重新加载' }).click();
  await page.locator('.mdkit-titlebar').waitFor();
  await startup.waitFor({ state: 'hidden' });

  // An exception in TitleBar unmounts the editor. Fix the injected error
  // and check that recovery did not replace the page or lose the draft.
  const draft = 'recovery test - unsaved text';
  await page.evaluate(async draft => {
    const { useEditorStore: store } = await import('/src/store/useEditorStore.ts');
    window.store = store;
    store.getState().createNewTab();
    const tab = store.getState().tabs.at(-1);
    store.getState().updateTabContent(tab.id, draft, tab.revision);
  }, draft);
  await page.locator('.milkdown .ProseMirror').getByText(draft).first().waitFor();
  await page.evaluate(() => {
    window.settingsBeforeFailure = window.store.getState().settings;
    window.store.setState({ settings: { ...window.settingsBeforeFailure, shortcuts: null } });
  });
  const recover = page.getByRole('link', { name: '恢复编辑器' });
  await recover.waitFor();
  await page.evaluate(() => window.store.setState({ settings: window.settingsBeforeFailure }));
  await recover.click();
  await page.locator('.milkdown .ProseMirror').getByText(draft).first().waitFor();
  assert.equal(await page.evaluate(() => window.store.getState().tabs.at(-1).content), draft);
  await startup.waitFor({ state: 'hidden' });

  // Keep the module request pending. A late success must retire the timeout UI.
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(entry, async route => {
    await gate;
    await route.continue();
  });
  await page.reload({ waitUntil: 'commit' });
  await startup.getByText('正在启动 MD Kit…').waitFor();
  await startup.getByText(/启动时间较长/).waitFor();
  await startup.getByText(/启动超时/).waitFor();
  await opaque();
  release();
  await page.locator('.mdkit-titlebar').waitFor();
  await startup.waitFor({ state: 'hidden' });
  console.log('Startup, entry failure, late success and unsaved draft recovery passed');
} finally {
  await browser?.close();
  await server.close();
}
