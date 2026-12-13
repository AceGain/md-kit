import type { MarkdownSourceState } from '@milkdown/kit/core';
import type { RemarkParser, Serializer } from '@milkdown/kit/transformer';
import type { Node } from '@milkdown/kit/prose/model';

type Source = NonNullable<MarkdownSourceState['current']>;
const editableBlocks = new Set([
  'paragraph', 'bullet_list', 'ordered_list', 'table', 'code_block', 'blockquote',
]);

export interface BlockCodec {
  parse: (markdown: string) => Node;
  remark: RemarkParser;
  serialize: Serializer;
  removedRows: WeakMap<Node, string>;
}

// ProseMirror shares unchanged nodes between revisions. Compare the entire
// debounced edit, including transactions that did not move the selection.
export function changedBlocks(before: Node, after: Node): number[] | null {
  if (before.childCount !== after.childCount) return null;
  const changed: number[] = [];
  for (let i = 0; i < before.childCount; i++) {
    const old = before.child(i);
    const node = after.child(i);
    if (old.eq(node)) continue;
    if (!editableBlocks.has(old.type.name) || !old.sameMarkup(node)) return null;
    // Each patch shifts the following ranges. Bound this work for bulk edits.
    if (changed.length >= 8) return null;
    changed.push(i);
  }
  return changed.length ? changed : null;
}

// Keep delimiters, indentation and escapes in the edited paragraph as well.
// Only splice a literal text run with an unambiguous source position.
function editText(raw: string, before: Node, after: Node, cell = false) {
  const encode = (text: string) => cell ? text.replace(/\|/g, '\\|') : text;
  if (cell && !before.childCount && after.childCount === 1 && after.firstChild?.text) {
    // A remark cell range can include a leading pipe and the final closing pipe.
    const start = raw.startsWith('|') ? 1 : 0;
    return raw.slice(0, start) + encode(after.firstChild.text) + raw.slice(start);
  }
  if (!after.childCount && before.childCount === 1 && before.firstChild?.text) {
    return raw.replace(encode(before.firstChild.text), '');
  }
  if (before.childCount !== after.childCount) return null;
  let result: string | null = null;
  for (let i = 0; i < before.childCount; i++) {
    const old = before.child(i);
    const node = after.child(i);
    if (old.eq(node)) continue;
    if (result !== null || !old.text || !node.text || !old.sameMarkup(node)) return null;
    const literal = encode(old.text);
    const start = raw.indexOf(literal);
    if (start < 0 || raw.lastIndexOf(literal) !== start) return null;
    result = raw.slice(0, start) + encode(node.text) + raw.slice(start + literal.length);
  }
  return result;
}

