import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outlineWidthRem } from '../src/lib/outlineLayout.ts';

test('the same workspace can dock a single editor outline but float a split one', () => {
  const main = 1035 / 16;
  assert.equal(outlineWidthRem(main, false), 207 / 16);
  assert.equal(outlineWidthRem(main, true), null);
  // Collapsing the sidebar frees space without a window resize.
  assert.equal(outlineWidthRem(1304 / 16, true), 260.8 / 16);
});

test('docking reserves room for the document and bounds the outline width', () => {
  assert.equal(outlineWidthRem(49.99, false), null);
  assert.equal(outlineWidthRem(50, false), 12.5);
  assert.equal(outlineWidthRem(69.37, true), null);
  assert.equal(outlineWidthRem(69.375, true), 13.875);
  assert.equal(outlineWidthRem(120, true), 18.75);
});
