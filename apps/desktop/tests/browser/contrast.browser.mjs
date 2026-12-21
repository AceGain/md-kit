import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { contrast } from './contrast.mjs';
import { checkMermaidRaces } from './mermaidRaces.mjs';
import { checkDiagramThemes } from './mermaidScreenshots.mjs';
import { checkNavigation } from './navigation.browser.mjs';

const require = createRequire(import.meta.url);
const shots = process.env.CONTRAST_SCREENSHOTS;
const failures = new Set();
let checks = 0;

// axe checks regular text. Also probe icons, list markers and editor overlays
// directly, including inherited opacity and translucent backgrounds.
async function check(page, selector, property = 'color', minimum = 4.5, pseudo = null) {
  const target = page.locator(selector).first();
  await target.waitFor({ state: 'visible' });
  const [ink, surface] = await target.evaluate((element, { property, pseudo }) => {
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.canvas.width = ctx.canvas.height = 1;
    function paint(color) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
    }
    function pixel() {
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    }
    function render(withInk) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.globalCompositeOperation = 'source-over';
      const style = getComputedStyle(element, pseudo);
      if (withInk) {
        if (!CSS.supports('color', style[property])) throw Error('Missing paint: ' + property);
        if (property === 'outlineColor' && style.outlineStyle === 'none') throw Error('Missing focus indicator');
        if (pseudo) ctx.globalAlpha = Number(style.opacity);
        paint(style[property]);
        ctx.globalAlpha = 1;
      }
      for (let node = element; node; node = node.parentElement) {
        const css = getComputedStyle(node);
        ctx.globalCompositeOperation = 'destination-over';
        // Flowchart text overlays an SVG sibling. Fixed canvases use a solid
        // gradient in the center and a separate background in the margins.
        if (node.matches('g.node')) paint(getComputedStyle(node.querySelector('rect')).fill);
        if (node.matches('.mdkit-editor-scroll, .mdkit-source-single-stage .cm-scroller') &&
            css.backgroundImage.startsWith('linear-gradient')) {
          paint(getComputedStyle(node.closest('.mdkit-main-panel')).backgroundColor);
        }
        if (node !== element || property !== 'backgroundColor' || pseudo) paint(css.backgroundColor);
        if (css.opacity !== '1') {
          ctx.globalCompositeOperation = 'destination-in';
          ctx.globalAlpha = Number(css.opacity);
          paint('black');
          ctx.globalAlpha = 1;
        }
      }
      return pixel();
    }
    return [render(true), render(false)];
  }, { property, pseudo });
  assert.equal(surface[3], 255, 'Missing opaque background for ' + selector);
  const ratio = contrast(ink, surface);
  checks++;
  if (ratio < minimum) failures.add(`${selector} ${property}: ${ratio.toFixed(2)} < ${minimum} (${ink} / ${surface})`);
}

async function audit(page, label) {
  await page.evaluate(async () => {
    const animations = document.getAnimations().filter(a => a.effect.getTiming().iterations !== Infinity);
    await Promise.allSettled(animations.map(a => a.finished));
  });
  const result = await page.evaluate(async () => {
    const report = await window.axe.run({ runOnly: ['color-contrast'] });
    return {
      passed: report.passes.flatMap(rule => rule.nodes).length,
      manual: report.incomplete.flatMap(rule => rule.nodes).length,
      issues: report.violations.flatMap(rule => rule.nodes.map(node => node.target + ' ' + node.failureSummary)),
    };
  });
  result.issues.forEach(issue => failures.add(label + ' ' + issue));
  checks += result.passed;
  console.log(label, result.passed, 'text checks,', result.manual, 'manual review');
  if (shots) await page.screenshot({ path: join(shots, label + '.png') });
}