// The fence language, metadata, marker, and trailing whitespace belong to
// the source. Grow both fences if the new content could close them early.
function editFence(raw: string, before: Node, after: Node) {
  const first = raw.indexOf('\n');
  const last = raw.lastIndexOf('\n');
  const open = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(raw.slice(0, first));
  const close = /^( {0,3})(`{3,}|~{3,})([ \t]*)$/.exec(raw.slice(last + 1));
  if (!open || !close || open[2][0] !== close[2][0] || close[2].length < open[2].length) return null;

  const indent = open[1];
  const lines = before.textContent.split('\n');
  const inner = raw.slice(first + 1, last);
  if (first < 0 || last < first) return null;
  if (lines.map(line => line && indent + line).join('\n') !== inner) return null;
  let length = open[2].length;
  const content = after.textContent.split('\n').map(line => {
    const fence = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
    if (fence?.[0] === open[2][0]) length = Math.max(length, fence.length + 1);
    return line && indent + line;
  }).join('\n');
  const marker = open[2][0].repeat(length);
  const end = close[2].length < length ? marker : close[2];
  return indent + marker + open[3] + '\n' + (content ? content + '\n' : '') + close[1] + end + close[3];
}

interface RangeNode {
  type: string;
  children?: readonly RangeNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

// For a contiguous insertion or deletion keep every surviving row verbatim.
// Only the new items need the serializer. Table separator lines have no PM row.
function editRows(raw: string, before: Node, after: Node, tree: RangeNode, codec: BlockCodec) {
  const rows = tree.children;
  if (!rows || rows.length !== before.childCount || !['list', 'table'].includes(tree.type)) return null;
  const delta = after.childCount - before.childCount;
  const count = Math.min(before.childCount, after.childCount);
  // Equal rows may have different padding. Reserve the actual surviving
  // suffix before matching by content, including when undo reinserts a row.
  const removed = Math.max(0, -delta);
  const addedCount = Math.max(0, delta);
  let limit = count;
  while (limit > 0 && before.child(limit - 1 + removed) === after.child(limit - 1 + addedCount)) {
    limit--;
  }
  let start = 0;
  while (start < limit && before.child(start).eq(after.child(start))) start++;
  if (tree.type === 'table' && start === 0) return null;
  for (let i = start; i < limit; i++) {
    if (!before.child(i + removed).eq(after.child(i + addedCount))) return null;
  }

  const at = (i: number) => i === rows.length ? raw.length : rows[i].position?.start.offset;
  const from = at(start);
  if (from == null) return null;
  const separator = before.attrs.spread ? '\n\n' : '\n';
  if (delta < 0) {
    const end = at(start - delta);
    if (end == null) return null;
    // History retains the deleted nodes. Reuse their original spelling on
    // undo without keeping either the nodes or a whole document alive here.
    for (let i = start; i < start + removed; i++) {
      const row = rows[i].position;
      if (row?.start.offset != null && row.end.offset != null) {
        codec.removedRows.set(before.child(i), raw.slice(row.start.offset, row.end.offset));
      }
    }
    const prefix = raw.slice(0, from);
    return end === raw.length ? prefix.replace(/\n+$/, '') : prefix + raw.slice(end);
  }

  const insert = (added: string) => from === raw.length
    ? raw + separator + added
    : raw.slice(0, from) + added + separator + raw.slice(from);
  const restored = Array.from({ length: delta }, (_, i) => codec.removedRows.get(after.child(start + i)));
  if (restored.every(line => line != null)) return insert(restored.join(separator));

  const normalized = codec.serialize(after.type.schema.topNodeType.create(null, after));
  const fresh = codec.remark.parse(normalized).children[0];
  if (!fresh || fresh.type !== tree.type || !('children' in fresh) ||
      fresh.children.length !== after.childCount) return null;
  const first = fresh.children[start].position?.start.offset;
  const last = fresh.children[start + delta - 1].position?.end.offset;
  if (first == null || last == null) return null;
  return insert(normalized.slice(first, last));
}

// Use remark's source positions instead of looking for a cell's text in the
// whole table. A repeated value or an escaped separator must not shift edits.
function editContainer(raw: string, before: Node, after: Node, codec: BlockCodec) {
  const tree = codec.remark.parse(raw).children[0];
  if (!tree) return null;
  if (before.childCount !== after.childCount) return editRows(raw, before, after, tree, codec);
  const edits: { from: number; to: number; text: string }[] = [];

  function visit(old: Node, node: Node, part: RangeNode): boolean {
    if (old.eq(node)) return true;
    const from = part.position?.start.offset;
    const to = part.position?.end.offset;
    if (from == null || to == null || old.type !== node.type) return false;
    const slice = raw.slice(from, to);
    const cell = part.type === 'tableCell';
    if (old.isTextblock || cell) {
      if (cell && (old.childCount !== 1 || node.childCount !== 1)) return false;
      const text = old.type.name === 'code_block'
        ? editFence(slice, old, node)
        : editText(slice, cell ? old.child(0) : old, cell ? node.child(0) : node, cell);
      if (text == null) return false;
      edits.push({ from, to, text });
      return true;
    }
    if (part.type === 'listItem' && old.attrs.checked !== node.attrs.checked) {
      const prefix = /^(?:[-+*]|\d+[.)])[ \t]+\[(?=[ xX]\])/.exec(slice);
      if (!prefix || typeof node.attrs.checked !== 'boolean') return false;
      const at = from + prefix[0].length;
      edits.push({ from: at, to: at + 1, text: node.attrs.checked ? 'x' : ' ' });
    }
    const children = part.children;
    if (!children || children.length !== old.childCount || old.childCount !== node.childCount) return false;
    return children.every((child, i) => visit(old.child(i), node.child(i), child));
  }

  if (!visit(before, after, tree) || !edits.length) return null;
  let start = 0;
  let text = '';
  for (const edit of edits) {
    if (edit.from < start) return null;
    text += raw.slice(start, edit.from) + edit.text;
    start = edit.to;
  }
  return text + raw.slice(start);
}

// In GFM, a data row occupies exactly one line. Validate the changed
// rows with the original header and alignment. Unchanged rows share their
// old nodes and retain their raw bytes. Keep the amount of parse work bounded.
function editTableRows(raw: string, before: Node, after: Node, codec: BlockCodec) {
  if (before.childCount !== after.childCount || !before.child(0).eq(after.child(0))) return null;
  const indices: number[] = [];
  for (let i = 1; i < before.childCount; i++) {
    if (before.child(i).eq(after.child(i))) continue;
    if (indices.length >= 8) return null;
    indices.push(i);
  }
  if (!indices.length) return null;

  const lines = raw.split('\n');
  if (lines.length !== before.childCount + 1) return null;
  const rows = indices.map(i => lines[i + 1]);
  // Retain a leading pipe, so edits cannot introduce a block boundary.
  if (!rows.every(row => row.startsWith('|'))) return null;
  const head = lines[0] + '\n' + lines[1] + '\n';
  const compact = head + rows.join('\n');
  const sample = codec.parse(compact);
  const table = sample.firstChild;
  if (sample.childCount !== 1 || !table || !table.sameMarkup(before) ||
      table.childCount !== indices.length + 1 || !table.child(0).eq(before.child(0))) return null;
  let content = table.content;
  for (const [j, i] of indices.entries()) {
    if (!table.child(j + 1).eq(before.child(i))) return null;
    content = content.replaceChild(j + 1, after.child(i));
  }
  const target = table.copy(content);
  const candidate = editContainer(compact, table, target, codec);
  if (!candidate?.startsWith(head)) return null;
  const updated = candidate.slice(head.length).split('\n');
  if (updated.length !== indices.length || !updated.every(row => row.startsWith('|'))) return null;
  const parsed = codec.parse(candidate);
  if (parsed.childCount !== 1 || !target.eq(parsed.child(0))) return null;
  indices.forEach((i, j) => { lines[i + 1] = updated[j]; });
  return lines.join('\n');
}

// Unindented fenced code is literal. Verify the original payload and
// unchanged fence attributes instead of reparsing thousands of lines.
// Ambiguous endings and fence collisions use the full fence editor below.
function editLiteralCode(raw: string, before: Node, after: Node) {
  const first = raw.indexOf('\n');
  const last = raw.lastIndexOf('\n');
  if (first < 3 || last <= first || after.childCount !== 1 ||
      !after.firstChild?.isText || after.firstChild.marks.length) return null;
  const open = /^(`{3,}|~{3,})/.exec(raw);
  const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(raw.slice(last + 1));
  if (!open || !close || open[1][0] !== close[1][0] || close[1].length < open[1].length ||
      raw.slice(first + 1, last) !== before.textContent) return null;
  const content = after.firstChild.text!;
  if (/[\r\0]/.test(content) || /^ {0,3}(?:`{3,}|~{3,})[ \t]*$/m.test(content)) return null;
  return raw.slice(0, first + 1) + content + raw.slice(last);
}

// Keep the parser's nodes for untouched blocks. The view can have generated
// attributes (e.g. heading IDs) that would fail Milkdown's source validation.
export function replaceSourceBlock(
  source: Source,
  index: number,
  node: Node,
  markdown: string,
): Source | null {
  const block = source.blocks?.[index];
  if (!source.blocks || !block) return null;
  const delta = markdown.length - source.source.length;
  return {
    source: markdown,
    doc: source.doc.copy(source.doc.content.replaceChild(index, node)),
    blocks: source.blocks.map((b, i) => !b || i < index ? b : {
      ...b, from: i === index ? b.from : b.from + delta, to: b.to + delta,
    }),
    detached: source.detached.map((d) => d.from < block.to ? d : {
      ...d, from: d.from + delta, to: d.to + delta,
    }),
  };
}

export function patchPreviewBlock(
  source: Source,
  before: Node,
  doc: Node,
  index: number,
  codec: BlockCodec,
): Source | null {
  const { blocks, detached, source: markdown } = source;
  const block = blocks?.[index];
  if (!blocks || !block || block.requires.length || !before.child(index).eq(source.doc.child(index))) {
    return null;
  }
  // Crepe may append an empty paragraph after a table or code block.
  // This editing placeholder has no source range of its own.
  const tail = before.lastChild;
  if (blocks.length !== before.childCount &&
      !(blocks.length + 1 === before.childCount && tail?.type.name === 'paragraph' && !tail.content.size)) {
    return null;
  }

  const { from, to } = block;
  if ((from > 0 && markdown.slice(from - 2, from) !== '\n\n') ||
      (to < markdown.length && !markdown.startsWith('\n\n', to) && markdown.slice(to) !== '\n')) {
    return null;
  }
  const raw = markdown.slice(from, to);
  const node = doc.child(index);
  const old = before.child(index);
  let text: string | null;
  try {
    if (raw.length >= 4096 && (old.type.name === 'code_block' ||
        old.type.name === 'table')) {
      const updated = old.type.name === 'code_block'
        ? editLiteralCode(raw, old, node)
        : editTableRows(raw, old, node, codec);
      if (updated != null && (old.type.name === 'code_block' || !detached.length || !updated.includes('['))) {
        return replaceSourceBlock(source, index, node, markdown.slice(0, from) + updated + markdown.slice(to));
      }
    }
    switch (old.type.name) {
      case 'paragraph':
        text = editText(raw, old, node);
        if (text && /[\r\n]/.test(text)) return null;
        break;
      case 'code_block':
        text = editFence(raw, old, node);
        break;
      default:
        text = editContainer(raw, old, node, codec);
    }
    if (!text) return null;
    if (detached.length && old.type.name !== 'code_block') {
      // A reference resolved by another block cannot be validated in isolation.
      const withoutTasks = text.replace(/^([ \t]*(?:[-+*]|\d+[.)])[ \t]+)\[[xX ]\](?=[ \t])/gm, '$1');
      if (withoutTasks.includes('[')) return null;
    }
    // General patches must recreate the whole block, including all marks,
    // nesting, cell alignment, and whitespace in code.
    const parsed = codec.parse(text);
    if (parsed.childCount !== 1 || !node.eq(parsed.child(0))) return null;
  } catch {
    return null;
  }

  return replaceSourceBlock(source, index, node, markdown.slice(0, from) + text + markdown.slice(to));
}
