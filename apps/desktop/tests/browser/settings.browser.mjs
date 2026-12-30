import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { SHORTCUT_IDS } from '../../src/lib/shortcuts.ts';
import app from '../../../../package.json' with { type: 'json' };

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
  const searchBottom = await search.evaluate(el => el.closest('.astryx-text-input').getBoundingClientRect().bottom);
  const gap = (await button('外观与主题').boundingBox()).y - searchBottom;
  assert.ok(gap > 0 && gap <= 16, 'settings search to first item gap: ' + gap);
  const switchPage = async (term, label) => {
    await search.fill(term);
    await button(label).waitFor();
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
  await switchPage('软件更新', '关于');
  const about = page.getByRole('region', { name: '偏好设置' });
  await about.getByRole('img', { name: 'MD Kit' }).waitFor();
  assert.equal(await about.getByText('由 AceGain 维护', { exact: true }).count(), 0);
  assert.equal(await about.getByText(app.license, { exact: true }).count(), 0);
  const heading = await about.getByRole('heading', { name: '版本与更新' }).boundingBox();
  for (const label of ['版本记录', '使用指南', '问题反馈', '源代码', '数据与隐私', '开源许可与致谢']) {
    const row = await about.getByText(label, { exact: true }).boundingBox();
    assert.equal(row.x, heading.x, label);
  }
  await shot('about');
  await page.getByText('版本 ' + app.version, { exact: true }).waitFor();
  assert.ok(await button('检查更新').isDisabled());
  assert.ok(await toggle('自动检查更新').isDisabled());
  assert.equal(await button('软件更新').count(), 0);
  await switchPage('问题反馈', '关于');
  await switchPage('数据与隐私', '关于');
  await page.setViewportSize({ width: 936, height: 600 });
  for (const label of ['外观与主题', '界面布局', '编辑器', 'Markdown', '文件与工作区', '快捷键', 'AI 集成', '关于']) {
    await button(label).click();
    const region = page.getByRole('region', { name: '偏好设置' });
    await region.waitFor();
    assert.ok(await region.evaluate(el => el.scrollWidth <= el.clientWidth + 1), label);
  }
  const project = 'https://github.com/AceGain/md-kit';
  const projectLink = path => page.locator('a[href="' + project + path + '"]');
  const dialog = page.getByRole('dialog');
  await page.getByText('数据与隐私', { exact: true }).click();
  await dialog.getByText('本地存储', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('开源许可与致谢', { exact: true }).click();
  await dialog.getByText(/GPL-3\.0-only/).waitFor();
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });

  // The desktop opener must handle project links without navigating away.
  await page.evaluate(async () => {
    const { mockIPC, mockWindows } = await import('/node_modules/@tauri-apps/api/mocks.js');
    window.isTauri = true;
    mockWindows('main');
    window.links = [];
    mockIPC((command, args) => {
      if (command === 'plugin:opener|open_url') {
        if (window.blockLinks) throw new Error('opener unavailable');
        window.links.push(args.url);
      }
      if (command === 'plugin:updater|check') return window.release ?? null;
    }, { shouldMockEvents: true });
  });
  await button('界面布局').click();
  await button('关于').click();
  await button('检查更新').click();
  await page.getByText('已是最新版本', { exact: true }).waitFor();
  await toggle('自动检查更新').click();
  assert.ok(await toggle('自动下载更新').isDisabled());
  await toggle('自动检查更新').click();
  assert.ok(await toggle('自动下载更新').isEnabled());
  const paths = ['/releases', '/blob/main/docs/guide.zh-CN.md', '/issues/new/choose', ''];
  for (const path of paths) await projectLink(path).click();
  await page.getByText('开源许可与致谢', { exact: true }).click();
  await projectLink('/blob/main/LICENSE').press('Enter');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    window.release = { rid: 21, version: '2.0.0', body: '修复文档预览。' };
  });
  await button('检查更新').click();
  await button('下载更新').waitFor();
  await button('返回编辑器').click();
  await button('发现新版本').click();
  await page.getByRole('heading', { name: '关于', level: 2 }).waitFor();
  await page.getByText('修复文档预览。', { exact: true }).waitFor();
  await projectLink('/releases/tag/v2.0.0').click();
  paths.push('/blob/main/LICENSE', '/releases/tag/v2.0.0');
  assert.deepEqual(await page.evaluate(() => window.links), paths.map(path => project + path));
  await page.evaluate(() => { window.blockLinks = true; });
  await projectLink('/releases').click();
  await page.getByText('无法打开链接，请检查默认浏览器设置。', { exact: true }).first().waitFor();
  assert.deepEqual(errors, []);
  console.log('Settings navigation, migration, Markdown, shortcuts, About links, updates and minimum width passed');
} finally {
  await browser?.close();
  await server.close();
}
