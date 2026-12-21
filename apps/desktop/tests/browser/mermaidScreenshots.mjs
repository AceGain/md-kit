import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

// Chromium can round composited SVG borders up or down by one RGB level.
// Only normalize those differences at an existing edge in both images.
function normalizeEdges(a, b, width) {
  const offsets = [];
  const delta = (x, i, y, j) => Math.max(Math.abs(x[i] - y[j]),
    Math.abs(x[i + 1] - y[j + 1]), Math.abs(x[i + 2] - y[j + 2]));
  const stride = width * 4;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i + 3] !== b[i + 3] || delta(a, i, b, i) !== 1) continue;
    const neighbors = [i - stride, i + stride];
    if (i % stride !== 0) neighbors.push(i - 4);
    if ((i + 4) % stride !== 0) neighbors.push(i + 4);
    if (neighbors.some(j => j >= 0 && j < a.length && delta(a, i, a, j) > 1 && delta(b, i, b, j) > 1)) {
      offsets.push(i);
    }
  }
  for (const i of offsets) b.set(a.subarray(i, i + 3), i);
  return offsets;
}

// Pad mismatched dimensions only to produce a usable failure image.
export function compareDiagrams(before, after) {
  const a = PNG.sync.read(before);
  const b = PNG.sync.read(after);
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  function pixels(image) {
    if (image.width === width && image.height === height) return image.data;
    const padded = new PNG({ width, height });
    PNG.bitblt(image, padded, 0, 0, image.width, image.height, 0, 0);
    return padded.data;
  }
  const diff = new PNG({ width, height });
  const resized = a.width !== b.width || a.height !== b.height;
  const rounded = resized ? [] : normalizeEdges(a.data, b.data, width);
  const changed = pixelmatch(pixels(a), pixels(b), diff.data, width, height, { threshold: 0 });
  for (const i of rounded) diff.data.set([255, 255, 0, 255], i);
  return { changed, resized, rounded: rounded.length, diff };
}

const selector = '.mdkit-mermaid-preview > svg';

async function diagramState(page) {
  return page.evaluate(selector => {
    const svg = document.querySelector(selector);
    const bounds = svg?.getBoundingClientRect();
    const colors = (query, property) =>
      Array.from(svg?.querySelectorAll(query) ?? [], element => getComputedStyle(element)[property]);
    return {
      theme: document.querySelector('.mdkit-milkdown-host')?.dataset.theme,
      id: svg?.id,
      bounds: bounds?.toJSON(),
      fonts: document.fonts.status,
      viewBox: svg?.getAttribute('viewBox'),
      labels: Array.from(svg?.querySelectorAll('.nodeLabel p') ?? [], el => el.textContent),
      fill: colors('.node > rect', 'fill'),
      text: colors('.nodeLabel p', 'color'),
      stroke: colors('.flowchart-link', 'stroke'),
      error: document.querySelector('.mdkit-mermaid-error')?.textContent,
    };
  }, selector);
}

export async function checkDiagramThemes(page, mode, check, shots) {
  const diagram = page.locator(selector).first();
  const states = {};
  const images = {};
  const options = { animations: 'disabled', scale: 'css' };
  let comparison;
  let stage;

  async function capture(name, theme, previous) {
    stage = name;
    if (previous) await page.evaluate(colorMode => window.editor().updateSettings({ colorMode }), theme);
    await page.waitForFunction(({ selector, theme, previous }) => {
      const svg = document.querySelector(selector);
      return svg?.id && svg.id !== previous && svg.closest('.mdkit-milkdown-host')?.dataset.theme === theme &&
        svg.querySelector('.nodeLabel p') && !!svg.querySelector('.flowchart-link');
    }, { selector, previous, theme });
    await page.waitForFunction(() => document.fonts.status === 'loaded' &&
      !document.getAnimations().some(a => a.playState === 'running' && a.effect.getTiming().iterations !== Infinity));
    // Locator screenshots also wait for stable geometry over consecutive frames.
    images[name] = await diagram.screenshot(options);
    const state = await diagramState(page);
    states[name] = state;
    assert.ok(state.id && state.id !== previous, 'Missing updated Mermaid SVG');
    assert.equal(state.theme, theme);
    assert.deepEqual(state.labels, ['A', 'B', 'C']);
    assert.equal(state.fill.length, 3);
    assert.equal(state.stroke.length, 2);
    // Check the SVG itself. An old light diagram on a dark page can still
    // have excellent contrast between its own labels and node backgrounds.
    for (const role of ['fill', 'text', 'stroke']) {
      const expectLight = role === 'fill' ? theme === 'light' : theme === 'dark';
      for (const color of state[role]) {
        const rgb = color.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
        assert.ok(rgb, 'Expected opaque Mermaid ' + role + ' color, got ' + color);
        const bright = rgb.slice(1).reduce((sum, c) => sum + Number(c), 0) > 3 * 127;
        assert.equal(bright, expectLight, 'Incorrect Mermaid ' + role + ' in ' + theme + ' theme');
      }
    }
    await check(page, '.mdkit-mermaid-preview .nodeLabel p');
    await check(page, '.mdkit-mermaid-preview .flowchart-link', 'stroke', 3);
  }

  try {
    await capture('before', mode);
    await capture('switched', mode === 'light' ? 'dark' : 'light', states.before.id);
    await capture('restored', mode, states.switched.id);
    comparison = compareDiagrams(images.before, images.restored);
    for (const key of ['viewBox', 'fill', 'text', 'stroke']) {
      assert.deepEqual(states.restored[key], states.before[key], 'Mermaid changed ' + key);
    }
    assert.ok(!comparison.resized, 'Mermaid screenshot dimensions changed');
    assert.equal(comparison.changed, 0, 'Mermaid pixels changed after restoring the theme');
  } catch (error) {
    const folder = await mkdtemp(join(shots || tmpdir(), 'mdkit-mermaid-' + mode + '-'));
    console.error('Mermaid failure artifacts:', folder);
    states.failure = await diagramState(page);
    if (!images[stage]) {
      images[stage] = await diagram.screenshot({ ...options, timeout: 1000 }).catch(() => page.screenshot(options));
    }
    if (!comparison && images.before && stage !== 'before') {
      comparison = compareDiagrams(images.before, images[stage]);
    }
    if (comparison) images.diff = PNG.sync.write(comparison.diff);
    const report = { stage, error: error.message, states, changed: comparison?.changed,
      resized: comparison?.resized, rounded: comparison?.rounded };
    await writeFile(join(folder, 'state.json'), JSON.stringify(report, null, 2));
    for (const [name, data] of Object.entries(images)) await writeFile(join(folder, name + '.png'), data);
    throw error;
  }
}
