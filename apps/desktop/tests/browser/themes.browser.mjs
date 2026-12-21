import assert from 'node:assert/strict';
import { contrast } from './contrast.mjs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { startupSurfaces } from '../../src/themes/palette.ts';

const server = await createServer({
  cacheDir: 'node_modules/.vite-themes',
  server: { host: '127.0.0.1', port: 0, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });
  const page = await browser.newPage({ locale: 'zh-CN', colorScheme: 'light', viewport: { width: 1240, height: 840 } });
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const shot = async name => {
    if (process.env.THEME_SHOTS) await page.screenshot({
      path: join(process.env.THEME_SHOTS, name + '.png'), animations: 'disabled',
    });
  };
  const boot = async () => {
    await page.goto(server.resolvedUrls.local[0]);
    await page.locator('#mdkit-sidebar-toggle').waitFor();
    await page.evaluate(async () => {
      window.editor = (await import('/src/store/useEditorStore.ts')).useEditorStore.getState;
    });
  };
  const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem('mdkit.settings.v1')));
  const select = async (name, value) => {
    await page.getByRole('combobox', { name, exact: true }).click();
    await page.getByRole('option', { name: value, exact: true }).click();
  };
  const checkTheme = async (id, mode) => {
    const name = id === 'neutral' ? id : 'mdkit-' + id + '-default';
    await page.waitForFunction(({ name, mode }) => {
      const root = document.documentElement;
      return root.dataset.astryxTheme === name && getComputedStyle(root).colorScheme === mode;
    }, { name, mode });
  };
  await boot();
  await page.evaluate(() => editor().setActiveSettingsSection('appearance'));
  const button = name => page.getByRole('button', { name, exact: true });
  const neutral = button('Neutral');
  await neutral.waitFor();
  await checkTheme('neutral', 'light');
  await shot('neutral-light');
  await neutral.press('ArrowRight');
  await checkTheme('github', 'light');
  assert.equal((await settings())?.theme ?? 'neutral', 'neutral');
  await page.keyboard.press('Escape');
  await checkTheme('neutral', 'light');
  await neutral.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await checkTheme('solarized', 'light');
  assert.equal((await settings()).theme, 'solarized');
  await shot('solarized-light');
  await button('GitHub').click();
  await checkTheme('github', 'light');
  await shot('github-light');
  assert.equal(await page.getByText('高级外观设置').count(), 0);
  await page.emulateMedia({ colorScheme: 'dark' });
  await checkTheme('github', 'dark');
  await button('Solarized').click();
  await checkTheme('solarized', 'dark');
  await shot('solarized-dark');
  await select('语法高亮配色', 'One Dark');
  await button('Markdown').click();
  await page.getByText('原生预览', { exact: true }).click();
  await boot();
  await checkTheme('solarized', 'dark');
  assert.equal((await settings()).theme, 'solarized');
  assert.equal((await settings()).syntaxTheme, 'one');
  await page.evaluate(async () => {
    const { diskTab, tabSelection, useEditorStore } = await import('/src/store/useEditorStore.ts');
    const tab = diskTab('C:/Notes/theme.md', '# Guide\n\n~~~js\nconst name = "Kit";\n~~~\n\n~~~mermaid\nflowchart LR\nA --> B\n~~~\n\n' + 'Long text\n\n'.repeat(90));
    useEditorStore.setState(tabSelection([tab], tab.id, []));
    editor().setViewMode('split');
  });
  const source = page.locator('.mdkit-source-host .cm-content');
  const preview = page.locator('.mdkit-milkdown-host[data-native-preview] .ProseMirror');
  await preview.waitFor();
  await source.waitFor();
  const diagram = page.locator('.mdkit-mermaid-preview svg').first();
  await diagram.waitFor();
  const oldDiagram = await diagram.getAttribute('id');
  const ink = () => page.evaluate(() => ['.mdkit-source-host', '.milkdown-code-block'].map(scope => {
    const token = [...document.querySelectorAll(scope + ' .cm-line span')].find(el => el.textContent === 'const');
    return getComputedStyle(token).color;
  }));
  const before = await ink();
  assert.equal(before[0], before[1]);
  await page.evaluate(() => editor().updateSettings({ syntaxTheme: 'auto' }));
  await page.waitForFunction(() => editor().settings.syntaxTheme === 'auto');
  const after = await ink();
  assert.equal(after[0], after[1]);
  assert.notDeepEqual(before, after);
  await source.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('End');
  await page.keyboard.type(' test');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.evaluate(() => {
    window.sourceNode = document.querySelector('.mdkit-source-host .cm-content');
    window.previewNode = document.querySelector('.ProseMirror');
    window.caret = getSelection().focusOffset;
  });
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('搜索命令、文档或正文…').fill('GitHub');
  await page.getByText('颜色主题 · GitHub', { exact: true }).click();
  await checkTheme('github', 'dark');
  await page.waitForFunction(old => {
    const svg = document.querySelector('.mdkit-mermaid-preview svg');
    return svg && svg.id !== old;
  }, oldDiagram);
  assert.equal((await settings()).theme, 'github');
  assert.ok(await page.evaluate(() => sourceNode.isConnected && previewNode.isConnected));
  await shot('github-dark-split');
  await source.focus();
  assert.ok(await page.evaluate(() => getSelection().focusOffset === caret && getSelection().toString() === 't'));
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => !document.querySelector('.mdkit-source-host .cm-content').textContent.includes('Guide test'));
  // Swapping the family should not recreate the editor or reset a long document.
  const scroller = page.locator('.mdkit-source-host .cm-scroller');
  await page.evaluate(() => editor().updateSettings({ splitScrollSync: false }));
  await scroller.evaluate(el => { el.scrollTop = 500; });
  await page.waitForFunction(() => document.querySelector('.mdkit-source-host .cm-scroller').scrollTop > 400);
  const position = await scroller.evaluate(el => el.scrollTop);
  const oldTab = await page.evaluate(() => {
    const id = editor().activeTabId;
    editor().updateSettings({ theme: 'solarized' });
    return id;
  });
  await checkTheme('solarized', 'dark');
  assert.equal(await scroller.evaluate(el => el.scrollTop), position);
  await page.evaluate(() => editor().createNewTab());
  await page.waitForFunction(() => !document.querySelector('.mdkit-source-host .cm-content')?.textContent.includes('Guide'));
  await page.evaluate(() => editor().updateSettings({ colorMode: 'light', syntaxTheme: 'github', theme: 'github' }));
  await checkTheme('github', 'light');
  await page.evaluate(id => editor().selectTab(id), oldTab);
  await preview.locator('h1').filter({ hasText: 'Guide' }).waitFor();
  await page.locator('.mdkit-milkdown-host[data-theme="light"]').waitFor();
  const restored = await ink();
  assert.notDeepEqual(restored, after);

  await page.evaluate(() => editor().setActiveSettingsSection('appearance'));
  await button('恢复默认设置').click();
  await checkTheme('neutral', 'dark');
  assert.equal((await settings()).modeThemes, undefined);
  assert.equal((await settings()).nativePreview, false);
  await shot('neutral-dark');

  await page.evaluate(() => editor().setActiveView('editor'));
  await source.waitFor();
  await preview.waitFor({ state: 'hidden' });
  await page.locator('.milkdown-code-block .cm-content').first().waitFor();
  const issues = [];
  let checked = 0;
  for (const theme of ['neutral', 'github', 'solarized']) {
    for (const colorMode of ['light', 'dark']) {
      for (const syntaxTheme of ['auto', 'github', 'solarized', 'one']) {
        const samples = await page.evaluate(async patch => {
          editor().updateSettings(patch);
          await new Promise(requestAnimationFrame);
          const ctx = document.createElement('canvas').getContext('2d');
          function sample(value) {
            ctx.fillStyle = value;
            ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
          }
          return ['.mdkit-source-host', '.milkdown-code-block'].flatMap(scope => {
            const cm = document.querySelector(scope + ' .cm-editor');
            const probe = document.createElement('i');
            cm.appendChild(probe);
            const results = [];
            for (const role of ['keyword', 'string', 'comment', 'number', 'function', 'type', 'variable',
              'operator', 'constant', 'tag', 'attribute', 'property', 'punctuation']) {
              probe.style.color = 'var(--color-syntax-' + role + ')';
              probe.style.backgroundColor = scope === '.mdkit-source-host'
                ? 'var(--color-background-surface)' : 'var(--crepe-color-surface)';
              const style = getComputedStyle(probe);
              results.push({ scope, role, ink: sample(style.color), surface: sample(style.backgroundColor) });
            }
            probe.remove();
            return results;
          });
        }, { theme, colorMode, syntaxTheme });
        for (const { scope, role, ink, surface } of samples) {
          const ratio = contrast(ink, surface);
          checked++;
          if (ratio < 4.5) issues.push([theme, colorMode, syntaxTheme, scope, role, ratio.toFixed(2)].join(' '));
        }
      }
    }
  }
  assert.equal(issues.length, 0, issues.join('\n'));
  console.log(checked, 'syntax contrast combinations passed');
  await page.evaluate(() => localStorage.setItem('mdkit.settings.v1', JSON.stringify({
    colorMode: 'system', modeThemes: { light: 'github', dark: 'solarized' }, accent: 'teal',
  })));
  await boot();
  await checkTheme('solarized', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await checkTheme('solarized', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });

  // Load an older settings object, then exercise the pre-React surface for all six variants.
  await page.evaluate(() => localStorage.setItem('mdkit.settings.v1', JSON.stringify({
    theme: 'constructor', colorMode: 'bad', syntaxTheme: 'missing', nativePreview: true, fontSize: 18,
  })));
  await boot();
  await checkTheme('neutral', 'dark');
  assert.deepEqual(await page.evaluate(() => {
    const s = editor().settings;
    return [s.theme, s.syntaxTheme, s.colorMode, s.nativePreview, s.fontSize];
  }), ['neutral', 'auto', 'system', true, 18]);
  await page.route('**/src/main.tsx*', route => route.abort());
  for (const [family, pair] of Object.entries(startupSurfaces)) {
    for (const [i, colorMode] of ['light', 'dark'].entries()) {
      await page.evaluate(settings => localStorage.setItem('mdkit.settings.v1', JSON.stringify(settings)),
        { colorMode, theme: family });
      await page.reload();
      const colors = await page.locator('#startup').evaluate(el => {
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.fillStyle = getComputedStyle(el).backgroundColor;
        return [getComputedStyle(el).colorScheme, ctx.fillStyle];
      });
      assert.deepEqual(colors, [colorMode, pair[i]]);
    }
  }
  assert.deepEqual(errors, []);
  console.log('Theme settings, preview/cancel, persistence, split view, Mermaid, history and startup passed');
} finally {
  await browser?.close();
  await server.close();
}
