import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasLayoutRem, outlineWidthRem, SIDEBAR_MIN_WIDTH, splitLayout, workspaceLayout, type WorkspaceInput, type PanelVisibility } from '../../src/lib/outlineLayout.ts';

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

const sidebarThreshold = 860 + 200 + 8 + SIDEBAR_MIN_WIDTH;
const defaults: WorkspaceInput = {
  workspace: sidebarThreshold, rem: 16, sash: 8, preset: 'standard', split: false,
  sidebar: 'auto', outline: 'auto', manualWidth: null, autoResize: true,
};

function layout(workspace: number, changes: Partial<WorkspaceInput> = {}, previous?: PanelVisibility) {
  return workspaceLayout({ ...defaults, workspace, ...changes }, previous);
}

test('the sidebar yields its spare width before the outline or canvas is sacrificed', () => {
  const room = layout(sidebarThreshold + 16);
  assert.equal(room.sidebarWidth, SIDEBAR_MIN_WIDTH + 16);
  assert.equal(room.outlineWidth, 12.5);
  assert.equal(layout(sidebarThreshold).sidebarWidth, SIDEBAR_MIN_WIDTH);
  assert.equal(layout(sidebarThreshold).sidebar, true);
  assert.equal(layout(sidebarThreshold - 0.01).sidebar, false);
  assert.equal(layout(sidebarThreshold - 0.01).outline, true);
  assert.equal(layout(1060).outline, true);
  assert.equal(layout(1059.99).outline, false);
  assert.equal(layout(sidebarThreshold - 200, { outline: 'hidden' }).sidebar, true);
  assert.equal(layout(884, { preset: null }).sidebar, true);
  assert.equal(layout(1600, { preset: null }).outline, false);
});

test('automatic recovery needs extra space, initial layout and explicit choices do not', () => {
  const all = layout(sidebarThreshold);
  const right = layout(sidebarThreshold - 1, {}, all);
  assert.equal(layout(sidebarThreshold + 23, {}, right).sidebar, false);
  assert.equal(layout(sidebarThreshold + 24, {}, right).sidebar, true);
  const none = layout(1059, {}, right);
  assert.equal(layout(1083, {}, none).outline, false);
  assert.equal(layout(1084, {}, none).outline, true);
  const jump = layout(sidebarThreshold + 24, {}, none);
  assert.ok(jump.sidebar && jump.outline);
  assert.ok(layout(900, { sidebar: 'fixed' }, none).sidebar);
  assert.ok(layout(900, { outline: 'fixed' }, none).outline);
  assert.equal(layout(2000, { sidebar: 'hidden' }).sidebar, false);
});

test('fixed panels keep their preference and manual widths are only capped for safety', () => {
  const pinned = { sidebar: 'fixed', outline: 'fixed', manualWidth: 512, autoResize: false } as const;
  const narrow = layout(884, pinned);
  assert.ok(narrow.sidebar && narrow.outline);
  assert.equal(narrow.sidebarWidth, SIDEBAR_MIN_WIDTH);
  assert.equal(narrow.outlineWidth, 12.5);
  assert.equal(layout(1534, pinned).sidebarWidth, 512);
  assert.equal(layout(1184, { sidebar: 'fixed' }).outline, false);
  assert.equal(layout(1184, { outline: 'fixed' }).sidebar, false);
  assert.equal(layout(1184, { manualWidth: 512, autoResize: false }).outline, true);
  assert.equal(layout(1580, { manualWidth: 512, autoResize: false }).sidebarWidth, 512);
});

test('all presets shrink monotonically and never reopen a panel as space decreases', () => {
  for (const preset of ['compact', 'standard', 'wide', 'full'] as const) {
    for (const split of [false, true]) {
      for (const rem of [16, 18]) {
        for (const manualWidth of [null, 288, 512]) {
          for (const autoResize of [true, false]) {
            let last: PanelVisibility = { sidebar: true, outline: true };
            for (let width = 2200; width >= 870; width--) {
              const next = layout(width, { preset, split, rem, manualWidth, autoResize }, last);
              if (next.sidebar) assert.ok(last.sidebar && next.outline);
              if (next.outline) {
                assert.ok(last.outline);
                const reserved = split ? 60.5 : canvasLayoutRem(200, preset)?.width ?? 60;
                const main = width - (next.sidebar ? next.sidebarWidth + 8 : 0);
                assert.ok(main + 1e-6 >= (reserved + next.outlineWidth!) * rem);
              }
              last = next;
            }
            assert.ok(!last.sidebar && !last.outline);
          }
        }
      }
    }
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
