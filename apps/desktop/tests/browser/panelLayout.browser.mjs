import assert from 'node:assert/strict';
import { githubLight } from '@astryxdesign/core/theme/syntax';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { SIDEBAR_MIN_WIDTH } from '../../src/lib/outlineLayout.ts';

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
  const search = page.locator('.mdkit-titlebar-search');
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
  // Wait beyond the restore debounce, including cases where a panel must
  // stay closed. The window has 16px of outer padding and an 8px sash.
  const resize = async (width, left, right) => {
    await viewport(width);
    await page.waitForFunction(([left, right]) =>
      document.querySelector('#mdkit-sidebar-toggle').ariaExpanded === String(left)
        && !!document.querySelector('.mdkit-outline-dock:not([inert])') === right,
    [left, right]);
    await page.waitForTimeout(180);
    await settle();
    assert.equal(await toggle.getAttribute('aria-expanded'), String(left), 'sidebar at ' + width);
    assert.equal(await dock.isVisible(), right, 'outline at ' + width);
  };
  const previewWidth = () => page.locator('.mdkit-preview-canvas').evaluate(el => el.offsetWidth);
  const sidebarThreshold = 16 + 860 + 200 + 8 + SIDEBAR_MIN_WIDTH;
  await resize(1320, true, true);
  for (const panel of [sidebar, page.locator('.mdkit-main-panel')]) {
    assert.equal(await panel.evaluate(el => getComputedStyle(el).borderRadius), '8px');
  }
  assert.equal(await sidebar.evaluate(el => el.offsetWidth), 236);
  assert.equal(await previewWidth(), 708);
  const leftSash = page.locator('.mdkit-resize-sash');
  const handle = await leftSash.boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 60);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 70, handle.y + 60, { steps: 4 });
  await page.mouse.up();
  await resize(1320, true, false);
  assert.equal(await page.evaluate(() => editor().sidebarManualWidth), 306);
  await resize(1450, true, true);
  assert.equal(await sidebar.evaluate(el => el.offsetWidth), 306);
  assert.ok(await search.locator('kbd').first().isVisible());
  await leftSash.dblclick();
  await page.waitForFunction(() => editor().sidebarManualWidth === null);
  await resize(sidebarThreshold, true, true);
  assert.equal(await sidebar.evaluate(el => el.offsetWidth), SIDEBAR_MIN_WIDTH);
  assert.equal(await search.textContent(), '命令 / 搜索');
  const workspace = sidebar.getByRole('button', { name: '工作空间', exact: true });
  await workspace.hover();
  assert.ok(await workspace.evaluate(el => el.firstElementChild.scrollWidth <= el.firstElementChild.clientWidth));
  const empty = sidebar.getByText('尚未添加工作空间目录', { exact: true });
  assert.equal(await empty.evaluate(el => getComputedStyle(el).textAlign), 'center');
  await resize(sidebarThreshold - 1, false, true);
  await resize(sidebarThreshold + 23, false, true);
  await resize(sidebarThreshold + 24, true, true);
  await resize(1200, false, true);
  assert.equal(await previewWidth(), 708);
  await resize(1076, false, true);
  await resize(1075, false, false);
  await resize(1099, false, false);
  await page.evaluate(() => {
    const toggle = document.getElementById('mdkit-sidebar-toggle');
    window.sidebarStates = [];
    window.sidebarObserver = new MutationObserver(() => window.sidebarStates.push(toggle.ariaExpanded));
    window.sidebarObserver.observe(toggle, { attributes: true, attributeFilter: ['aria-expanded'] });
  });
  await resize(1100, false, true);
  assert.deepEqual(await page.evaluate(() => {
    window.sidebarObserver.disconnect();
    return window.sidebarStates;
  }), []);
  await resize(sidebarThreshold - 200, false, true);
  await page.locator('#mdkit-outline-trigger').click();
  await expectSidebar(true);
  await dock.waitFor({ state: 'hidden' });
  await page.locator('#mdkit-outline-trigger').click();
  await expectSidebar(false);
  await dock.waitFor();
  await page.evaluate(() => editor().updateSettings({ autoResizeSidebar: false }));
  await page.evaluate(() => editor().setSidebarManualWidth(512));
  for (const width of [1650, 1300, 1260, 1230, 1100, 1060]) {
    await resize(width, width === 1650, width !== 1060);
  }
  await resize(1650, true, true);
  assert.equal(await sidebar.evaluate(el => el.offsetWidth), 512);
  await page.evaluate(() => editor().updateSettings({ autoResizeSidebar: true }));
  await resize(1200, false, true);
  await page.keyboard.press('Control+,');
  await expectSidebar(true);
  await dock.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '返回编辑器' }).click();
  await expectSidebar(false);
  await dock.waitFor();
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
  await page.getByRole('button', { name: '界面布局', exact: true }).click();
  for (const label of ['自动收起和展开左侧菜单栏', '自动收起和展开大纲']) {
    await page.getByText(label, { exact: true }).click();
  }
  assert.deepEqual(await preferences(), [false, false]);
  // Restore a width saved before the minimum increased, at the desktop's minimum window size.
  await viewport(936);
  await page.evaluate(() => localStorage.setItem('mdkit.sidebarManualWidth.v1', '180'));
  await page.reload();
  await init();
  assert.deepEqual(await preferences(), [false, false]);
  assert.equal(await page.evaluate(() => editor().sidebarManualWidth), SIDEBAR_MIN_WIDTH);
  await expectSidebar(true);
  await dock.waitFor();
  await page.evaluate(() => {
    editor().updateSettings({ autoResizeSidebar: false });
    editor().setSidebarManualWidth(512);
  });
  await page.waitForFunction(min => document.querySelector('#mdkit-sidebar').offsetWidth === min, SIDEBAR_MIN_WIDTH);
  assert.ok((await page.locator('.mdkit-preview-canvas').boundingBox()).width > 350);
  await viewport(1550);
  await page.waitForFunction(() => document.querySelector('#mdkit-sidebar').offsetWidth === 512);
  await viewport(900);
  await page.waitForFunction(min => document.querySelector('#mdkit-sidebar').offsetWidth === min, SIDEBAR_MIN_WIDTH);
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

  // Both panes share the document, but only the preview follows the Frame
  // theme switch. Measure the first rendered text relative to the quote bar.
  const markdown = '# Guide\n\n> Note with `tokens.json`\n\n[Docs](./docs.md)\n\n- Item\n\n| A | B |\n| --- | --- |\n| 1 | 2 |';
  await page.evaluate(async content => {
    const { useEditorStore, diskTab, tabSelection } = await import('/src/store/useEditorStore.ts');
    editor().resetSettings();
    editor().updateSettings({ colorMode: 'light' });
    const tab = diskTab('C:/Notes/theme.md', content);
    useEditorStore.setState(tabSelection([tab], tab.id, []));
  }, markdown);
  const quote = prose.locator('blockquote');
  const indent = () => quote.evaluate(el =>
    el.querySelector('p').getBoundingClientRect().left - el.getBoundingClientRect().left);
  await quote.waitFor();
  assert.equal(await indent(), 16);
  assert.equal(await page.evaluate(() => editor().settings.nativePreview), false);
  const heading = prose.locator('h1');
  const font = () => heading.evaluate(h => getComputedStyle(h).fontFamily);
  const originalFont = await font();
  const colors = () => page.locator('.mdkit-source-host .cm-content').evaluate(el => {
    const tokens = [...el.querySelectorAll('span')];
    const ctx = document.createElement('canvas').getContext('2d');
    return ['Guide', 'Docs', './docs.md', 'tokens.json', '|', 'Note with', '-'].map(text => {
      ctx.fillStyle = getComputedStyle(tokens.find(node => node.textContent.trim() === text)).color;
      return ctx.fillStyle;
    });
  });
  const light = await colors();
  const palette = githubLight.tokens;
  assert.deepEqual(light, [palette.constant, palette.constant, palette.string, palette.constant,
    palette.punctuation, palette.tag, palette.type]);
  await page.evaluate(() => editor().setActiveSettingsSection('markdown'));
  const nativePreview = page.getByRole('switch', { name: '原生预览' });
  assert.equal(await nativePreview.isChecked(), false);
  await page.getByText('原生预览', { exact: true }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('mdkit.settings.v1')).nativePreview === true);
  await page.evaluate(() => editor().setActiveView('editor'));
  await quote.waitFor();
  assert.notEqual(await font(), originalFont);
  assert.equal(await indent(), 16);
  assert.deepEqual(await colors(), light);
  const inline = () => quote.locator('code').evaluate(node => getComputedStyle(node).color);
  const lightCode = await inline();
  await page.evaluate(() => editor().updateSettings({ colorMode: 'dark' }));
  await page.locator('.mdkit-milkdown-host[data-theme="dark"]').waitFor();
  assert.notEqual(await inline(), lightCode);
  assert.notDeepEqual(await colors(), light);
  await page.evaluate(() => editor().resetSettings());
  await page.locator('.mdkit-milkdown-host:not([data-native-preview])').waitFor();
  assert.equal(await font(), originalFont);
  assert.equal(await page.evaluate(() => editor().tabs.at(-1).content), markdown);

  // A sudden resize can wrap a long preview twice while the sidebar slides.
  await page.evaluate(async () => {
    const { useEditorStore, diskTab, tabSelection } = await import('/src/store/useEditorStore.ts');
    editor().resetSettings();
    editor().setViewMode('wysiwyg');
    const content = Array.from({ length: 70 }, (_, i) =>
      '## Section ' + i + '\n\n' + 'Some long text including useful words. '.repeat(16)).join('\n\n');
    const tab = diskTab('C:/Notes/stability.md', content);
    useEditorStore.setState(tabSelection([tab], tab.id, []));
  });
  await resize(1450, true, true);
  const preview = page.locator('.mdkit-editor-scroll .ProseMirror');
  const mark = preview.locator('h2').nth(40);
  await mark.waitFor();
  await preview.focus();
  await mark.evaluate(el => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(150);
  const position = () => mark.evaluate(el =>
    el.getBoundingClientRect().top - el.closest('.mdkit-editor-scroll').getBoundingClientRect().top);
  const original = await position();
  for (const width of [920, 1450, 910, 1450]) {
    await resize(width, width === 1450, width === 1450);
    assert.ok(Math.abs(await position() - original) < 2, 'reading position at ' + width);
    assert.ok(await preview.evaluate(el => document.activeElement === el));
  }

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => editor().setViewMode('source'));
  await resize(1200, false, true);
  await resize(900, false, false);
  await page.locator('#mdkit-outline-trigger').hover();
  await page.locator('#mdkit-floating-outline').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#mdkit-floating-outline').waitFor({ state: 'hidden' });
  await page.mouse.move(0, 0);
  for (const width of [1400, 1000, 1275, 1260, 1400]) await viewport(width);
  await resize(1200, false, true);
  assert.equal(await page.evaluate(() => document.getAnimations().some(a =>
    a instanceof CSSTransition && a.transitionProperty.startsWith('--mdkit-'))), false);

  // Empty workspaces and heading-free documents use the space for navigation.
  await page.evaluate(async () => {
    const { useEditorStore, tabSelection } = await import('/src/store/useEditorStore.ts');
    useEditorStore.setState(tabSelection([], null, []));
  });
  await resize(900, true, false);
  await page.evaluate(async () => {
    const { useEditorStore, diskTab, tabSelection } = await import('/src/store/useEditorStore.ts');
    const tab = diskTab('C:/Notes/text.md', 'Plain text');
    useEditorStore.setState(tabSelection([tab], tab.id, []));
  });
  await resize(1200, true, false);
  const replaceText = content => page.evaluate(text => {
    const tab = editor().tabs[0];
    editor().updateTabContent(tab.id, text, tab.revision);
  }, content);
  await replaceText('# Newly typed heading');
  await resize(1200, true, false);
  await page.locator('#mdkit-outline-trigger').click();
  await resize(1200, false, true);
  await replaceText('Plain text');
  await resize(1200, false, true);
  assert.deepEqual(errors, []);
  console.log('Sidebar, outline, transitions, split pane controls and heading typography passed');
} finally {
  await browser?.close();
  await server.close();
}
