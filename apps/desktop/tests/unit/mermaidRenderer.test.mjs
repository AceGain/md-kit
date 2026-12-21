import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitJourneyLabels } from '../../src/lib/mermaidRenderer.ts';

function label(box, measure) {
  const style = {};
  return {
    style,
    parentElement: { getBoundingClientRect: () => box },
    getBoundingClientRect: () => measure(style),
  };
}

test('journey labels that fit, or are not visible yet, keep their original typography', () => {
  const size = { width: 150, height: 50 };
  const normal = label(size, () => size);
  const hidden = label({ width: 0, height: 0 }, () => size);
  fitJourneyLabels({ querySelectorAll: () => [normal, hidden] });
  assert.deepEqual(normal.style, {});
  assert.deepEqual(hidden.style, {});
});

test('journey text wraps before shrinking and each fixed box keeps its largest fitting size', () => {
  const box = { width: 150, height: 50 };
  const word = label(box, style => ({
    width: style.overflowWrap === 'anywhere' ? 150 : 180,
    height: 48,
  }));
  const multiline = label(box, style => ({
    width: 150,
    height: 3 * 16 * Number(style.lineHeight ?? 1.5) * parseFloat(style.fontSize ?? '100') / 100,
  }));
  const section = label(box, style => ({
    width: 2 * parseFloat(style.fontSize ?? '100'),
    height: 24,
  }));
  const svg = { querySelectorAll: () => [word, multiline, section] };
  fitJourneyLabels(svg);
  assert.equal(word.style.fontSize, undefined);
  assert.equal(word.style.overflowWrap, 'anywhere');
  assert.equal(multiline.style.fontSize, '86%');
  assert.equal(section.style.fontSize, '75%');
  fitJourneyLabels(svg);
  assert.equal(multiline.style.fontSize, '86%');
});
