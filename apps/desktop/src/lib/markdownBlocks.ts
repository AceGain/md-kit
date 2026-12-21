import type { ParsedFrontmatter } from './frontmatter';
import type { MarkdownExtensions, OutlineHeading } from '../types/editor';

type BlockFeatures = Pick<MarkdownExtensions, 'tables' | 'math'>;

export type MarkdownBlockKind =
  | 'heading'
  | 'code'
  | 'table'
  | 'blockquote'
  | 'list'
  | 'hr'
  | 'math'
  | 'paragraph';

export interface MarkdownBlockRange {
  kind: MarkdownBlockKind;
  /** 1-based line number in full raw markdown */
  startLine: number;
  /** 1-based inclusive end line in full raw markdown */
  endLine: number;
  /** 0-based index among headings (matches extractOutlineFromMarkdown order) */
  headingIndex?: number;
}

export interface ParsedMarkdownBlocks {
  hasFrontmatter: boolean;
  /** 1-based line where the markdown body begins */
  bodyStartLine: number;
  blocks: MarkdownBlockRange[];
  headings: OutlineHeading[];
}

const HEADING_REGEX = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
const SETEXT_REGEX = /^ {0,3}(=+|-+)[ \t]*$/;
const FENCE_REGEX = /^ {0,3}(`{3,}|~{3,})/;
const HR_REGEX = /^\s*(?:[-*_]\s*){3,}$/;
const LIST_ITEM_REGEX = /^\s*(?:[-*+]|\d+[.)])\s+/;
const TABLE_SEP_REGEX = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const LINK_REF_REGEX = /^\s*\[[^\]]+\]:\s+\S+/;

function headingLabel(text: string) {
  return text.replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/(`+|\*+|__|~~)(.+?)\1/g, '$2')
    .replace(/\s+/g, ' ').trim();
}

function isTableStart(lines: string[], idx: number): boolean {
  if (idx + 1 >= lines.length) return false;
  const header = lines[idx];
  const sep = lines[idx + 1];
  return header.includes('|') && sep.includes('-') && TABLE_SEP_REGEX.test(sep);
}

/**
 * Extracts top-level Markdown blocks with 1-based line ranges matching the raw
 * document (accounting for optional YAML frontmatter offset).
 */
