import assert from 'node:assert/strict';

// Hold a real Mermaid call open while Milkdown edits the same mounted fence.
// The second diagram acts as a completion signal even if the first is removed.
export async function checkMermaidRaces(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, colorScheme: 'light' });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const moduleRequest = page.waitForRequest(/\/mermaid\.js(\?|$)/);
  await page.goto(url);
  await page.locator('.milkdown .ordered').first().waitFor();
  await page.evaluate(async () => {
    const { useEditorStore } = await import('/src/store/useEditorStore.ts');
    window.editor = useEditorStore.getState;
    window.write = (first, second, language = 'mermaid') => {
      const fence = (lang, label) => ['~~~' + lang, label && 'flowchart LR\nA --> ' + label, '~~~'].join('\n');
      const content = [first === null ? 'Removed' : fence(language, first), fence('mermaid', second)].join('\n\n');
      const state = window.editor();
      const tab = state.tabs.find(t => t.id === state.activeTabId);
      state.updateTabContent(tab.id, content, tab.revision);
    };
    window.write('SAME', 'SAME');
  });
  const labels = page.locator('.mdkit-mermaid-preview .nodeLabel p');
  const hasLabel = text => labels.filter({ hasText: text }).first();
  await page.waitForFunction(() => document.querySelectorAll('.mdkit-mermaid-preview > svg').length === 2);
  assert.deepEqual(await labels.allTextContents(), ['A', 'SAME', 'A', 'SAME']);
  await page.evaluate(async moduleUrl => {
    const { default: mermaid } = await import(moduleUrl);
    const render = mermaid.render;
    window.seen = [];
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.matches('.mdkit-mermaid-error')) window.seen.push(node.textContent);
        const texts = node.querySelectorAll('.mdkit-mermaid-preview .nodeLabel p');
        for (const text of texts) window.seen.push(text.textContent);
      }
    }).observe(document.querySelector('.milkdown'), { subtree: true, childList: true });
    mermaid.render = async (id, source, ...args) => {
      if (source.includes('OBSOLETE') || source.includes('RESUME')) {
        const theme = mermaid.mermaidAPI.getSiteConfig().theme;
        const fail = await new Promise(resolve => { window.release = resolve; });
        window.release = null;
        if (mermaid.mermaidAPI.getSiteConfig().theme !== theme) window.seen.push('theme changed during render');
        if (fail) throw new Error('OBSOLETE render failed');
      }
      return render(id, source, ...args);
    };
  }, (await moduleRequest).url());

  for (const action of ['theme', 'error', 'clear', 'language', 'delete']) {
    await page.evaluate(() => window.write('OBSOLETE', 'SAME'));
    await page.waitForFunction(() => !!window.release);
    if (action === 'theme') {
      for (const colorMode of ['dark', 'light', 'dark']) {
        await page.evaluate(colorMode => window.editor().updateSettings({ colorMode }), colorMode);
        await page.locator('.mdkit-milkdown-host[data-theme=' + colorMode + ']').waitFor();
      }
    }
    const sentinel = 'DONE' + action;
    await page.evaluate(({ action, sentinel }) => {
      const first = action === 'clear' ? '' : action === 'delete' ? null : 'LATEST';
      window.write(first, sentinel, action === 'language' ? 'text' : 'mermaid');
    }, { action, sentinel });
    await page.waitForFunction(label => [...document.querySelectorAll('.milkdown-code-block .cm-content')]
      .some(el => el.textContent.includes(label)), sentinel);
    await page.evaluate(fail => window.release(fail), action === 'error');
    await hasLabel(sentinel).waitFor();
    const keepsDiagram = action === 'theme' || action === 'error';
    if (keepsDiagram) await hasLabel('LATEST').waitFor();
    if (action === 'clear') await page.locator('.mdkit-mermaid-empty').waitFor();
    if (action === 'language') assert.equal(await page.locator('.milkdown-code-block').first().locator('.preview').count(), 0);
    const expected = keepsDiagram ? ['A', 'LATEST', 'A', sentinel] : ['A', sentinel];
    assert.deepEqual(await labels.allTextContents(), expected, action);
    const seen = await page.evaluate(() => window.seen);
    assert.ok(seen.includes(sentinel), 'Missing preview mutation for ' + action);
    assert.deepEqual(seen.filter(s => /OBSOLETE|theme changed/.test(s)), [], action);
  }

  // A session detached during a render must resume the pending diagram in
  // the new theme, including when there was no SVG mounted at detach time.
  await page.evaluate(() => window.write('RESUME', 'SAME'));
  await page.waitForFunction(() => !!window.release);
  const original = await page.evaluate(() => {
    const tab = window.editor().activeTabId;
    window.editor().createNewTab();
    return tab;
  });
  await page.locator('.mdkit-property-row').first().waitFor();
  await page.evaluate(() => {
    window.editor().updateSettings({ colorMode: 'light' });
    window.write('OTHER', 'TAB');
  });
  await page.locator('.mdkit-milkdown-host[data-theme=light]').waitFor();
  await page.evaluate(() => window.release());
  await hasLabel('TAB').waitFor();
  assert.deepEqual(await labels.allTextContents(), ['A', 'OTHER', 'A', 'TAB']);
  await page.evaluate(id => window.editor().selectTab(id), original);
  await page.waitForFunction(() => !!window.release);
  await page.evaluate(() => window.release());
  await hasLabel('RESUME').waitFor();
  await hasLabel('SAME').waitFor();
  assert.deepEqual(await labels.allTextContents(), ['A', 'RESUME', 'A', 'SAME']);
  await page.close();
  assert.deepEqual(errors, []);
  console.log('Mermaid preview races passed');
}
