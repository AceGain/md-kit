import { t } from '../i18n/index.ts';
import { parser, Strikethrough } from '@lezer/markdown';
import type { ActionPayload, EditorAction } from './editorActions.ts';

export interface MarkdownEdit { from: number; to: number; insert: string; anchor: number; head: number }

function destination(url: string) {
  return url.trim().replace(/\\/g, '/').replace(/ /g, '%20')
    .replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/</g, '%3C').replace(/>/g, '%3E');
}
function label(text: string) { return text.replace(/[\\[\]]/g, '\\$&'); }

const inlineParser = parser.configure(Strikethrough);

// Remove only delimiters paired by the Markdown grammar. Selecting two
// independent spans must never strip just the first and last marker.
function toggleMark(text: string, from: number, to: number, mark: string): MarkdownEdit | null {
  const selected = text.slice(from, to);
  const content = selected.trim();
  if (selected && !content) return null;
  from += selected.length - selected.trimStart().length;
  to = from + content.length;

  const start = from === 0 ? 0 : text.lastIndexOf('\n', from - 1) + 1;
  const end = text.indexOf('\n', to);
  const line = text.slice(start, end < 0 ? undefined : end);
  const kind = mark === '**' ? 'StrongEmphasis' : mark === '*' ? 'Emphasis' : 'Strikethrough';
  const ranges: { left: number; right: number; size: number }[] = [];
  if (content && /[*_~]/.test(line)) {
    inlineParser.parse(line).iterate({
      enter(ref) {
        if (ref.name !== kind) return;
        const left = start + ref.from;
        const right = start + ref.to;
        const size = ref.node.firstChild!.to - ref.from;
        const inside = left >= from && right <= to;
        // A selection may exclude the delimiters, including the inner pair
        // of a combined bold/italic span.
        const surrounds = left + size <= from && right - size >= to &&
          /^[*_~]*$/.test(text.slice(left + size, from)) &&
          /^[*_~]*$/.test(text.slice(to, right - size));
        if (inside || surrounds) {
          ranges.push({ left, right, size });
          return false;
        }
      },
    });
  }
  if (ranges.length) {
    const first = ranges[0];
    const last = ranges[ranges.length - 1];
    if (first.left <= from && last.right >= to) {
      let insert = '';
      let pos = first.left;
      for (const { left, right, size } of ranges) {
        insert += text.slice(pos, left) + text.slice(left + size, right - size);
        pos = right;
      }
      const inset = Math.max(0, from - first.left - first.size);
      return { from: first.left, to: last.right, insert,
        anchor: first.left + inset, head: first.left + insert.length - Math.max(0, last.right - to - last.size) };
    }
  }
  const value = content || t($ => $.editor.text);
  const anchor = from + mark.length;
  return { from, to, insert: mark + value + mark, anchor, head: anchor + value.length };
}

export function markdownAction(text: string, from: number, to: number, action: EditorAction, payload?: ActionPayload): MarkdownEdit | null {
  const selected = text.slice(from, to);
  const replace = (insert: string, start = 0, end = insert.length): MarkdownEdit =>
    ({ from, to, insert, anchor: from + start, head: from + end });
  if (action === 'inlineCode') {
    if (/[\r\n]/.test(selected)) return null;
    const wrapped = selected.match(/^(`+)([\s\S]*?)\1$/);
    if (wrapped && !wrapped[2].startsWith('`') && !wrapped[2].endsWith('`')) {
      const content = wrapped[2];
      return replace(content.startsWith(' ') && content.endsWith(' ') && /\S/.test(content) ? content.slice(1, -1) : content);
    }
    const before = text.slice(0, from).match(/(`+)( ?)$/);
    const after = text.slice(to).match(/^( ?)(`+)/);
    if (before && after && before[1] === after[2] && before[2] === after[1]) {
      return { from: from - before[0].length, to: to + after[0].length, insert: selected, anchor: from - before[0].length, head: to - before[0].length };
    }
    const content = selected || t($ => $.editor.code);
    const fence = '`'.repeat(Math.max(0, ...(content.match(/`+/g) ?? []).map((run) => run.length)) + 1);
    const padding = content.startsWith('`') || content.endsWith('`') || /^ .* $/.test(content) ? ' ' : '';
    return replace(fence + padding + content + padding + fence, fence.length + padding.length, fence.length + padding.length + content.length);
  }
  const mark = action === 'bold' ? '**' : action === 'italic' ? '*' : action === 'strikethrough' ? '~~' : '';
  if (mark) return toggleMark(text, from, to, mark);
  if (action === 'link' || action === 'image') {
    if (!payload?.url.trim()) return null;
    const content = label(payload.text || selected || (action === 'image' ? t($ => $.editor.caption) : t($ => $.editor.linkText)));
    return replace(`${action === 'image' ? '!' : ''}[${content}](${destination(payload.url)})`);
  }
  if (action === 'paragraph' || action.startsWith('heading') || action === 'bulletList' || action === 'orderedList' || action === 'taskList' || action === 'blockquote') {
    const start = from === 0 ? 0 : text.lastIndexOf('\n', from - 1) + 1;
    const last = to > from && text[to - 1] === '\n' ? to - 1 : to;
    const lineEnd = text.indexOf('\n', last);
    const end = lineEnd < 0 ? text.length : lineEnd;
    const lines = text.slice(start, end).split('\n');
    const pattern = action === 'taskList' ? /^(\s*)(?:[-+*]|\d+[.)])\s+\[[ xX]\]\s+/
      : action === 'bulletList' ? /^(\s*)[-+*] (?!\[[ xX]\] )/
      : action === 'orderedList' ? /^(\s*)\d+[.)] (?!\[[ xX]\] )/ : /^(\s*)> ?/;
    const toggleOff = !action.startsWith('heading') && action !== 'paragraph' && lines.every((line) => pattern.test(line));
    const insert = lines.map((line, index) => {
      if (action === 'paragraph' || action.startsWith('heading')) {
        const content = line.replace(/^ {0,3}#{1,6}\s+/, '');
        return (action === 'paragraph' ? '' : '#'.repeat(Number(action.slice(7))) + ' ') + content;
      }
      if (toggleOff) return line.replace(pattern, '$1');
      if (action === 'blockquote') return '> ' + line;
      if (action === 'taskList' && pattern.test(line)) return line;
      return line.replace(/^(\s*)(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '$1')
        .replace(/^(\s*)/, `$1${action === 'taskList' ? '- [ ] ' : action === 'bulletList' ? '- ' : `${index + 1}. `}`);
    }).join('\n');
    return { from: start, to: end, insert, anchor: start, head: start + insert.length };
  }
  const codeFence = '`'.repeat(Math.max(3, ...(selected.match(/`+/g) ?? []).map((run) => run.length + 1)));
  const snippets: Partial<Record<EditorAction, string>> = {
    table: t($ => $.editor.tableExample),
    codeBlock: codeFence + '\n' + (selected || t($ => $.editor.code)) + '\n' + codeFence,
    math: '$$\n' + (selected || 'E = mc^2') + '\n$$',
    mermaid: t($ => $.editor.mermaidExample),
    hr: '---',
  };
  const snippet = snippets[action];
  if (!snippet) return null;
  const before = from > 0 && !text.slice(0, from).endsWith('\n\n')
    ? (text[from - 1] === '\n' ? '\n' : '\n\n') : '';
  const after = text.startsWith('\n\n', to) ? '' : text[to] === '\n' ? '\n' : '\n\n';
  return replace(before + snippet + after, before.length, before.length + snippet.length);
}
