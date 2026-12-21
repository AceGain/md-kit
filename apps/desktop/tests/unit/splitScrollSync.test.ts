import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ALIGN_TOP_MARGIN,
  extractMarkdownTopLevelBlocks,
  isAtScrollEnd,
  mapSplitScroll,
  measureScrollAnchors,
} from '../../src/lib/splitScrollSync.ts';

const margin = ALIGN_TOP_MARGIN;
const limits = { source: 1000, preview: 1500 };
const anchors = [
  { line: 1, preview: margin + 100 },
  { line: 2, preview: margin + 200 },
  { line: 8, preview: margin + 640 },
  { line: 9, preview: margin + 668 },
];
const lineTop = (line: number) => margin + 100 + (line - 1) * 30;

test('a 180px source table corresponds to a 440px preview table without changing layout', () => {
  for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
    const source = 130 + 180 * progress;
    const preview = 200 + 440 * progress;
    assert.equal(mapSplitScroll('source', source, limits, anchors, lineTop), preview);
    assert.equal(mapSplitScroll('preview', preview, limits, anchors, lineTop), source);
  }
  // The following heading still starts one natural blank line after the table.
  assert.equal(mapSplitScroll('preview', 668, limits, anchors, lineTop), 340);
});

test('late diagrams and CodeMirror wrap measurements update the corresponding position', () => {
  const taller = anchors.map(a => a.line < 8 ? a : { ...a, preview: a.preview + 200 });
  const wrapped = (line: number) => lineTop(line) + (line < 8 ? 0 : 40);
  assert.equal(mapSplitScroll('source', 340, limits, taller, lineTop), 868);
  assert.equal(mapSplitScroll('preview', 868, limits, taller, wrapped), 380);
});

test('unreachable anchors cannot pin either side early or create a jump at the last line', () => {
  for (const end of [{ source: 500, preview: 980 }, { source: 800, preview: 550 }]) {
    const points = [...anchors, { line: 20, preview: 1300 }, { line: 35, preview: 1400 }];
    let previous = -1;
    for (let source = 0; source <= end.source; source += 5) {
      const preview = mapSplitScroll('source', source, end, points, lineTop);
      assert.ok(preview > previous && preview <= end.preview);
      const roundTrip = mapSplitScroll('preview', preview, end, points, lineTop);
      assert.ok(Math.abs(roundTrip - source) < 1e-6);
      previous = preview;
    }
    assert.equal(previous, end.preview);
    assert.equal(mapSplitScroll('preview', end.preview - 0.8, end, points, lineTop), end.source);
  }
});

test('short, empty, or still mounting documents have bounded scroll targets', () => {
  assert.equal(mapSplitScroll('source', 20, { source: 0, preview: 50 }, [], lineTop), 0);
  assert.equal(mapSplitScroll('preview', 10, { source: 0, preview: 50 }, anchors, lineTop), 0);
  assert.equal(mapSplitScroll('source', 500, limits, [], lineTop), 750);
  assert.equal(mapSplitScroll('preview', -1, limits, anchors, lineTop), 0);
  assert.equal(mapSplitScroll('source', 1100, limits, anchors, lineTop), limits.preview);
});

test('scroll lookup only probes logarithmically many lines in a large document', () => {
  const points = Array.from({ length: 50000 }, (_, i) => ({ line: i + 1, preview: i * 35 }));
  let reads = 0;
  const result = mapSplitScroll('source', 342165, { source: 1400000, preview: 1600000 },
    points, line => { reads++; return lineTop(line); });
  assert.ok(result > 0 && result < 1600000);
  assert.ok(reads <= 16);
});

test('measurements keep real table edges and repeated headings and skip editor widgets', () => {
  const markdown = '## Example\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n## Example';
  const parsed = extractMarkdownTopLevelBlocks(markdown);
  const block = (tagName: string, textContent: string, top: number, height: number) =>
    Object.freeze({
      tagName, textContent,
      classList: { contains: (name: string) => tagName === 'DIV' && name === 'ProseMirror-widget' },
      getBoundingClientRect: () => ({ top, bottom: top + height, width: 500, height }),
      querySelector: () => null,
    });
  const children = [
    block('H2', 'Example', 80, 40), block('DIV', '', 120, 5),
    block('TABLE', '', 130, 440), block('H2', 'Example', 595, 40),
  ];
  const preview = Object.freeze({
    scrollTop: 100,
    getBoundingClientRect: () => ({ top: 40 }),
    querySelector: () => ({ children }),
  }) as unknown as HTMLElement;
  const measured = measureScrollAnchors(parsed, preview);
  assert.deepEqual(measured.map(({ line, preview }) => [line, preview]),
    [[1, 140], [2, 180], [3, 190], [6, 630], [7, 655], [8, 695]]);
  assert.equal(preview.scrollTop, 100);
});

test('detects a fractional scroll limit without pinning short documents', () => {
  const pane = (scrollTop: number, scrollHeight: number) =>
    ({ scrollTop, scrollHeight, clientHeight: 1050 } as HTMLElement);
  assert.equal(isAtScrollEnd(pane(0, 1050)), false);
  assert.equal(isAtScrollEnd(pane(1420, 2480)), false);
  assert.equal(isAtScrollEnd(pane(1429.2, 2480)), true);
});
