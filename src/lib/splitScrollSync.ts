import { parseFrontmatter, type ParsedFrontmatter } from './frontmatter';
import type { OutlineHeading } from '../types/editor';

import { parseBlocks, type MarkdownBlockRange, type MarkdownBlockKind, type ParsedMarkdownBlocks } from './markdownBlocks';
export type { ParsedMarkdownBlocks } from './markdownBlocks';

export function extractMarkdownTopLevelBlocks(raw: string, parsed?: ParsedFrontmatter | null) {
  return parseBlocks(raw, parsed ?? parseFrontmatter(raw));
}

export interface ScrollAnchor {
  /** 1-based fractional line number in full raw markdown */
  line: number;
  /** Document-space pixel offset in previewScrollEl */
  prev: number;
}

export const ALIGN_TOP_MARGIN = 24;
export const PREVIEW_HEADING_SELECTOR =
  '.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6';

// Match by level, visible text and occurrence. An unrendered heading must
// never shift the source line of every subsequent outline entry.
function matchHeadings(headings: OutlineHeading[], elements: HTMLElement[]) {
  const groups = new Map<string, number[]>();
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    const label = el.textContent?.trim().replace(/\s+/g, ' ');
    const key = el.tagName + label;
    const group = groups.get(key) ?? [];
    group.push(i);
    groups.set(key, group);
  }
  let last = -1;
  return headings.map(({ level, label }) => {
    const group = groups.get('H' + level + label);
    while (group?.length) {
      const i = group.pop()!;
      if (i > last) {
        last = i;
        return elements[i];
      }
    }
    return null;
  });
}

interface PreviewDomBlock {
  el: HTMLElement;
  kind: MarkdownBlockKind;
}

function classifyPreviewElement(el: HTMLElement): MarkdownBlockKind {
  const tag = el.tagName;
  if (/^H[1-6]$/.test(tag)) return 'heading';
  if (tag === 'PRE' || el.classList.contains('milkdown-code-block')) return 'code';
  if (tag === 'TABLE' || el.classList.contains('milkdown-table-block')) return 'table';
  if (tag === 'BLOCKQUOTE') return 'blockquote';
  if (tag === 'UL' || tag === 'OL') return 'list';
  if (tag === 'HR') return 'hr';
  if (
    el.classList.contains('milkdown-latex-block') ||
    Boolean(el.querySelector('.katex-display'))
  ) {
    return 'math';
  }
  return 'paragraph';
}

function collectPreviewBlocks(proseEl: HTMLElement): PreviewDomBlock[] {
  const result: PreviewDomBlock[] = [];

  for (const child of Array.from(proseEl.children)) {
    if (!(child instanceof HTMLElement)) continue;
    const tag = child.tagName;
    if (tag === 'STYLE' || tag === 'SCRIPT') continue;
    if (
      child.classList.contains('ProseMirror-gapcursor') ||
      child.classList.contains('prosemirror-virtual-cursor') ||
      child.classList.contains('ProseMirror-widget') ||
      child.classList.contains('ProseMirror-trailingBreak')
    ) {
      continue;
    }
    const rect = child.getBoundingClientRect();
    if (rect.height <= 0 && rect.width <= 0) continue;

    const kind = classifyPreviewElement(child);
    if (kind === 'heading') {
      const label = (child.textContent || '').trim();
      if (label) {
        result.push({ el: child, kind });
      }
      continue;
    }
    result.push({ el: child, kind });
  }

  return result;
}

/**
 * Computes an optimal monotonic block alignment between two intra-section
 * block lists by block kind using LCS DP (capped cleanly for huge sections).
 */
