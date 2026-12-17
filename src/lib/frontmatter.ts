import { t } from '../i18n/index.ts';
import { isAlias, isMap, isNode, isScalar, isSeq, parseDocument, visit } from 'yaml';
import { parseBlocks } from './markdownBlocks.ts';
import type { OutlineHeading } from '../types/editor';

export interface ParsedFrontmatter {
  hasFrontmatter: boolean;
  rawYaml: string;
  fenceAtEof?: boolean;
  numberLiterals?: Map<string, string>;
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
      fenceAtEof: !match[0].endsWith('\n'),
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
  const fenceAtEof = !match[0].endsWith('\n');
  const body = markdown.slice(match[0].length);
  // Keep the header outside the editable body even when YAML is disabled.
  if (!readValues) return { hasFrontmatter: true, rawYaml, fenceAtEof, data: {}, body, parseError: null };

  try {
    const doc = readProperties(rawYaml);
    const numberLiterals = new Map<string, string>();
    if (isMap(doc.contents)) {
      for (const { key, value } of doc.contents.items) {
        if (isScalar(key) && isScalar(value) && typeof value.value === 'number' && value.source) {
          numberLiterals.set(String(key.value), value.source);
        }
      }
    }
    return { hasFrontmatter: true, rawYaml, fenceAtEof, data: doc.toJS() ?? {}, numberLiterals, body, parseError: null };
  } catch (err) {
    return {
      hasFrontmatter: true, rawYaml, fenceAtEof, data: {}, body,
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
      DUPLICATE_KEY: t($ => $.errors.duplicate),
      BAD_INDENT: t($ => $.errors.indent),
      MISSING_CHAR: t($ => $.errors.quotes),
      MULTILINE_IMPLICIT_KEY: t($ => $.errors.multiline),
      BLOCK_AS_IMPLICIT_KEY: t($ => $.errors.nameIndent),
      UNEXPECTED_TOKEN: t($ => $.errors.punctuation),
      TAB_AS_INDENT: t($ => $.errors.spaces),
    };
    throw new Error(t($ => $.errors.line, { line, message: messages[problem.code] ?? problem.message.split(' at line ')[0] }));
  }
  if (doc.contents && !isMap(doc.contents)) throw new Error(t($ => $.errors.mapping));
  return doc;
}

function readProperties(rawYaml: string) {
  const doc = readDocument(rawYaml);
  visit(doc, (_, node) => {
    if (isAlias(node) || (isScalar(node) && node.tag) || (isScalar(node) && typeof node.value === 'number' &&
        (!Number.isFinite(node.value) || Math.abs(node.value) > Number.MAX_SAFE_INTEGER))) {
      throw new Error(t($ => $.errors.complex));
    }
  });
  return doc;
}

// Keep the entire body, including its leading blank lines, outside each edit.
export function yamlHeader(raw: string, fenceAtEof = false): string {
  if (!raw.trim()) return '';
  const fence = raw.split(/\r?\n/).findIndex(line => /^---\s*$/.test(line));
  if (fence >= 0) throw new Error(t($ => $.errors.fence, { line: fence + 1 }));
  const doc = readDocument(raw);
  // Reject unresolved aliases and excessive alias expansion.
  try { doc.toJS(); } catch {
    throw new Error(t($ => $.errors.alias));
  }
  return '---\n' + raw + (fenceAtEof ? '\n---' : '\n---\n');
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
        throw new Error(t($ => $.errors.number));
      if (decimalKey(input.trim()) !== decimalKey(String(number))) sourceRequired();
      return number;
    }
    case 'date': {
      const date = new Date(input);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== input) throw new Error(t($ => $.errors.date));
      return input;
    }
    case 'boolean': return input === 'true';
    case 'list': return input === '' ? [] : input.split('\n');
    default: return input;
  }
}

