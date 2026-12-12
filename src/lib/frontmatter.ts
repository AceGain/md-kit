import { dump, load } from 'js-yaml';
import type { OutlineHeading } from '../types/editor';

export interface ParsedFrontmatter {
  hasFrontmatter: boolean;
  rawYaml: string;
  data: Record<string, unknown>;
  body: string;
  parseError: string | null;
}

const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const EMPTY_FRONTMATTER_REGEX = /^---\r?\n---(?:\r?\n|$)/;

export function parseFrontmatter(markdown: string): ParsedFrontmatter {
  if (EMPTY_FRONTMATTER_REGEX.test(markdown)) {
    const match = markdown.match(EMPTY_FRONTMATTER_REGEX)!;
    return {
      hasFrontmatter: true,
      rawYaml: '',
      data: {},
      body: markdown.slice(match[0].length),
      parseError: null,
    };
  }

  const match = markdown.match(FRONTMATTER_REGEX);
  if (!match) {
    return {
      hasFrontmatter: false,
      rawYaml: '',
      data: {},
      body: markdown,
      parseError: null,
    };
  }

  const rawYaml = match[1];
  const body = markdown.slice(match[0].length);

  try {
    const loaded = load(rawYaml);
    if (loaded && typeof loaded === 'object' && !Array.isArray(loaded)) {
      return {
        hasFrontmatter: true,
        rawYaml,
        data: loaded as Record<string, unknown>,
        body,
        parseError: null,
      };
    }
    return {
      hasFrontmatter: true,
      rawYaml,
      data: {},
      body,
      parseError: null,
    };
  } catch (err) {
    return {
      hasFrontmatter: true,
      rawYaml,
      data: {},
      body,
      parseError: err instanceof Error ? err.message : 'Invalid YAML',
    };
  }
}

export function serializeFrontmatter(
  data: Record<string, unknown> | null,
  body: string,
): string {
  if (!data || Object.keys(data).length === 0) {
    return body;
  }
  const dumped = dump(data, {
      lineWidth: 120,
      noRefs: true,
      sortKeys: false,
    })
    .trimEnd();
  const cleanBody = body.replace(/^\r?\n/, '');
  return `---\n${dumped}\n---\n\n${cleanBody}`;
}

export function composeRawMarkdown(rawYaml: string | null, body: string): string {
  if (rawYaml === null) {
    return body;
  }
  const trimmedYaml = rawYaml.trim();
  const cleanBody = body.replace(/^\r?\n/, '');
  if (!trimmedYaml) {
    return `---\n---\n\n${cleanBody}`;
  }
  return `---\n${trimmedYaml}\n---\n\n${cleanBody}`;
}

export function extractOutlineFromParsed(
  parsed: ParsedFrontmatter,
  markdown: string,
): OutlineHeading[] {
  const { body, hasFrontmatter } = parsed;
  const rawLines = markdown.split(/\r?\n/);
  const bodyLines = body.split(/\r?\n/);
  const lineOffset = hasFrontmatter
    ? Math.max(0, rawLines.length - bodyLines.length)
    : 0;
  const headings: OutlineHeading[] = [];
  let inFence = false;
  let fenceChar = '';
  let idx = 0;

  for (let i = 0; i < bodyLines.length; i += 1) {
    const line = bodyLines[i];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inFence = false;
        fenceChar = '';
      }
      continue;
    }
    if (inFence) continue;

    const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      const rawText = headingMatch[2]
        .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/[`*_~]/g, '')
        .trim();
      if (rawText) {
        headings.push({
          id: `md-heading-${idx}`,
          label: rawText,
          level,
          line: lineOffset + i + 1,
        });
        idx += 1;
      }
    }
  }

  return headings;
}

export function extractOutlineFromMarkdown(markdown: string): OutlineHeading[] {
  return extractOutlineFromParsed(parseFrontmatter(markdown), markdown);
}