function alignSectionBlocks(
  srcBlocks: MarkdownBlockRange[],
  prevBlocks: PreviewDomBlock[],
): [MarkdownBlockRange, PreviewDomBlock][] {
  const n = srcBlocks.length;
  const m = prevBlocks.length;
  if (n === 0 || m === 0) return [];

  // Exact count match: 1-to-1 pairing handles 90%+ of real-world sections directly
  if (n === m) {
    const pairs: [MarkdownBlockRange, PreviewDomBlock][] = [];
    for (let i = 0; i < n; i += 1) {
      pairs.push([srcBlocks[i], prevBlocks[i]]);
    }
    return pairs;
  }

  // Fallback for very large unmatched sections: greedy monotonic kind match
  if (n * m > 40000) {
    const pairs: [MarkdownBlockRange, PreviewDomBlock][] = [];
    let p = 0;
    for (let s = 0; s < n && p < m; s += 1) {
      const targetKind = srcBlocks[s].kind;
      if (targetKind === 'paragraph') continue;
      for (let k = p; k < Math.min(m, p + 8); k += 1) {
        if (prevBlocks[k].kind === targetKind) {
          pairs.push([srcBlocks[s], prevBlocks[k]]);
          p = k + 1;
          break;
        }
      }
    }
    return pairs;
  }

  // Exact LCS DP on block kinds with higher weight on high-distortion blocks
  // (code/mermaid, tables, math, lists, blockquotes)
  const weightOf = (kind: MarkdownBlockKind) =>
    kind === 'code' || kind === 'table' || kind === 'math'
      ? 4
      : kind === 'list' || kind === 'blockquote' || kind === 'hr'
        ? 2
        : 1;

  const dp = new Int32Array((n + 1) * (m + 1));
  const cols = m + 1;
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      const diag =
        srcBlocks[i].kind === prevBlocks[j].kind
          ? weightOf(srcBlocks[i].kind) + dp[(i + 1) * cols + (j + 1)]
          : -1;
      const skipSrc = dp[(i + 1) * cols + j];
      const skipPrev = dp[i * cols + (j + 1)];
      dp[i * cols + j] = Math.max(diag, skipSrc, skipPrev);
    }
  }

  const pairs: [MarkdownBlockRange, PreviewDomBlock][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (
      srcBlocks[i].kind === prevBlocks[j].kind &&
      dp[i * cols + j] ===
        weightOf(srcBlocks[i].kind) + dp[(i + 1) * cols + (j + 1)]
    ) {
      pairs.push([srcBlocks[i], prevBlocks[j]]);
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
      i += 1;
    } else {
      j += 1;
    }
  }

  return pairs;
}

export interface BuildAnchorsParams {
  parsedBlocks: ParsedMarkdownBlocks;
  totalSourceLines: number;
  previewScrollEl: HTMLElement;
}

/**
 * Builds a strictly monotonic hybrid anchor table mapping exact 1-based
 * Source line numbers <-> Preview pixel offsets:
 * 1) Hard-pinned heading anchors (100% exact 1-to-1)
 * 2) Intra-section top-level block anchors (paragraphs, tables, code/Mermaid, math, lists)
 * 3) Frontmatter boundary and document end anchors
 *
 * Because anchors store Source *line numbers* instead of estimated CodeMirror
 * pixel offsets, they are 100% immune to CodeMirror lazy line-wrapping heights
 * and NEVER need to be rebuilt during scrolling.
 */
export function buildHybridSyncAnchors({
  parsedBlocks,
  totalSourceLines,
  previewScrollEl,
}: BuildAnchorsParams): ScrollAnchor[] {
  const maxLine = Math.max(1, totalSourceLines);
  const prevMax = Math.max(
    0,
    previewScrollEl.scrollHeight - previewScrollEl.clientHeight,
  );
  if (prevMax <= 0) {
    return [{ line: 1, prev: 0 }];
  }

  const proseEl = previewScrollEl.querySelector<HTMLElement>('.ProseMirror');
  if (!proseEl) {
    return [
      { line: 1, prev: 0 },
      { line: maxLine, prev: prevMax },
    ];
  }

  const previewRect = previewScrollEl.getBoundingClientRect();
  const prevScrollTop = previewScrollEl.scrollTop;
  const toPrevTop = (el: HTMLElement) =>
    el.getBoundingClientRect().top - previewRect.top + prevScrollTop;
  const toPrevBottom = (el: HTMLElement) =>
    el.getBoundingClientRect().bottom - previewRect.top + prevScrollTop;

  const anchors: ScrollAnchor[] = [{ line: 1, prev: 0 }];
  const pushAnchor = (rawLine: number, rawPrev: number) => {
    const line = Math.max(1, Math.min(maxLine + 1, rawLine));
    const prev = Math.max(0, Math.min(prevMax, rawPrev));
    const last = anchors[anchors.length - 1];
    if (line > last.line + 0.01 && prev > last.prev + 0.5) {
      anchors.push({ line, prev });
    }
  };

  // Pin YAML Frontmatter -> ProseMirror body transition
  if (parsedBlocks.hasFrontmatter && parsedBlocks.bodyStartLine > 1) {
    const proseTop = toPrevTop(proseEl);
    if (proseTop > 4) {
      pushAnchor(parsedBlocks.bodyStartLine, proseTop - ALIGN_TOP_MARGIN);
    }
  }

  const srcBlocks = parsedBlocks.blocks;
  const prevBlocks = collectPreviewBlocks(proseEl);

  const matches = matchHeadings(parsedBlocks.headings,
    prevBlocks.filter((b) => b.kind === 'heading').map((b) => b.el));
  const previewIndices = new Map(prevBlocks.map((b, i) => [b.el, i]));
  const srcHeadingPositions: number[] = [];
  const prevHeadingPositions: number[] = [];
  srcBlocks.forEach((block, i) => {
    if (block.headingIndex == null) return;
    const el = matches[block.headingIndex];
    if (!el) return;
    srcHeadingPositions.push(i);
    prevHeadingPositions.push(previewIndices.get(el)!);
  });
  const pinnedHeadingCount = srcHeadingPositions.length;

  const pushBlockPair = (srcB: MarkdownBlockRange, prevB: PreviewDomBlock) => {
    const prevTop = toPrevTop(prevB.el);
    const prevBottom = toPrevBottom(prevB.el);
    pushAnchor(srcB.startLine, prevTop - ALIGN_TOP_MARGIN);
    if (prevBottom > prevTop + 4) {
      pushAnchor(srcB.endLine + 1, prevBottom - ALIGN_TOP_MARGIN);
    }
  };

  for (let s = 0; s <= pinnedHeadingCount; s += 1) {
    const srcStart = s === 0 ? 0 : srcHeadingPositions[s - 1] + 1;
    const srcEnd =
      s < pinnedHeadingCount ? srcHeadingPositions[s] : srcBlocks.length;
    const prevStart = s === 0 ? 0 : prevHeadingPositions[s - 1] + 1;
    const prevEnd =
      s < pinnedHeadingCount ? prevHeadingPositions[s] : prevBlocks.length;

    const sectionPairs = alignSectionBlocks(
      srcBlocks.slice(srcStart, srcEnd),
      prevBlocks.slice(prevStart, prevEnd),
    );
    for (const [srcB, prevB] of sectionPairs) {
      pushBlockPair(srcB, prevB);
    }

    if (s < pinnedHeadingCount) {
      const srcHeading = srcBlocks[srcHeadingPositions[s]];
      const prevHeading = prevBlocks[prevHeadingPositions[s]];
      pushBlockPair(srcHeading, prevHeading);
    }
  }

  const last = anchors[anchors.length - 1];
  if (maxLine + 1 > last.line + 0.01 || prevMax > last.prev + 0.5) {
    anchors.push({
      line: Math.max(last.line + 0.01, maxLine + 1),
      prev: Math.max(last.prev, prevMax),
    });
  }

  return anchors;
}

