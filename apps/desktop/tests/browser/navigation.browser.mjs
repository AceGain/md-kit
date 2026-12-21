import assert from 'node:assert/strict';

// Use real mouse and keyboard events. Keep file locations and clipboard writes
// inside the browser fixture, independent of the developer's desktop.
export async function checkNavigation(browser, url, check) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1100, height: 720 }, colorScheme: 'light' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(6000);
  await page.goto(url);
  await page.locator('.milkdown .ordered').first().waitFor();
  await page.evaluate(async () => {
    const { useEditorStore, diskTab, tabSelection } = await import('/src/store/useEditorStore.ts');
    window.editor = useEditorStore.getState;
    // This fixture works in the file tree at a width where a document
    // normally keeps its outline and collapses the sidebar.
    window.editor().updateSettings({ autoCollapseSidebar: false });
    const tabs = ['C:/Notes/docs/a.md', 'D:/b.md', 'C:/Notes/c.md'].map(path => diskTab(path, '# Document'));
    const recentFiles = tabs.map(tab => ({ path: tab.filePath, name: tab.title, openedAt: Date.now() }));
    const files = [
      { name: 'a.md', path: tabs[0].filePath, kind: 'document' },
      { name: 'photo.png', path: 'C:/Notes/docs/photo.png', kind: 'image' },
    ];
    const tree = [{ name: 'docs', path: 'C:/Notes/docs', kind: 'folder', children: { tree: files } }];
    useEditorStore.setState({
      ...tabSelection(tabs, tabs[2].id, []),
      recentFiles, workspaces: [{ name: 'Notes', path: 'C:/Notes', tree }],
    });
    localStorage.setItem('mdkit.recent.v1', JSON.stringify(recentFiles));
    navigator.clipboard.writeText = async text => { window.copied = text; };
  });

  const menu = page.getByRole('menu');
  const item = name => menu.getByRole('menuitem', { name, exact: true });
  const dialog = page.locator('dialog[open]');
  const recent = page.locator('.mdkit-recent-file');
  const tab = page.locator('.mdkit-editor-tab');
  const row = name => page.locator('.astryx-tree-list-item').filter({ has: page.getByText(name, { exact: true }) });
  const button = name => page.getByRole('button', { name, exact: true });
  const choose = async (target, label) => {
    await target.click({ button: 'right' });
    await item(label).click();
    await menu.waitFor({ state: 'hidden' });
  };
  const cancel = async () => {
    await dialog.getByRole('button', { name: '取消' }).click();
    await dialog.waitFor({ state: 'hidden' });
  };
  const titles = () => page.evaluate(() => window.editor().tabs.map(t => t.title));
  const checkDelete = async () => {
    await recent.first().click({ button: 'right' });
    await item('从最近移除').waitFor();
    await item('删除文件').waitFor();
    // Astryx fades the popover in. Measure the final foreground and surface.
    await menu.evaluate(el => Promise.allSettled(el.closest('[popover]').getAnimations({ subtree: true })
      .filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished)));
    await check(page, '.astryx-context-menu:visible [role="menuitem"]:has-text("删除文件")');
  };

  await row('Notes').click({ button: 'right' });
  await item('从工作空间移除').waitFor();
  assert.equal(await item('删除目录').count(), 0);
  await page.keyboard.press('Escape');
  await row('Notes').click();
  await choose(row('docs'), '新建文件');
  assert.equal(await page.evaluate(() => window.editor().pendingCreateEntry.parentDir), 'C:/Notes/docs');
  await cancel();
  await row('docs').click();
  await choose(row('a.md'), '复制相对路径');
  assert.equal(await page.evaluate(() => window.copied), 'docs/a.md');
  await row('photo.png').click({ button: 'right' });
  await item('插入图片到当前文档').waitFor();
  await page.keyboard.press('Escape');
  await choose(row('a.md'), '重命名');
  assert.equal(await page.evaluate(() => window.editor().pendingRenameEntry.path), 'C:/Notes/docs/a.md');
  await cancel();

  await recent.first().hover();
  await page.getByRole('tooltip').filter({ hasText: 'C:/Notes/docs/a.md' }).waitFor();
  await checkDelete();
  await item('复制绝对路径').click();
  assert.equal(await page.evaluate(() => window.copied), 'C:/Notes/docs/a.md');
  await choose(recent.nth(1), '重命名');
  assert.equal(await page.evaluate(() => window.editor().pendingRenameEntry.workspaceRoot), null);
  await cancel();
  await recent.nth(1).hover();
  await button('b.md 更多操作').click();
  await item('从最近移除').click();
  assert.deepEqual(await titles(), ['a.md', 'b.md', 'c.md']);
  assert.deepEqual(await page.evaluate(() => window.editor().recentFiles.map(f => f.name)), ['a.md', 'c.md']);

  await tab.first().focus();
  await page.keyboard.press('Shift+F10');
  await item('关闭其他标签页').waitFor();
  assert.equal(await item('关闭左侧标签页').getAttribute('aria-disabled'), 'true');
  await page.keyboard.press('Escape');
  await choose(tab.first(), '复制绝对路径');
  assert.equal(await page.evaluate(() => window.copied), 'C:/Notes/docs/a.md');
  assert.equal(await tab.locator('.mdkit-tab-title').count(), 3);
  assert.equal(await page.locator('.mdkit-editor-tab[data-selected]').innerText(), 'c.md');
  await page.evaluate(() => {
    const state = window.editor();
    for (const tab of state.tabs) state.updateTabContent(tab.id, '# Edited ' + tab.title, tab.revision);
    state.updateSettings({ integratedTitleBar: true, colorMode: 'dark' });
  });
  const first = page.locator('.mdkit-titlebar .mdkit-editor-tab').first();
  await choose(first, '关闭其他标签页');
  assert.match(await dialog.innerText(), /b\.md.*c\.md/);
  assert.doesNotMatch(await dialog.innerText(), /a\.md/);
  await cancel();
  assert.deepEqual(await titles(), ['a.md', 'b.md', 'c.md']);
  await choose(first, '关闭右侧标签页');
  await dialog.getByRole('button', { name: '全部不保存' }).click();
  assert.deepEqual(await titles(), ['a.md']);
  await checkDelete();
  await item('删除文件').click();
  await dialog.getByText('有未保存的文档').waitFor();
  await cancel();

  await page.evaluate(() => window.editor().setActiveSettingsSection('workspace'));
  await page.getByText('在侧边栏显示「最近」', { exact: true }).click();
  await button('返回编辑器').click();
  await recent.first().waitFor({ state: 'hidden' });
  await row('a.md').waitFor();
  await page.reload();
  await button('设置').waitFor();
  assert.equal(await recent.count(), 0);
  await button('设置').click();
  await button('文件与工作区').click();
  await page.getByText('在侧边栏显示「最近」', { exact: true }).click();
  await button('返回编辑器').click();
  await recent.first().waitFor();
  assert.deepEqual(await recent.allInnerTexts(), ['a.md', 'c.md']);
  await page.close();
  assert.deepEqual(errors, []);
  console.log('Recent files, workspace and tab menus passed');
}
