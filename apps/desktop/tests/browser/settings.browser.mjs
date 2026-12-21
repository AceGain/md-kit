import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { SHORTCUT_IDS } from '../../src/lib/shortcuts.ts';

const server = await createServer({
  cacheDir: 'node_modules/.vite-settings',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1160, height: 800 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('mdkit.settings.v1', JSON.stringify({
      colorMode: 'light', modeThemes: { light: 'github', dark: 'solarized' }, accent: 'teal',
      nativePreview: true, fontSize: 18, showWelcomeOnStartup: false,
    }));
  });
  const shot = async name => {
    if (process.env.THEME_SHOTS) await page.screenshot({
      path: join(process.env.THEME_SHOTS, name + '.png'), animations: 'disabled',
    });
  };
  await page.goto(server.resolvedUrls.local[0]);
  const button = name => page.getByRole('button', { name, exact: true });
  await button('设置').click();
  const search = page.getByPlaceholder('搜索设置…');
  const switchPage = async (term, label) => {
    await search.fill(term);
    await page.getByRole('heading', { name: label, level: 2, exact: true }).waitFor();
    await search.fill('');
  };
  const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem('mdkit.settings.v1')));
  assert.equal(await button('GitHub').getAttribute('aria-pressed'), 'true');
  await button('Neutral').click();
  assert.equal((await settings()).modeThemes, undefined);
  assert.equal((await settings()).accent, undefined);
  assert.equal((await settings()).fontSize, 18);
  await switchPage('工具栏', '界面布局');
  await shot('layout');
  await switchPage('行高', '编辑器');
  await shot('editor');
  await switchPage('YAML', 'Markdown');
  const toggle = name => page.getByRole('switch', { name, exact: true });
  assert.equal(await toggle('原生预览').isChecked(), true);
  await shot('markdown');
  await page.getByText('YAML Frontmatter', { exact: true }).click();
  assert.equal(await toggle('在预览中显示 YAML').isDisabled(), true);
  await page.getByText('YAML Frontmatter', { exact: true }).click();
  assert.equal(await toggle('在预览中显示 YAML').isEnabled(), true);
  await switchPage('文件树', '文件与工作区');
  await shot('files');
  await switchPage('快捷键', '快捷键');
  const filter = page.getByPlaceholder('搜索命令或按键组合');
  const edits = page.getByRole('button', { name: /^修改「/ });
  assert.equal(await edits.count(), SHORTCUT_IDS.length);
  await shot('shortcuts');
  await filter.fill('ctrl + s');
  await button('修改「保存当前文档」快捷键').waitFor();
  await filter.fill('保存当前文档');
  assert.equal(await edits.count(), 1);
  await edits.click();
  await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape');
  await filter.fill('no-such-command');
  await page.getByText('未找到匹配的设置项').waitFor();
  await filter.fill('');
  await page.setViewportSize({ width: 936, height: 600 });
  for (const label of ['外观与主题', '界面布局', '编辑器', 'Markdown', '文件与工作区', '快捷键', 'AI 集成', '软件更新']) {
    await button(label).click();
    const region = page.getByRole('region', { name: '偏好设置' });
    await region.waitFor();
    assert.ok(await region.evaluate(el => el.scrollWidth <= el.clientWidth + 1), label);
  }
  assert.deepEqual(errors, []);
  console.log('Settings navigation, legacy migration, Markdown dependencies, shortcuts and minimum width passed');
} finally {
  await browser?.close();
  await server.close();
}