export function parseBlocks(
  rawMarkdown: string,
  parsed: ParsedFrontmatter,
  { tables, math }: BlockFeatures = { tables: true, math: true },
): ParsedMarkdownBlocks {
  const { body, hasFrontmatter } = parsed;
  const bodyLines = body.split(/\r?\n/);
  const lineOffset = hasFrontmatter
    ? rawMarkdown.slice(0, rawMarkdown.length - body.length).split('\n').length - 1
    : 0;

  const blocks: MarkdownBlockRange[] = [];
  const headings: OutlineHeading[] = [];
  function addHeading(text: string, level: number, start: number, end: number) {
    const label = headingLabel(text);
    if (!label) return;
    const line = lineOffset + start + 1;
    blocks.push({ kind: 'heading', startLine: line, endLine: lineOffset + end + 1,
      headingIndex: headings.length });
    headings.push({ label, level: level as OutlineHeading['level'], line, id: 'md-heading-' + line });
  }
  let i = 0;

  while (i < bodyLines.length) {
    const line = bodyLines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Skip single or multi-line HTML comments (not rendered as visible blocks)
    if (/^\s*<!--/.test(line)) {
      const start = i;
      if (!line.includes('-->')) {
        i += 1;
        while (i < bodyLines.length && !bodyLines[i].includes('-->')) {
          i += 1;
        }
      }
      i = Math.min(bodyLines.length, Math.max(start + 1, i + 1));
      continue;
    }

    // Skip link reference definitions ([ref]: https://...)
    if (LINK_REF_REGEX.test(line)) {
      i += 1;
      continue;
    }

    // Fenced code block (including Mermaid diagrams)
    const fenceMatch = line.match(FENCE_REGEX);
    if (fenceMatch) {
      const start = i;
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      i += 1;
      while (i < bodyLines.length) {
        const closeMatch = bodyLines[i].match(FENCE_REGEX);
        if (
          closeMatch &&
          closeMatch[1][0] === fenceChar &&
          closeMatch[1].length >= fenceLen &&
          !bodyLines[i].slice(closeMatch[0].length).trim()
        ) {
          i += 1;
          break;
        }
        i += 1;
      }
      blocks.push({
        kind: 'code',
        startLine: lineOffset + start + 1,
        endLine: lineOffset + Math.max(start, i - 1) + 1,
      });
      continue;
    }

    // Display LaTeX math block ($$ ... $$)
    if (math && /^\s*\$\$/.test(line)) {
      const start = i;
      const trimmed = line.trim();
      if (trimmed.length > 2 && trimmed.endsWith('$$')) {
        i += 1;
      } else {
        i += 1;
        while (i < bodyLines.length) {
          if (/^\s*\$\$\s*$/.test(bodyLines[i])) {
            i += 1;
            break;
          }
          i += 1;
        }
      }
      blocks.push({
        kind: 'math',
        startLine: lineOffset + start + 1,
        endLine: lineOffset + Math.max(start, i - 1) + 1,
      });
      continue;
    }

    // ATX Heading
    const headingMatch = line.match(HEADING_REGEX);
    if (headingMatch) {
      const label = headingMatch[2].replace(/(?:^|[ \t]+)#+[ \t]*$/, '');
      addHeading(label, headingMatch[1].length, i, i);
      i++;
      continue;
    }

    // Horizontal rule
    if (HR_REGEX.test(line)) {
      blocks.push({
        kind: 'hr',
        startLine: lineOffset + i + 1,
        endLine: lineOffset + i + 1,
      });
      i += 1;
      continue;
    }

    // GFM Table
    if (tables && isTableStart(bodyLines, i)) {
      const start = i;
      i += 2;
      while (
        i < bodyLines.length &&
        bodyLines[i].trim() &&
        bodyLines[i].includes('|')
      ) {
        i += 1;
      }
      blocks.push({
        kind: 'table',
        startLine: lineOffset + start + 1,
        endLine: lineOffset + i,
      });
      continue;
    }

    // Blockquote
    if (/^\s*>/.test(line)) {
      const start = i;
      i += 1;
      while (i < bodyLines.length) {
        const curr = bodyLines[i];
        if (!curr.trim()) break;
        if (
          /^\s*>/.test(curr) ||
          (!HEADING_REGEX.test(curr) &&
            !FENCE_REGEX.test(curr) &&
            !HR_REGEX.test(curr) &&
            !LIST_ITEM_REGEX.test(curr))
        ) {
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({
        kind: 'blockquote',
        startLine: lineOffset + start + 1,
        endLine: lineOffset + i,
      });
      continue;
    }

    // Ordered / unordered list (including loose lists separated by single blank line)
    if (LIST_ITEM_REGEX.test(line)) {
      const start = i;
      let lastContentLine = i;
      i += 1;
      while (i < bodyLines.length) {
        const curr = bodyLines[i];
        if (!curr.trim()) {
          // Peek ahead: if next non-blank line continues the list or is indented, keep consuming
          let next = i + 1;
          while (next < bodyLines.length && !bodyLines[next].trim()) {
            next += 1;
          }
          if (
            next < bodyLines.length &&
            (LIST_ITEM_REGEX.test(bodyLines[next]) ||
              /^\s{2,}\S/.test(bodyLines[next]))
          ) {
            i = next;
            lastContentLine = i;
            i += 1;
            continue;
          }
          break;
        }
        if (
          LIST_ITEM_REGEX.test(curr) ||
          /^\s{2,}\S/.test(curr) ||
          (!HEADING_REGEX.test(curr) &&
            !FENCE_REGEX.test(curr) &&
            !HR_REGEX.test(curr) &&
            !/^\s*>/.test(curr) &&
            !(tables && isTableStart(bodyLines, i)))
        ) {
          lastContentLine = i;
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({
        kind: 'list',
        startLine: lineOffset + start + 1,
        endLine: lineOffset + lastContentLine + 1,
      });
      continue;
    }

    // A setext underline belongs to the entire preceding paragraph.
    const start = i;
    let underline = false;
    i += 1;
    while (i < bodyLines.length) {
      const curr = bodyLines[i];
      if (!curr.trim()) break;
      const setext = curr.match(SETEXT_REGEX);
      if (setext && !/^(?: {4}|\t)/.test(line)) {
        addHeading(bodyLines.slice(start, i).join(' '), setext[1][0] === '=' ? 1 : 2, start, i);
        underline = true;
        i++;
        break;
      }
      if (
        HEADING_REGEX.test(curr) ||
        FENCE_REGEX.test(curr) ||
        (math && /^\s*\$\$/.test(curr)) ||
        HR_REGEX.test(curr) ||
        /^\s*>/.test(curr) ||
        LIST_ITEM_REGEX.test(curr) ||
        (tables && isTableStart(bodyLines, i))
      ) {
        break;
      }
      i += 1;
    }
    if (underline) continue;
    blocks.push({
      kind: 'paragraph',
      startLine: lineOffset + start + 1,
      endLine: lineOffset + i,
    });
  }

  return {
    hasFrontmatter,
    bodyStartLine: lineOffset + 1,
    blocks,
    headings,
  };
}

// Only reuse the line map for a single isolated, non-structural line.
// Both sides must have identical context. An underline, list, HTML comment,
// frontmatter boundary or new line can affect the rest of the document.
function sameParagraphLayout(before: string, after: string) {
  let pos = 0;
  const limit = Math.min(before.length, after.length);
  while (pos + 4096 <= limit && before.slice(pos, pos + 4096) === after.slice(pos, pos + 4096)) {
    pos += 4096;
  }
  while (pos < limit && before[pos] === after[pos]) pos++;
  const start = pos === 0 ? 0 : before.lastIndexOf('\n', pos - 1) + 1;
  if (start && before.slice(start - 2, start) !== '\n\n') return false;
  const end = before.indexOf('\n', pos);
  const oldEnd = end < 0 ? before.length : end;
  const newEnd = oldEnd + after.length - before.length;
  if (newEnd < pos || (end >= 0 && end + 1 < before.length && before[end + 1] !== '\n')) return false;
  const plain = /^\p{L}[\p{L}\p{N} .,，。!?！？]*$/u;
  return plain.test(before.slice(start, oldEnd)) && plain.test(after.slice(start, newEnd)) &&
    before.slice(oldEnd) === after.slice(newEnd);
}

// Keep only the most recent body for this view, never a document history.
export function createBlockParser(features?: BlockFeatures) {
  let previous: { body: string; prefix: string; result: ParsedMarkdownBlocks } | undefined;
  return (raw: string, parsed: ParsedFrontmatter) => {
    const prefix = raw.slice(0, raw.length - parsed.body.length);
    if (previous && previous.prefix === prefix &&
        (previous.body === parsed.body || sameParagraphLayout(previous.body, parsed.body))) {
      previous.body = parsed.body;
      return previous.result;
    }
    const result = parseBlocks(raw, parsed, features);
    const headings = previous?.result.headings;
    if (headings && headings.length === result.headings.length && headings.every((h, i) => {
      const next = result.headings[i];
      return h.line === next.line && h.level === next.level && h.label === next.label;
    })) result.headings = headings;
    previous = { body: parsed.body, prefix, result };
    return result;
  };
}
