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

export function parseFrontmatter(markdown: string, readValues = true): ParsedFrontmatter {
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
  // Keep the header outside the editable body even when YAML is disabled.
  if (!readValues) return { hasFrontmatter: true, rawYaml, data: {}, body, parseError: null };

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

function readDocument(rawYaml: string) {
  // The closing fence consumes one newline that belongs to the last YAML
  // scalar. Preserve it for literal blocks with explicit chomping (|+ or >+).
  const doc = parseDocument(rawYaml + '\n', { stringKeys: true });
  const problem = doc.errors[0] ?? doc.warnings[0];
  if (problem) {
    const line = Math.min(problem.linePos?.[0].line ?? 1, rawYaml.split('\n').length);
    const messages: Record<string, string> = {
      DUPLICATE_KEY: '属性名称重复',
      BAD_INDENT: '请检查缩进和括号是否匹配',
      MISSING_CHAR: '请检查引号或括号是否闭合',
      MULTILINE_IMPLICIT_KEY: '属性名称不能跨行，请检查冒号和缩进',
      BLOCK_AS_IMPLICIT_KEY: '请检查属性名称和缩进',
      UNEXPECTED_TOKEN: '请检查标点、引号和缩进',
      TAB_AS_INDENT: '请使用空格缩进',
    };
    throw new Error('第 ' + line + ' 行，' + (messages[problem.code] ?? problem.message.split(' at line ')[0]));
  }
  if (doc.contents && !isMap(doc.contents)) throw new Error('第 1 行，文档属性需要使用键值对');
  return doc;
}

function readProperties(rawYaml: string) {
  const doc = readDocument(rawYaml);
  visit(doc, (_, node) => {
    if (isAlias(node) || (isScalar(node) && node.tag) || (isScalar(node) && typeof node.value === 'number' &&
        (!Number.isFinite(node.value) || Math.abs(node.value) > Number.MAX_SAFE_INTEGER))) {
      throw new Error('此 YAML 包含需要在源码中编辑的值');
    }
  });
  return doc;
}

// Keep the entire body, including its leading blank lines, outside each edit.
export function yamlHeader(raw: string): string {
  if (!raw.trim()) return '';
  const fence = raw.split(/\r?\n/).findIndex(line => /^---\s*$/.test(line));
  if (fence >= 0) throw new Error('第 ' + (fence + 1) + ' 行，请只填写两条分隔线之间的属性');
  const doc = readDocument(raw);
  // Reject unresolved aliases and excessive alias expansion.
  try { doc.toJS(); } catch {
    throw new Error('无法解析 YAML 引用，请检查锚点和别名');
  }
  return '---\n' + raw + '\n---\n';
}

export type PropertyKind = 'text' | 'number' | 'boolean' | 'date' | 'list';
export function propertyKind(value: unknown): PropertyKind | null {
  if (typeof value === 'string') return /^\d{4}-\d{2}-\d{2}$/.test(value) ? 'date' : 'text';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (Array.isArray(value) && value.every(item => typeof item === 'string' && !item.includes('\n'))) return 'list';
  return null;
}

export function propertyValue(kind: PropertyKind, input: string) {
  switch (kind) {
    case 'number': {
      const number = Number(input);
      if (!input.trim() || !Number.isFinite(number) || Math.abs(number) > Number.MAX_SAFE_INTEGER)
        throw new Error('请输入有效范围内的数字');
      return number;
    }
    case 'date': {
      const date = new Date(input);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== input) throw new Error('请按 YYYY-MM-DD 填写有效日期');
      return input;
    }
    case 'boolean': return input === 'true';
    case 'list': return input === '' ? [] : input.split('\n');
    default: return input;
  }
}

// Edit an existing pair in place to preserve its position, quoting and comments.
export function editProperty(parsed: ParsedFrontmatter, key: string, value?: unknown, original = key) {
  if (parsed.parseError) throw new Error(parsed.parseError);
  if (!key.trim()) throw new Error('请输入属性名称');
  const doc = readProperties(parsed.rawYaml);
  if (original !== key && doc.has(key)) throw new Error('属性名称已存在');
  if (value === undefined) doc.delete(original);
  else {
    if (original !== key && doc.has(original) && isMap(doc.contents)) {
      const pair = doc.contents.items.find(({ key }) => isScalar(key) && key.value === original);
      if (!pair || !isScalar(pair.key)) throw new Error('请在 YAML 源码中修改该属性');
      pair.key.value = key;
    }
    const node = doc.get(key, true);
    if (isSeq(node) && Array.isArray(value)) {
      node.items.splice(value.length);
      value.forEach((v, i) => node.set(i, v));
    } else doc.set(key, value);
  }
  const yaml = doc.toString({ lineWidth: 0 }).replace(/\n$/, '');
  if (yaml === '{}') return parsed.body;
  const header = yamlHeader(yaml);
  // Fail closed if a styled value lost precision or changed type on serialization.
  const actual = readProperties(yaml).toJS();
  if (JSON.stringify(actual) !== JSON.stringify(doc.toJS())) throw new Error('请在 YAML 源码中修改该属性');
  return header + parsed.body;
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
