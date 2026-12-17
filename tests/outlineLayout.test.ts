import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasLayoutRem, outlineDockLayout, outlineWidthRem, sidebarFits, splitLayout } from '../src/lib/outlineLayout.ts';

test('fixed canvases keep the same text width with or without space for a docked outline', () => {
  for (const [preset, width, left, body, right] of [
    ['compact', 720, 76, 592, 52],
    ['standard', 860, 84, 708, 68],
    ['wide', 1080, 96, 916, 68],
  ] as const) {
    for (const main of [width, width + 200, 1200, 1280, 1520, 2048]) {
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

test('the outline can use all outer margins as soon as the canvas and minimum outline fit', () => {
  for (const [preset, threshold] of [
    ['compact', 920], ['standard', 1060], ['wide', 1280], ['full', 1160],
  ] as const) {
    assert.equal(outlineWidthRem((threshold - 0.1) / 16, false, preset), null);
    assert.equal(outlineWidthRem(threshold / 16, false, preset), 200 / 16);
  }
});

test('outline width tracks 20% of the panel within the available space and size limits', () => {
  assert.equal(outlineWidthRem(950 / 16, false, 'compact'), 200 / 16);
  assert.equal(outlineWidthRem(1100 / 16, false, 'compact'), 220 / 16);
  assert.equal(outlineWidthRem(1070 / 16, false, 'standard'), 210 / 16);
  assert.equal(outlineWidthRem(1200 / 16, false, 'standard'), 240 / 16);
  assert.equal(outlineWidthRem(1304 / 16, false, 'full'), 260.8 / 16);
  assert.equal(outlineWidthRem(1520 / 16, false, 'standard'), 280 / 16);
});

test('the slide target determines docking without assigning the wider endpoint to an exiting outline', () => {
  for (const main of [65, 66.25, 70, 73, 79, 83, 90]) {
    const sizes = { main, workspace: 90, sidebar: 25 };
    for (const split of [false, true]) {
      assert.deepEqual(outlineDockLayout(sizes, true, split, 'standard'), { docked: true, width: 17.5 });
      assert.deepEqual(outlineDockLayout(sizes, false, split, 'standard'), { docked: false, width: null });
    }
  }
});

test('sidebar fit reserves a compact workspace and accounts for a manually pinned outline', () => {
  const sidebar = 296 / 16;
  assert.equal(sidebarFits(1015 / 16, sidebar, false), false);
  assert.equal(sidebarFits(1016 / 16, sidebar, false), true);
  assert.equal(sidebarFits(1215 / 16, sidebar, true), false);
  assert.equal(sidebarFits(1216 / 16, sidebar, true), true);
});

test('manual outlines stay docked at minimum width in a narrow workspace', () => {
  for (const split of [false, true]) {
    const widths = { main: 45, workspace: 60, sidebar: 15 };
    assert.deepEqual(outlineDockLayout(widths, false, split, 'standard', false), { docked: true, width: 12.5 });
    assert.deepEqual(outlineDockLayout(widths, false, split, 'standard', true), { docked: false, width: null });
  }
});

test('the split divider protects both panes and restores the preferred ratio on larger stages', () => {
  for (const [ratio, left, right] of [[0.25, 296, 664], [0.5, 480, 480], [0.75, 664, 296]]) {
    const current = splitLayout(968 / 16, ratio, 0.25, 0.75);
    assert.equal(current.min, 300 / 968);
    assert.equal(current.max, 1 - current.min);
    assert.equal(Math.round(current.ratio * 968 - 4), left);
    assert.equal(Math.round((1 - current.ratio) * 968 - 4), right);
    assert.equal(splitLayout(500 / 16, ratio, 0.25, 0.75).ratio, 0.5);
    assert.equal(splitLayout(1300 / 16, ratio, 0.25, 0.75).ratio, ratio);
  }
});

test('docking keeps the existing width rules when both sidebar positions fit or neither fits', () => {
  for (const collapsed of [false, true]) {
    const narrow = { main: 60, workspace: 72, sidebar: 12 };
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
    assert.equal(outlineWidthRem(1167 / 16, true, preset), null);
    assert.equal(outlineWidthRem(1168 / 16, true, preset), 200 / 16);
    assert.equal(outlineWidthRem(1200 / 16, true, preset), 232 / 16);
    assert.equal(outlineWidthRem(1304 / 16, true, preset), 260.8 / 16);
  }
});
