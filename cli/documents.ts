import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { createPatch } from 'diff';
import { parseFrontmatter, editProperty, propertyValue, type PropertyKind } from '../src/lib/frontmatter.ts';
import { diskSnapshot, diskText } from '../src/lib/lineEndings.ts';
import { parseBlocks } from '../src/lib/markdownBlocks.ts';
import { CommandError, documentPath, invalid, native, utf8 } from './io.ts';

export const hash = (raw: string) => 'sha256:' + createHash('sha256').update(raw).digest('hex');
export const normalize = (raw: string) => raw.replace(/\r\n?/g, '\n');

export function snapshot(root: string, input: string) {
  const path = documentPath(root, input);
  const raw = utf8(readFileSync(path));
  return { path, hash: hash(raw), ...diskSnapshot(raw) };
}

type Snapshot = ReturnType<typeof snapshot>;
type Change = { dryRun?: boolean; diff?: boolean; ifMatch?: string };

export function checkVersion(doc: Snapshot, change: Change) {
  if (change.ifMatch !== undefined && change.ifMatch !== doc.hash) {
    throw new CommandError('DOCUMENT_CONFLICT', 'File changed. Read the latest version before editing.');
  }
}

export async function publish(doc: Snapshot, next: string, change: Change, create = false) {
  const content = await diskText(doc, next);
  const changed = create || content !== doc.savedDisk;
  const { path } = doc;
  const diff = change.diff ? createPatch(basename(path), doc.savedDisk, content) : undefined;
  if (changed && !change.dryRun) {
    native(create ? { method: 'create', path, content }
      : { method: 'save', path, expected: doc.savedDisk, content });
  }
  const nextHash = hash(content);
  return {
    path, changed, dryRun: !!change.dryRun, written: changed && !change.dryRun,
    hash: change.dryRun ? (create ? null : doc.hash) : nextHash, nextHash, diff,
  };
}

export function create(root: string, change: Change & { path: string; title?: string; text?: string }) {
  const path = documentPath(root, change.path, true);
  if (change.title && /[\r\n]/.test(change.title)) invalid('Title must be one line');
  const content = (change.title ? '# ' + change.title + '\n\n' : '') + normalize(change.text ?? '');
  return publish({ path, hash: '', ...diskSnapshot('') }, content, change, true);
}

function properties(text: string) {
  const parsed = parseFrontmatter(text);
  if (!parsed.hasFrontmatter && /^---[ \t]*\n[^\n]+:/.test(text)) {
    throw new CommandError('INVALID_FRONTMATTER', 'Possible unterminated YAML header. Check the closing --- line.');
  }
  if (parsed.parseError) throw new CommandError('INVALID_FRONTMATTER', parsed.parseError);
  return parsed;
}

export function getProperties(text: string, key?: string) {
  const { hasFrontmatter, data } = properties(text);
  if (key !== undefined) {
    if (!Object.hasOwn(data, key)) throw new CommandError('PROPERTY_NOT_FOUND', key);
    return { key, value: data[key] };
  }
  return { hasFrontmatter, properties: data };
}

export function changeProperty(text: string, key: string, input?: string, kind: PropertyKind = 'text') {
  const parsed = properties(text);
  if (input === undefined && !Object.hasOwn(parsed.data, key)) throw new CommandError('PROPERTY_NOT_FOUND', key);
  if (kind === 'boolean' && input !== 'true' && input !== 'false') invalid('Expected true or false');
  try {
    let value;
    if (kind === 'list' && input !== undefined) {
      value = JSON.parse(input);
      if (!Array.isArray(value) || !value.every(s => typeof s === 'string' && !/[\r\n]/.test(s))) {
        invalid('Expected a JSON array of single-line strings');
      }
    } else if (input !== undefined) value = propertyValue(kind, input);
    return editProperty(parsed, key, value);
  } catch (e) {
    invalid(e instanceof Error ? e.message : 'Invalid property');
  }
}

type Selector = { heading?: string; line?: number };

export function blocks(text: string) {
  return parseBlocks(text, parseFrontmatter(text, false));
}

// Include nested sections, but never consume the next peer/ancestor or the heading itself.
export function section(text: string, selector: Selector) {
  if (!selector.heading && !selector.line) invalid('Specify --heading or --line');
  const parsed = blocks(text);
  const matches = parsed.headings.filter(h =>
    (selector.heading === undefined || h.label === selector.heading) &&
    (selector.line === undefined || h.line === selector.line));
  if (!matches.length) throw new CommandError('SECTION_NOT_FOUND', 'No matching heading');
  if (matches.length > 1) throw new CommandError('AMBIGUOUS_HEADING', 'Specify --line from outline');
  const heading = matches[0];
  const index = parsed.headings.indexOf(heading);
  const block = parsed.blocks.find(b => b.headingIndex === index)!;
  const sibling = parsed.headings.slice(index + 1).find(h => h.level <= heading.level);
  const lines = text.split('\n');
  const start = lines.slice(0, block.endLine).join('\n').length;
  const end = sibling?.line ? lines.slice(0, sibling.line - 1).join('\n').length + 1 : text.length;
  const content = text.slice(start + 1, end);
  return {
    heading, content,
    replace(input: string) {
      let body = normalize(input);
      if (sibling && body && !body.endsWith('\n')) body += '\n';
      const result = text.slice(0, start) + (body || sibling || text[start] === '\n' ? '\n' : '') + body + text.slice(end);
      // An unclosed fence in the replacement must not hide a following section.
      if (sibling && !blocks(result).headings.some(h => h.label === sibling.label &&
        h.line === block.endLine + body.split('\n').length)) invalid('Replacement hides the next heading');
      return result;
    },
  };
}
