import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({
  cacheDir: 'node_modules/.vite-i18n',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });
  const url = server.resolvedUrls.local[0];
  const page = await browser.newPage({ locale: 'zh-HK', viewport: { width: 1100, height: 760 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.goto(url);
  const prose = page.locator('.milkdown .ProseMirror').first();
  await prose.waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-TW');
  assert.match(await prose.innerText(), /歡迎使用 MD Kit/);

  await page.evaluate(async () => {
    const { useEditorStore } = await import('/src/store/useEditorStore.ts');
    window.editor = useEditorStore.getState;
    window.editor().createNewTab();
  });
  await prose.getByText('未命名文件', { exact: false }).first().waitFor();
  await prose.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('draft abc');
  await page.waitForFunction(() => window.editor().tabs.at(-1).content.includes('draft abc'));
  const snapshot = () => page.evaluate(() => window.editor().tabs.map(({ id, title, content, revision }) =>
    ({ id, title, content, revision })));
  const draft = await snapshot();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.locator('[data-toolbar-item="bold"][aria-label="粗體"]').first().waitFor();
  await page.keyboard.press('ArrowRight');
  const change = async (name, option, expected) => {
    await page.getByRole('combobox', { name }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
    await page.locator('html[lang="' + expected + '"]').waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('mdkit.settings.v1')).language), expected);
    assert.deepEqual(await snapshot(), draft);
  };
  await page.keyboard.press('Control+,');
  await change('介面語言', 'English', 'en');
  await change('Language', '简体中文', 'zh-CN');
  await change('界面语言', '繁體中文', 'zh-TW');
  await change('介面語言', 'English', 'en');
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await prose.waitFor();
  assert.deepEqual(await snapshot(), draft);
  await prose.click();
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => !window.editor().tabs.at(-1).content.includes('draft abc'));
  await page.keyboard.press('Control+Shift+z');
  await page.waitForFunction(() => window.editor().tabs.at(-1).content.includes('draft abc'));
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.locator('[data-toolbar-item="bold"][aria-label="Bold"]').first().waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Search commands, documents or text…').fill('打开本地文件');
  await page.getByText(/Open local file…/).first().waitFor();
  await page.keyboard.press('Escape');

  await page.evaluate(() => window.editor().setViewMode('source'));
  const source = page.locator('.mdkit-source-host .cm-content');
  await source.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type('source xyz');
  await page.waitForFunction(() => window.editor().tabs.at(-1).content.includes('source xyz'));
  await page.keyboard.press('Control+,');
  await page.getByRole('combobox', { name: 'Language' }).click();
  await page.getByRole('option', { name: '简体中文' }).click();
  await page.getByRole('button', { name: '返回编辑器' }).click();
  await source.click();
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => !window.editor().tabs.at(-1).content.includes('source xyz'));
  await page.reload();
  await page.locator('.mdkit-titlebar').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  await page.route('**/src/main.tsx*', route => route.abort());
  await page.reload();
  await page.getByText('MD Kit 界面加载失败').waitFor();
  assert.deepEqual(errors, []);
  console.log('Three locales, live switching, palette, both undo histories, persistence and startup fallback passed');
} finally {
  await browser?.close();
  await server.close();
}