// Browser previews normally use the gradient. Simulate the native handshake
// to check the actual paint applied over Mica without needing a Windows host.
async function checkBackdrop(page, mode) {
  const shell = page.locator('.mdkit-shell');
  const sample = () => shell.evaluate(el => {
    const ctx = document.createElement('canvas').getContext('2d');
    const style = getComputedStyle(el);
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    return {
      rgba: [...ctx.getImageData(0, 0, 1, 1).data],
      gradient: style.backgroundImage !== 'none',
      panels: [...el.querySelectorAll('.mdkit-sidebar-panel, .mdkit-main-panel, .mdkit-outline-panel')]
        .map(panel => getComputedStyle(panel).backgroundColor),
    };
  });
  const fallback = await sample();
  assert.ok(fallback.gradient && fallback.rgba[3] === 255);
  await page.evaluate(() => document.documentElement.toggleAttribute('data-mdkit-mica', true));
  const native = await sample();
  assert.deepEqual(native.rgba, mode === 'dark' ? [255, 255, 255, 13] : [0, 0, 0, 0]);
  assert.equal(native.gradient, false);
  assert.deepEqual(native.panels, fallback.panels);
  await page.emulateMedia({ colorScheme: mode, forcedColors: 'active' });
  assert.equal((await sample()).rgba[3], 255);
  await page.evaluate(() => document.documentElement.removeAttribute('data-mdkit-mica'));
  await page.emulateMedia({ colorScheme: mode, forcedColors: 'none' });
  assert.deepEqual(await sample(), fallback);
}

