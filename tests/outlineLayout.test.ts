import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasLayoutRem, outlineDockLayout, outlineWidthRem } from '../src/lib/outlineLayout.ts';

test('fixed canvases keep the same text width with or without space for a docked outline', () => {
  for (const [preset, width, left, body, right] of [
    ['compact', 720, 76, 592, 52],
    ['standard', 860, 84, 708, 68],
    ['wide', 1080, 96, 916, 68],
  ] as const) {
    for (const main of [width, 1200, 1280, 1520, 2048]) {
      const page = canvasLayoutRem(main / 16, preset);
      assert.ok(page);
      assert.equal(page.width * 16, width);
      assert.equal(page.start * 16, left);
      assert.equal(page.end * 16, right);
      assert.equal((page.width - page.start - page.end) * 16, body);
      const docked = outlineWidthRem(main / 16, false, preset) ?? 0;
      assert.ok(page.width + docked <= main / 16);
    }
  }
  assert.equal(canvasLayoutRem(90, 'full'), null);
});

test('a narrow canvas scales its insets down to the editor control minimums', () => {
  const page = canvasLayoutRem(1003 / 16, 'wide');
  assert.ok(page);
  assert.equal(page.width, 1003 / 16);
  assert.ok(page.start >= 4 && page.start < 6);
  assert.ok(page.end >= 2 && page.end < 4.25);
  assert.deepEqual(canvasLayoutRem(22, 'standard'), { width: 22, start: 4, end: 2 });
});

test('docking follows available workspace after sidebar resizing and display scaling', () => {
  assert.equal(outlineWidthRem(1003 / 16, false, 'standard'), null);
  assert.equal(outlineWidthRem(1199.9 / 16, false, 'compact'), null);
  assert.equal(outlineWidthRem(1200 / 16, false, 'standard'), 240 / 16);
  assert.equal(outlineWidthRem(1304 / 16, false, 'full'), 260.8 / 16);
  assert.equal(outlineWidthRem(1520 / 16, false, 'standard'), 280 / 16);
});

test('a sidebar slide across the docking threshold keeps a single outline width in both directions', () => {
  for (const main of [70, 74.99, 75, 79, 83, 90]) {
    const sizes = { main, workspace: 90, sidebar: 20 };
    for (const split of [false, true]) {
      assert.deepEqual(outlineDockLayout(sizes, true, split, 'standard'), { docked: true, width: 17.5 });
      assert.deepEqual(outlineDockLayout(sizes, false, split, 'standard'), { docked: false, width: 17.5 });
    }
  }
});

test('docking keeps the existing width rules when both sidebar positions fit or neither fits', () => {
  for (const collapsed of [false, true]) {
    const narrow = { main: 70, workspace: 74, sidebar: 12 };
    assert.deepEqual(outlineDockLayout(narrow, collapsed, false, 'full'), { docked: false, width: null });
    const roomy = { main: 82, workspace: 96, sidebar: 16 };
    assert.deepEqual(outlineDockLayout(roomy, collapsed, false, 'wide'), { docked: true, width: 14.5 });
  }
});

test('wide canvas keeps its full width before the outline can dock', () => {
  assert.equal(outlineWidthRem(1200 / 16, false, 'wide'), null);
  assert.equal(outlineWidthRem(1279 / 16, false, 'wide'), null);
  assert.equal(outlineWidthRem(1280 / 16, false, 'wide'), 200 / 16);
  assert.equal(outlineWidthRem(1304 / 16, false, 'wide'), 224 / 16);
});

test('split mode reserves both panes and the divider regardless of the canvas setting', () => {
  for (const preset of ['compact', 'standard', 'wide', 'full'] as const) {
    assert.equal(outlineWidthRem(1035 / 16, true, preset), null);
    assert.equal(outlineWidthRem(1200 / 16, true, preset), 232 / 16);
    assert.equal(outlineWidthRem(1304 / 16, true, preset), 260.8 / 16);
  }
});
