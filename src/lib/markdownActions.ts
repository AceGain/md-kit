import type { ActionPayload, EditorAction } from './editorActions.ts';

export interface MarkdownEdit { from: number; to: number; insert: string; anchor: number; head: number }

function destination(url: string) {
  return url.trim().replace(/\\/g, '/').replace(/ /g, '%20')
    .replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/</g, '%3C').replace(/>/g, '%3E');
}
function label(text: string) { return text.replace(/[\\[\]]/g, '\\$&'); }

export function markdownAction(text: string, from: number, to: number, action: EditorAction, payload?: ActionPayload): MarkdownEdit | null {
  const selected = text.slice(from, to);
  const replace = (insert: string, start = 0, end = insert.length): MarkdownEdit =>
    ({ from, to, insert, anchor: from + start, head: from + end });
  if (action === 'inlineCode') {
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
    const content = (selected || '代码').replace(/\n/g, ' ');
    const fence = '`'.repeat(Math.max(0, ...(content.match(/`+/g) ?? []).map((run) => run.length)) + 1);
    const padding = content.startsWith('`') || content.endsWith('`') || /^ .* $/.test(content) ? ' ' : '';
    return replace(fence + padding + content + padding + fence, fence.length + padding.length, fence.length + padding.length + content.length);
  }
  const mark = action === 'bold' ? '**' : action === 'italic' ? '*' : action === 'strikethrough' ? '~~' : '';
  if (mark) {
    const isMarked = (before: string, after: string) => {
      if (action === 'strikethrough') return before.endsWith(mark) && after.startsWith(mark);
      const left = before.match(/\*+$/)?.[0].length ?? 0;
      const right = after.match(/^\*+/)?.[0].length ?? 0;
      return action === 'bold' ? left >= 2 && right >= 2 : left % 2 === 1 && right % 2 === 1;
    };
    const includesMarkers = action === 'strikethrough'
      ? selected.startsWith(mark) && selected.endsWith(mark)
      : isMarked(selected.match(/^\*+/)?.[0] ?? '', selected.match(/\*+$/)?.[0] ?? '');
    if (selected.length > mark.length * 2 && includesMarkers) {
      return replace(selected.slice(mark.length, -mark.length));
    }
    if (isMarked(text.slice(0, from), text.slice(to))) {
      return { from: from - mark.length, to: to + mark.length, insert: selected, anchor: from - mark.length, head: to - mark.length };
    }
    const content = selected || '文字';
    return replace(mark + content + mark, mark.length, mark.length + content.length);
  }
  if (action === 'link' || action === 'image') {
    if (!payload?.url.trim()) return null;
    const content = label(payload.text || selected || (action === 'image' ? '图片说明' : '链接文字'));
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
    table: '| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |',
    codeBlock: codeFence + '\n' + (selected || '代码') + '\n' + codeFence,
    math: '$$\n' + (selected || 'E = mc^2') + '\n$$',
    mermaid: '```mermaid\ngraph TD\n  A[开始] --> B[结束]\n```',
    hr: '---',
  };
  const snippet = snippets[action];
  if (!snippet) return null;
  const before = from > 0 && !text.slice(0, from).endsWith('\n\n')
    ? (text[from - 1] === '\n' ? '\n' : '\n\n') : '';
  const after = to < text.length && !text.slice(to).startsWith('\n\n')
    ? (text[to] === '\n' ? '\n' : '\n\n') : '\n\n';
  return replace(before + snippet + after, before.length, before.length + snippet.length);
}
