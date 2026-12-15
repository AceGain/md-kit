import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitTabs } from '../src/lib/tabOverflow.ts';

const sizes = ['A', 'B', 'C', 'D'].map(id => ({ id, chrome: 40, title: 100 }));
const recent = ['D', 'B', 'C', 'A'];
const fit = (width: number) => fitTabs(sizes, recent, width, 2, 32, 50);

test('compress names before folding, without charging for a hidden menu button', () => {
  assert.equal(fit(598).titleLimit, null);
  assert.equal(fit(398).titleLimit, 50);
  assert.equal(fit(398).hidden.size, 0);
  assert.deepEqual([...fit(397).hidden], ['A']);
  assert.equal(fit(397).titleLimit, 69);
});

test('fold least recent first while keeping strip order and the active tab', () => {
  const { hidden } = fit(246);
  assert.deepEqual([...hidden], ['A', 'C']);
  assert.deepEqual(sizes.filter(t => !hidden.has(t.id)).map(t => t.id), ['B', 'D']);
  assert.deepEqual([...fit(150).hidden], ['A', 'C', 'B']);
  assert.equal(fit(150).titleLimit, 46);
  assert.equal(fit(620).hidden.size, 0);
});

test('short names leave more space for long names, including different dirty indicators', () => {
  const tabs = [{ id: 'A', chrome: 40, title: 20 }, { id: 'B', chrome: 52, title: 200 }];
  assert.equal(fitTabs(tabs, ['B', 'A'], 216, 2, 32, 50).titleLimit, 70);
  assert.equal(fitTabs([], [], 0, 2, 32, 50).hidden.size, 0);
});
