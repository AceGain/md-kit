import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({
  cacheDir: 'node_modules/.vite-panels',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1450, height: 850 }, deviceScaleFactor: 1.25 });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  const init = async () => {
    await page.locator('#mdkit-sidebar-toggle').waitFor();
    await page.evaluate(async () => {
      window.editor = (await import('/src/store/useEditorStore.ts')).useEditorStore.getState;
      if (!editor().activeTabId) editor().createNewTab();
    });
    await page.locator('.milkdown .ProseMirror').first().waitFor();
  };
  await init();
  await page.locator('#startup').waitFor({ state: 'hidden' });
  const viewport = width => page.setViewportSize({ width, height: 850 });
  const sidebar = page.locator('#mdkit-sidebar');
  const toggle = page.locator('#mdkit-sidebar-toggle');
  const trigger = page.locator('#mdkit-sidebar-trigger');
  const dock = page.locator('.mdkit-outline-dock:not([inert])');
  const preferences = () => page.evaluate(() => {
    const { autoCollapseSidebar, autoCollapseOutline } = editor().settings;
    return [autoCollapseSidebar, autoCollapseOutline];
  });
  const settle = async () => {
    await page.waitForFunction(() => !document.getAnimations().some(a =>
      a instanceof CSSTransition && a.transitionProperty.startsWith('--mdkit-')));
  };
  const expectSidebar = async expanded => {
    await page.waitForFunction(value =>
      document.getElementById('mdkit-sidebar-toggle').getAttribute('aria-expanded') === String(value), expanded);
    await sidebar.waitFor({ state: expanded ? 'visible' : 'hidden' });
  };
  assert.deepEqual(await preferences(), [true, true]);
  await viewport(900);
  await expectSidebar(false);
  await trigger.hover();
  await page.waitForTimeout(350);
  assert.equal(await sidebar.isVisible(), false);
  await trigger.click();
  await sidebar.waitFor();
  await page.keyboard.press('Escape');
  await sidebar.waitFor({ state: 'hidden' });
  await viewport(1450);
  await expectSidebar(true);
  await settle();
  await viewport(900);
  await expectSidebar(false);
  await toggle.click();
  await expectSidebar(true);
  await viewport(1450);
  await dock.waitFor();
  await toggle.click();
  await expectSidebar(false);
  await viewport(900);
  await viewport(1450);
  await settle();
  await expectSidebar(false);
  await toggle.click();
  await expectSidebar(true);
  await page.getByRole('button', { name: '设置', exact: true }).click();
  for (const label of ['自动收起和展开左侧菜单栏', '自动收起和展开大纲']) {
    await page.getByText(label, { exact: true }).click();
  }
  assert.deepEqual(await preferences(), [false, false]);
  await viewport(900);
  await page.reload();
  await init();
  assert.deepEqual(await preferences(), [false, false]);
  await expectSidebar(true);
  await dock.waitFor();
  await page.evaluate(() => {
    editor().updateSettings({ autoResizeSidebar: false });
    editor().setSidebarManualWidth(512);
  });
  await page.waitForFunction(() => document.querySelector('#mdkit-sidebar').offsetWidth === 180);
  assert.ok((await page.locator('.mdkit-preview-canvas').boundingBox()).width > 350);
  await viewport(1550);
  await page.waitForFunction(() => document.querySelector('#mdkit-sidebar').offsetWidth === 512);
  await viewport(900);
  await page.waitForFunction(() => document.querySelector('#mdkit-sidebar').offsetWidth === 180);
  await page.getByRole('button', { name: '隐藏右侧大纲' }).click();
  await dock.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '显示右侧大纲' }).click();
  await dock.waitFor();
  await expectSidebar(true);
  await viewport(1550);
  await page.evaluate(() => {
    editor().resetSettings();
    editor().setSidebarManualWidth(288);
    // Pin the sidebar to exercise outline-only collapse at its exact threshold.
    editor().updateSettings({ contentWidth: 'full', autoCollapseSidebar: false });
  });
  await dock.waitFor();
  await settle();
  assert.deepEqual(await preferences(), [false, true]);
  const offset = await page.evaluate(() => innerWidth - document.querySelector('main').getBoundingClientRect().width);
  const resizeMain = async width => {
    await viewport(width + offset);
    await page.waitForFunction(w => document.querySelector('main').getBoundingClientRect().width === w, width);
  };
  for (const [mode, threshold] of [['wysiwyg', 1160], ['split', 1168]]) {
    await resizeMain(threshold + 40);
    await page.evaluate(mode => editor().setViewMode(mode), mode);
    await dock.waitFor();
    await resizeMain(threshold);
    await page.waitForFunction(() => document.querySelector('.mdkit-outline-dock')?.offsetWidth === 200);
    await settle();
    // Sample the exit, including the first frame that uses the new width.
    await page.evaluate(() => {
      window.samples = [];
      const sample = () => {
        const rail = document.querySelector('.mdkit-outline-dock');
        if (!rail) return;
        window.samples.push(rail.getBoundingClientRect().width);
        requestAnimationFrame(sample);
      };
      sample();
    });
    await resizeMain(threshold - 1);
    await page.locator('.mdkit-outline-dock').waitFor({ state: 'detached' });
    const samples = await page.evaluate(() => window.samples);
    assert.equal(Math.max(...samples), 200);

    // Activate as soon as the expanded workspace has been measured, while
    // automatic recovery would still be waiting for a stable window size.
    await page.evaluate(() => editor().updateSettings({ showOutline: false }));
    await page.locator('#mdkit-outline-trigger').focus();
    await resizeMain(threshold);
    await page.waitForFunction(w =>
      parseFloat(document.querySelector('main').style.getPropertyValue('--mdkit-panel-width')) * 16 === w, threshold);
    await page.keyboard.press('Enter');
    await dock.waitFor();
    await settle();
    assert.equal(await page.evaluate(() => editor().settings.showOutline), true);
  }
  const sash = page.locator('.mdkit-split-sash');
  await page.evaluate(() => editor().setSplitRatio(0.75));
  await page.waitForFunction(() => document.querySelector('.mdkit-split-sash').ariaValueNow === '69');
  await resizeMain(1570);
  await page.waitForFunction(() => document.querySelector('.mdkit-split-sash').ariaValueNow === '75');
  await sash.press('ArrowLeft');
  assert.equal(await sash.getAttribute('aria-valuenow'), '74');
  await sash.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '恢复均分' }).click();
  assert.equal(await sash.getAttribute('aria-valuenow'), '50');

  // A leading ProseMirror widget must not push the first heading away from the metadata.
  await page.evaluate(async () => {
    const { useEditorStore, diskTab, tabSelection } = await import('/src/store/useEditorStore.ts');
    const headings = Array.from({ length: 6 }, (_, i) => '#'.repeat(i + 1) + ' 标题 Heading');
    const tab = diskTab('C:/Notes/headings.md', '---\ntitle: Example\n---\n\n' + headings.join('\n\n'));
    useEditorStore.setState(tabSelection([tab], tab.id, []));
  });
  const prose = page.locator('.mdkit-split-preview-inner .ProseMirror');
  await prose.locator('h6').waitFor();
  const sizes = () => prose.evaluate(el => Array.from(el.querySelectorAll(':scope > :is(h1,h2,h3,h4,h5,h6)'),
    h => parseFloat(getComputedStyle(h).fontSize)));
  assert.deepEqual(await sizes(), [30, 24, 20, 18, 16, 15]);
  assert.equal(await prose.locator('h1').evaluate(h => getComputedStyle(h).marginTop), '8px');
  await page.evaluate(() => editor().updateSettings({ fontSize: 18 }));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.ProseMirror h1')).fontSize === '36px');
  assert.deepEqual(await sizes(), [36, 28.8, 24, 21.6, 19.2, 18]);
  assert.deepEqual(errors, []);
  console.log('Sidebar, outline, transitions, split pane controls and heading typography passed');
} finally {
  await browser?.close();
  await server.close();
}