async function run(browser, url, mode, family) {
  const label = family + '-' + mode;
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1600, height: 960 }, colorScheme: mode });
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => failures.add(error.message));
  await page.addInitScript(theme => localStorage.setItem('mdkit.settings.v1', JSON.stringify({ theme, showWelcomeOnStartup: true })), family);
  await page.goto(url);
  await page.locator('.milkdown-list-item-block .ordered').first().waitFor();
  await checkBackdrop(page, mode);
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  await page.evaluate(async () => {
    const { useEditorStore } = await import('/src/store/useEditorStore.ts');
    window.editor = useEditorStore.getState;
  });
  await check(page, '.mdkit-sidebar-panel .astryx-text');
  await check(page, '.mdkit-statusbar .astryx-text');
  await check(page, '.mdkit-outline-inner a');
  await check(page, '.mdkit-property-name .astryx-text');
  await check(page, '.mdkit-editor-tab .mdkit-tab-title');
  await check(page, '.mdkit-tab-close svg', 'stroke', 3);
  await check(page, '.milkdown .katex');
  await check(page, '.milkdown .ordered');
  if (shots) {
    const ordered = page.locator('.milkdown .ordered').first();
    await ordered.scrollIntoViewIfNeeded();
    await page.locator('.milkdown-code-block .cm-editor').last().waitFor();
    await ordered.locator('xpath=ancestor::ol[1]').screenshot({ path: join(shots, mode + '-ordered.png') });
    await page.locator('.mdkit-editor-scroll').evaluate(el => el.scrollTop = 0);
  }
  for (const state of ['checked', 'unchecked']) {
    const icon = '.milkdown .label.' + state + ' svg';
    for (const hover of [false, true]) {
      if (hover) await page.locator(icon).first().hover();
      if (state === 'checked') {
        await check(page, icon, 'backgroundColor', 3);
        await check(page, icon + ' path', 'stroke', 3);
      } else {
        await check(page, icon, 'borderTopColor', 3);
      }
    }
  }
  await audit(page, label + '-welcome');
  await page.mouse.move(0, 0);
  if (shots) {
    await page.locator('.milkdown .checked').first().locator('xpath=ancestor::ul[1]').screenshot({
      path: join(shots, mode + '-tasks.png'),
    });
  }
  await page.locator('.milkdown-table-block td').first().hover();
  await check(page, '.milkdown-table-block .cell-handle[data-show=true] svg', 'fill', 3);

  const author = page.getByRole('button', { name: '编辑「author」' });
  await author.click();
  const properties = page.getByRole('dialog', { name: '编辑属性' });
  const value = properties.getByRole('textbox', { name: '属性值' });
  await value.fill('New author');
  await audit(page, label + '-properties');
  await check(page, 'dialog[open] .astryx-text-input input');
  await check(page, 'dialog[open] .astryx-button:has-text("应用")');
  // A real Enter press also exercises the browser's default button activation
  // after the dialog restores focus to its opener.
  await value.press('Enter');
  assert.equal(await properties.isVisible(), false, 'Enter reopened the property editor');
  await author.getByText('New author').waitFor();
  await author.press('Enter');
  await properties.getByRole('textbox', { name: '属性名称' }).press('Enter');
  assert.equal(await properties.isVisible(), false, 'Enter on the name reopened the property editor');

  const fixture = [
    '# Contrast', '', '- Bullet', '', '> Quote', '', '~~~typescript',
    'const total = 42; // comment', 'console.log("test", total)', '~~~', '',
    '~~~mermaid', 'flowchart LR', 'A --> B', 'A --> C', '~~~',
  ].join('\n');
  await page.evaluate(content => {
    const state = window.editor();
    const tab = state.tabs.find(t => t.id === state.activeTabId);
    state.updateTabContent(tab.id, content, tab.revision);
  }, fixture);
  await check(page, '.milkdown .bullet svg', 'fill', 3);
  await check(page, '.milkdown blockquote', 'backgroundColor', 3, '::before');
  await checkDiagramThemes(page, mode, check, shots);
  for (const view of ['wysiwyg', 'split', 'source']) {
    await page.evaluate(view => window.editor().setViewMode(view), view);
    if (view !== 'source') {
      await check(page, '.milkdown-code-block .copy-button');
      await check(page, '.milkdown-code-block .language-button .expand-icon svg', 'stroke', 3);
      await check(page, '.milkdown-code-block .cm-lineNumbers .cm-gutterElement:visible:text-is("2")');
      await page.locator('.milkdown-code-block .cm-line').first().click();
      await check(page, '.milkdown-code-block .cm-focused .cm-lineNumbers .cm-activeLineGutter');
      await check(page, '.milkdown-code-block .cm-line span');
      const language = page.locator('.milkdown-code-block .language-button').first();
      await page.keyboard.press('Tab');
      await language.focus();
      await check(page, '.language-button:focus-visible', 'outlineColor', 3);
      await language.click();
      await check(page, '.milkdown-code-block .search-input', 'color', 4.5, '::placeholder');
      await language.click();
    }
    if (view !== 'wysiwyg') {
      await page.locator('.mdkit-source-host .cm-line').first().click();
      await check(page, '.mdkit-source-host .cm-focused .cm-lineNumbers .cm-activeLineGutter');
      await check(page, '.mdkit-source-host .cm-line span');
    }
    await audit(page, label + '-' + view);
  }
  for (const section of ['appearance', 'layout', 'editor', 'markdown', 'workspace', 'shortcuts', 'ai', 'updates']) {
    await page.evaluate(section => window.editor().setActiveSettingsSection(section), section);
    await page.getByPlaceholder('搜索设置…').waitFor();
    if (section === 'appearance') {
      await check(page, '.astryx-text-input input', 'color', 4.5, '::placeholder');
      await check(page, '.astryx-selector', 'borderTopColor', 3);
    }
    if (section === 'layout') {
      for (const state of [':not([data-checked])', '[data-checked]']) {
        const track = '.astryx-switch:visible' + state;
        await check(page, track, 'backgroundColor', 3);
        await check(page, track + ' .astryx-switch-thumb', 'backgroundColor', 3);
      }
    }
    await audit(page, label + '-' + section);
  }
  await page.evaluate(() => {
    window.editor().setActiveView('editor');
    window.editor().setSearchOpen(true);
  });
  await page.getByPlaceholder('输入关键字搜索 Markdown 内容…').waitFor();
  await audit(page, label + '-search');
  await check(page, 'input[placeholder="输入关键字搜索 Markdown 内容…"]', 'color', 4.5, '::placeholder');
  await page.keyboard.press('Escape');
  await page.getByPlaceholder('输入关键字搜索 Markdown 内容…').waitFor({ state: 'hidden' });
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('搜索命令、文档或正文…').waitFor();
  await audit(page, label + '-commands');
  await check(page, 'input[placeholder="搜索命令、文档或正文…"]', 'color', 4.5, '::placeholder');
  await page.close();
}

const server = await createServer({
  cacheDir: 'node_modules/.vite-contrast',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH }
    : { channel: 'chrome' });
  const url = server.resolvedUrls.local[0];
  await checkNavigation(browser, url, check);
  await checkMermaidRaces(browser, url);
  for (const family of ['github', 'solarized', 'neutral']) {
    for (const mode of ['light', 'dark']) await run(browser, url, mode, family);
  }
  assert.equal(failures.size, 0, [...failures].join('\n'));
  console.log(checks, 'contrast checks passed');
} finally {
  await browser?.close();
  await server.close();
}