/**
 * O(log N) binary search + piecewise linear interpolation over cached
 * `{ line, prev }` anchors.
 */
export function mapAnchorScroll(
  value: number,
  anchors: ScrollAnchor[],
  from: 'line' | 'prev',
  to: 'line' | 'prev',
): number {
  if (anchors.length <= 1) return from === 'prev' ? 1 : 0;
  const first = anchors[0];
  const last = anchors[anchors.length - 1];
  if (value <= first[from]) return first[to];
  if (value >= last[from]) return last[to];

  let lo = 0;
  let hi = anchors.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (anchors[mid][from] <= value) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = anchors[lo];
  const b = anchors[hi];
  const span = b[from] - a[from];
  const t = span > 0 ? (value - a[from]) / span : 0;
  return a[to] + t * (b[to] - a[to]);
}

export interface CachedHeadingOffset {
  id: string;
  top: number;
}

/**
 * Resolves and caches every preview heading's document-space Y offset relative
 * to `previewScrollEl` in a single pass, so scroll-spy performs pure O(log H)
 * binary search with ZERO DOM queries or getBoundingClientRect() during scroll.
 */
export function buildPreviewHeadingOffsets(
  headings: OutlineHeading[],
  previewScrollEl: HTMLElement,
): CachedHeadingOffset[] {
  if (headings.length === 0) return [];
  const allEls = previewScrollEl.querySelectorAll<HTMLElement>(
    PREVIEW_HEADING_SELECTOR,
  );
  if (allEls.length === 0) return [];

  const containerRect = previewScrollEl.getBoundingClientRect();
  const baseOffset = previewScrollEl.scrollTop - containerRect.top;
  const offsets: CachedHeadingOffset[] = [];
  const matches = matchHeadings(headings, Array.from(allEls));

  for (let i = 0; i < headings.length; i += 1) {
    const h = headings[i];
    const el = matches[i];
    if (!el) continue;
    offsets.push({
      id: h.id,
      top: el.getBoundingClientRect().top + baseOffset,
    });
  }

  return offsets;
}

/**
 * O(log H) binary search over cached heading offsets (zero DOM access).
 */
export function findActiveHeadingIdByOffset(
  offsets: CachedHeadingOffset[],
  scrollTop: number,
  activationMargin = 44,
): string | null {
  if (offsets.length === 0) return null;
  if (scrollTop <= 4) return offsets[0].id;
  const threshold = scrollTop + activationMargin;
  let lo = 0;
  let hi = offsets.length - 1;
  let result = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid].top <= threshold) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return offsets[result].id;
}

export function resolvePreviewHeadingElement(
  headings: OutlineHeading[],
  index: number,
  container: HTMLElement,
): HTMLElement | null {
  const all = container.querySelectorAll<HTMLElement>(PREVIEW_HEADING_SELECTOR);
  return matchHeadings(headings, Array.from(all))[index] ?? null;
}

