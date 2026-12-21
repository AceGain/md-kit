import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { compareDiagrams } from '../browser/mermaidScreenshots.mjs';

function edge(width = 12) {
  const png = new PNG({ width, height: 10 });
  for (let i = 0; i < png.data.length; i += 4) {
    const x = (i / 4) % width;
    png.data.fill(x < 5 ? 0 : x === 5 ? 128 : 255, i, i + 3);
    png.data[i + 3] = 255;
  }
  return png;
}

test('diagram comparisons ignore PNG compression and detect antialiased edges', () => {
  const image = edge();
  const before = PNG.sync.write(image, { deflateLevel: 0 });
  const compressed = PNG.sync.write(image, { deflateLevel: 9 });
  assert.notDeepEqual(before, compressed);
  assert.equal(compareDiagrams(before, compressed).changed, 0);
  for (let y = 0; y < image.height; y++) {
    const i = 4 * (y * image.width + 5);
    image.data.fill(136, i, i + 3);
  }
  const { changed, diff } = compareDiagrams(before, PNG.sync.write(image));
  assert.equal(changed, 0);
  const middle = 4 * (5 * image.width + 5);
  assert.deepEqual([...diff.data.subarray(middle, middle + 3)], [255, 255, 0]);
});

test('only one level of channel rounding at an existing border is normalized', () => {
  const image = edge();
  const before = PNG.sync.write(image);
  const border = 4 * (5 * image.width + 4);
  image.data[border] = 1;
  const result = compareDiagrams(before, PNG.sync.write(image));
  assert.equal(result.rounded, 1);
  assert.equal(result.changed, 0);
  image.data[border] = 2;
  assert.equal(compareDiagrams(before, PNG.sync.write(image)).rounded, 0);
});

test('a single solid pixel or a different canvas size fails the diagram comparison', () => {
  const image = edge();
  const before = PNG.sync.write(image);
  image.data[0] = 1;
  assert.equal(compareDiagrams(before, PNG.sync.write(image)).changed, 1);
  const { resized, diff } = compareDiagrams(before, PNG.sync.write(edge(13)));
  assert.ok(resized);
  assert.equal(diff.width, 13);
});