// Compare decimal spellings without first rounding the user's digits to a double.
function decimalKey(input: string) {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(input);
  if (!match || !(match[2] || match[3])) return null;
  const fraction = match[3] ?? '';
  const digits = (match[2] + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const significant = digits.replace(/0+$/, '');
  const power = Number(match[4] ?? 0) - fraction.length + digits.length - significant.length;
  return (match[1] === '-' ? '-' : '') + significant + 'e' + power;
}

function sourceRequired(): never {
  throw new Error(t($ => $.errors.lossless));
}

// Serialize only to obtain a correctly quoted replacement. Never use the
// printed document as the new source: parsing can already round other numbers.
export function editProperty(parsed: ParsedFrontmatter, key: string, value?: unknown, original = key, replaceNumber = false) {
  if (parsed.parseError) throw new Error(parsed.parseError);
  if (!key.trim()) throw new Error(t($ => $.errors.name));
  const doc = readProperties(parsed.rawYaml);
  if (original !== key && doc.has(key)) throw new Error(t($ => $.properties.duplicate));
  const map = isMap(doc.contents) ? doc.contents : null;
  const pair = map?.items.find(p => isScalar(p.key) && p.key.value === original);
  const oldKey = isScalar(pair?.key) ? pair.key.range : null;
  const node = doc.get(original, true);
  const oldValue = isNode(node) ? node.range : null;
  const unchanged = !replaceNumber && value !== undefined && JSON.stringify(parsed.data[original]) === JSON.stringify(value);
  let source = parsed.rawYaml + '\n';

  if (value === undefined) {
    if (!oldKey || !oldValue) sourceRequired();
    if (map?.flow) {
      const left = source.slice(0, oldKey[0]);
      const right = source.slice(oldValue[1]);
      source = /^\s*,/.test(right)
        ? left + right.replace(/^\s*,[ \t]*/, '')
        : left.replace(/,\s*$/, '') + right;
    } else {
      const start = source.lastIndexOf('\n', oldKey[0] - 1) + 1;
      if (source.slice(start, oldKey[0]).trim()) sourceRequired();
      source = source.slice(0, start) + source.slice(oldValue[2]);
    }
    doc.delete(original);
  } else {
    if (pair && original !== key) {
      if (!isScalar(pair.key)) sourceRequired();
      pair.key.value = key;
    }
    if (!unchanged) {
      if (isSeq(node) && Array.isArray(value)) {
        node.items.splice(value.length);
        value.forEach((v, i) => node.set(i, v));
      } else if (isMap(node) && node.flow) {
        doc.set(key, doc.createNode(value, { flow: true }));
      } else doc.set(key, value);
    }
    const printed = doc.toString({ lineWidth: 0 });
    const output = readProperties(printed).contents;
    if (!isMap(output)) sourceRequired();
    const next = output.items.find(p => isScalar(p.key) && p.key.value === key);
    const newKey = isScalar(next?.key) ? next.key.range : null;
    const newValue = isNode(next?.value) ? next.value.range : null;
    if (!newKey || !newValue) sourceRequired();
    if (!pair) {
      if (map?.flow) {
        if (!map.range) sourceRequired();
        const end = map.range[1] - 1;
        const left = source.slice(0, end);
        const separator = /[,{]\s*$/.test(left) ? '' : ', ';
        source = left + separator + printed.slice(newKey[0], newValue[1]) + source.slice(end);
      } else {
        const entry = printed.slice(newKey[0], newValue[2]);
        source = (parsed.rawYaml ? source : '') + entry;
      }
    } else {
      if (!oldKey || !oldValue) sourceRequired();
      if (!unchanged) {
        // Two distinct decimals may map to the same JS number. An explicit
        // change to a representable value must still replace the old literal.
        let replacement = replaceNumber && typeof value === 'number'
          ? String(value) : printed.slice(newValue[0], newValue[1]);
        // Block scalar and block sequence ranges include their final newline.
        const hadBreak = source[oldValue[1] - 1] === '\n';
        if (hadBreak && !replacement.endsWith('\n')) replacement += '\n';
        if (!hadBreak && replacement.endsWith('\n')) replacement = replacement.slice(0, -1);
        source = source.slice(0, oldValue[0]) + replacement + source.slice(oldValue[1]);
      }
      if (original !== key) {
        source = source.slice(0, oldKey[0]) + printed.slice(newKey[0], newKey[1]) + source.slice(oldKey[1]);
      }
    }
  }

  const yaml = source.replace(/\n$/, '');
  if (/^(?:\{\s*\})?$/.test(yaml.trim()) && map?.items.length === 0) return parsed.body;
  const header = yamlHeader(yaml, parsed.fenceAtEof);
  const actual = readProperties(yaml).toJS() ?? {};
  if (JSON.stringify(actual) !== JSON.stringify(doc.toJS())) sourceRequired();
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