export function computePreviewHeadingScrollTop(
  headingEl: HTMLElement,
  previewScrollEl: HTMLElement,
  marginTop = ALIGN_TOP_MARGIN,
): number {
  const containerRect = previewScrollEl.getBoundingClientRect();
  const targetRect = headingEl.getBoundingClientRect();
  const maxScroll = Math.max(
    0,
    previewScrollEl.scrollHeight - previewScrollEl.clientHeight,
  );
  const rawTop =
    targetRect.top - containerRect.top + previewScrollEl.scrollTop - marginTop;
  return Math.max(0, Math.min(maxScroll, rawTop));
}

export function flashPreviewHeading(headingEl: HTMLElement): void {
  headingEl.classList.remove('mdkit-heading-jump-flash');
  // Force reflow to restart animation cleanly when clicking the same heading twice
  void headingEl.offsetWidth;
  headingEl.classList.add('mdkit-heading-jump-flash');
  window.setTimeout(() => {
    headingEl.classList.remove('mdkit-heading-jump-flash');
  }, 680);
}

export interface JumpTarget {
  el: HTMLElement;
  targetTop: number;
  /** Optional post-scroll coordinate refiner (e.g. for CodeMirror wrapped lines) */
  refineTop?: () => number | null;
}

export interface SynchronizedJumpOptions {
  targets: JumpTarget[];
  /** Distance threshold in viewport heights above which jump is instant */
  instantThresholdViewports?: number;
  /** Fixed smooth duration (ms) for short jumps */
  shortDurationMs?: number;
  onComplete?: () => void;
}

/**
 * Executes a deterministic, distance-adaptive jump across 1 or 2 scroll panes:
 * - Large distance (> 1.5 viewports): instant same-frame jump + 2-frame wrap refinement
 * - Short distance (<= 1.5 viewports): single-rAF easeOutCubic (200ms) so both panes
 *   start and finish on the exact same frame
 * Returns a cancel() function that immediately aborts if user input interrupts.
 */
export function runSynchronizedJump({
  targets,
  instantThresholdViewports = 1.5,
  shortDurationMs = 200,
  onComplete,
}: SynchronizedJumpOptions): () => void {
  if (targets.length === 0) {
    onComplete?.();
    return () => {};
  }

  let cancelled = false;
  let rafId = 0;

  const starts = targets.map((t) => {
    const maxScroll = Math.max(0, t.el.scrollHeight - t.el.clientHeight);
    return {
      ...t,
      startTop: t.el.scrollTop,
      clampedTarget: Math.max(0, Math.min(maxScroll, t.targetTop)),
    };
  });

  const maxDelta = starts.reduce(
    (max, item) => Math.max(max, Math.abs(item.clampedTarget - item.startTop)),
    0,
  );
  const refViewport = starts.reduce(
    (max, item) => Math.max(max, item.el.clientHeight),
    600,
  );

  const runRefinementPasses = (remainingPasses: number) => {
    if (cancelled) return;
    if (remainingPasses <= 0) {
      onComplete?.();
      return;
    }
    rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      for (const item of starts) {
        if (!item.refineTop) continue;
        const refined = item.refineTop();
        if (refined !== null && Math.abs(refined - item.el.scrollTop) > 1) {
          const maxScroll = Math.max(
            0,
            item.el.scrollHeight - item.el.clientHeight,
          );
          item.el.scrollTop = Math.max(0, Math.min(maxScroll, refined));
        }
      }
      runRefinementPasses(remainingPasses - 1);
    });
  };

  if (maxDelta <= 1) {
    runRefinementPasses(1);
    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const isLargeJump =
    prefersReducedMotion || maxDelta > refViewport * instantThresholdViewports;

  if (isLargeJump) {
    // Instant same-frame jump across all panes
    for (const item of starts) {
      item.el.scrollTop = item.clampedTarget;
    }
    // 2 rAF passes allow CodeMirror to measure wrapped lines at the new viewport
    runRefinementPasses(2);
    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }

  // Short jump: single unified rAF loop driving all panes in lockstep
  const startTime = performance.now();
  const step = (now: number) => {
    if (cancelled) return;
    const elapsed = now - startTime;
    const rawT = Math.min(1, elapsed / shortDurationMs);
    const eased = 1 - (1 - rawT) ** 3; // easeOutCubic

    for (const item of starts) {
      item.el.scrollTop =
        item.startTop + (item.clampedTarget - item.startTop) * eased;
    }

    if (rawT < 1) {
      rafId = requestAnimationFrame(step);
    } else {
      runRefinementPasses(1);
    }
  };

  rafId = requestAnimationFrame(step);

  return () => {
    cancelled = true;
    if (rafId) cancelAnimationFrame(rafId);
  };
}
