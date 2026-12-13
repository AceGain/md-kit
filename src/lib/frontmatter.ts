import { isAlias, isMap, isScalar, isSeq, parseDocument, visit } from 'yaml';
import { parseBlocks } from './markdownBlocks.ts';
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
    const doc = readProperties(rawYaml);
    return { hasFrontmatter: true, rawYaml, data: doc.toJS() ?? {}, body, parseError: null };
  } catch (err) {
    return {
      hasFrontmatter: true, rawYaml, data: {}, body,
      parseError: err instanceof Error ? err.message : 'Invalid YAML',
    };
  }
}

function readProperties(rawYaml: string) {
  // The closing fence consumes one newline that belongs to the last YAML
  // scalar. Preserve it for literal blocks with explicit chomping (|+ or >+).
  const doc = parseDocument(rawYaml + '\n', { stringKeys: true });
  const problem = doc.errors[0] ?? doc.warnings[0];
  if (problem) throw problem;
  if (doc.contents && !isMap(doc.contents)) throw new Error('属性需要是键值对');
  visit(doc, (_, node) => {
    if (isAlias(node) || (isScalar(node) && typeof node.value === 'number' &&
        (!Number.isFinite(node.value) || Math.abs(node.value) > Number.MAX_SAFE_INTEGER))) {
      throw new Error('此 YAML 包含需要在源码中编辑的值');
    }
  });
  return doc;
}

export function formatProperty(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

export function parseProperty(input: string, previous: unknown): unknown {
  if (previous === undefined) {
    try { return JSON.parse(input); } catch { return input; }
  }
  if (typeof previous === 'string') return input;
  const next = JSON.parse(input);
  if (typeof previous !== typeof next || Array.isArray(previous) !== Array.isArray(next) ||
      (previous === null) !== (next === null) ||
      (typeof next === 'number' && !Number.isFinite(next))) {
    throw new Error('属性类型不匹配');
  }
  return next;
}

// Edit the YAML tree in place, retaining comments and scalar styles, including
// comments on individual members of nested arrays and objects.
export function editProperty(parsed: ParsedFrontmatter, key: string, value?: unknown) {
  if (parsed.parseError) throw new Error(parsed.parseError);
  const doc = readProperties(parsed.rawYaml);
  function patch(path: (string | number)[], next: unknown) {
    const node = doc.getIn(path, true);
    if (isMap(node) && next && typeof next === 'object' && !Array.isArray(next)) {
      for (const pair of [...node.items]) {
        const name = String(pair.key);
        if (!Object.prototype.hasOwnProperty.call(next, name)) node.delete(name);
      }
      for (const [k, v] of Object.entries(next)) patch([...path, k], v);
    } else if (isSeq(node) && Array.isArray(next)) {
      node.items.splice(next.length);
      next.forEach((v, i) => patch([...path, i], v));
    } else {
      doc.setIn(path, next);
    }
  }
  if (value === undefined) doc.delete(key);
  else patch([key], value);
  const yaml = doc.toString({ lineWidth: 0 }).replace(/\n$/, '');
  if (yaml === '{}') return parsed.body;
  return '---\n' + yaml + '\n---\n' + (parsed.hasFrontmatter ? '' : '\n') + parsed.body;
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
  return parseBlocks(markdown, parsed).headings;
}

export function extractOutlineFromMarkdown(markdown: string): OutlineHeading[] {
  return extractOutlineFromParsed(parseFrontmatter(markdown), markdown);
}
