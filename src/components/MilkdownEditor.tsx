import { characterCount } from '../lib/textCount';
import { memo, useLayoutEffect, useRef, useState } from 'react';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { useToast } from '@astryxdesign/core/Toast';
import { Crepe } from '@milkdown/crepe';
import { setCodeMirrorTheme } from '@milkdown/crepe/feature/code-mirror';
import { editorViewCtx, markdownSourceKey, parserCtx, remarkCtx, serializerCtx, sourceParserCtx, transactionOriginMeta } from '@milkdown/kit/core';
import { computeDocDiff } from '@milkdown/kit/prose';
import { trailingConfig } from '@milkdown/kit/plugin/trailing';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { callCommand, insert, setMarkdown, $prose } from '@milkdown/kit/utils';
import {
  toggleStrongCommand, toggleEmphasisCommand, toggleInlineCodeCommand,
  toggleBulletListCommand, toggleOrderedListCommand, toggleBlockquoteCommand,
  wrapInHeadingCommand, turnIntoTextCommand, createCodeBlockCommand,
  insertHrCommand, insertImageCommand, setLinkCommand,
} from '@milkdown/kit/preset/commonmark';
import { insertTableCommand, toggleTaskListCommand, toggleStrikethroughCommand } from '@milkdown/kit/preset/gfm';
import { undo, redo, undoDepth, redoDepth, closeHistory } from '@milkdown/kit/prose/history';
import { Step, StepResult } from '@milkdown/kit/prose/transform';
import { parseFrontmatter } from '../lib/frontmatter';
import { Plugin, TextSelection } from '@milkdown/kit/prose/state';
import { focusEditorActions, publishEditorActions, registerEditorActions, type EditorAction, type ActionPayload } from '../lib/editorActions';
import { changedBlocks, patchPreviewBlock, replaceSourceBlock } from '../lib/previewMarkdown';
import { registerEditor, useEditorStore } from '../store/useEditorStore';
import { restoredPosition, trackPosition } from '../store/updateSession';
import { languages } from '@codemirror/language-data';
import { oneDarkTheme } from '@codemirror/theme-one-dark';
import { editorHighlight } from '../themes/neutral/editorHighlight';
import { configureMarkdownExtensions } from '../lib/markdownExtensions';
import { renderMermaidDiagram } from '../lib/mermaidRenderer';
import {
  openExternalLink,
  resolveImageUrl,
  saveUploadedImage,
} from '../lib/tauri';
import type { CursorInfo, MarkdownExtensions } from '../types/editor';

// An isolated paragraph cannot change its neighbors. Use Milkdown's own source
// positions and parser, falling back to the full parser for structural changes.
function patchParagraph(crepe: Crepe, next: string, previous: string) {
  return crepe.editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const { state } = view;
    const source = markdownSourceKey.getState(state)?.current;
    if (!source?.blocks || source.source !== previous || source.detached.length) return false;
    let first = 0;
    while (first < previous.length && previous[first] === next[first]) first++;
    const index = source.blocks.findIndex((b) => b && b.from <= first && first <= b.to);
    const block = source.blocks[index];
    if (!block || index >= state.doc.childCount) return false;
    const old = state.doc.child(index);
    if (old.type.name !== 'paragraph' || !old.eq(source.doc.child(index))) return false;
    const delta = next.length - previous.length;
    const end = block.to + delta;
    if (end < first || previous.slice(block.to) !== next.slice(end)) return false;
    const text = next.slice(block.from, end);
    if (!text || /[\r\n]/.test(text) || !/^[\p{L}\p{N}]/u.test(text) ||
        (block.from > 0 && !previous.slice(0, block.from).endsWith('\n\n')) ||
        (end < next.length && !next.startsWith('\n\n', end) && next.slice(end) !== '\n')) {
      return false;
    }
    const parsed = ctx.get(parserCtx)(text);
    const replacement = parsed?.firstChild;
    if (parsed?.childCount !== 1 || replacement?.type !== old.type) return false;
    let pos = 0;
    for (let i = 0; i < index; i++) pos += state.doc.child(i).nodeSize;
    const tr = state.tr.replaceWith(pos, pos + old.nodeSize, replacement);
    const updated = replaceSourceBlock(source, index, replacement, next);
    if (!updated) return false;
    tr.setMeta(markdownSourceKey, { source: updated });
    view.dispatch(tr.setMeta('addToHistory', false).setMeta(transactionOriginMeta, 'source'));
    return true;
  });
}

const BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li, pre, tr, blockquote';
const BLOCK_TAGS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LI',
  'PRE',
  'TR',
  'BLOCKQUOTE',
]);

function countPrecedingLeafBlocks(
  proseEl: HTMLElement,
  targetBlock: HTMLElement,
): number {
  const walker = document.createTreeWalker(proseEl, NodeFilter.SHOW_ELEMENT);
  let count = 0;
  let node = walker.nextNode() as HTMLElement | null;
  while (node) {
    if (node === targetBlock) {
      return count;
    }
    if (BLOCK_TAGS.has(node.tagName)) {
      // Only count leaf block elements (skip containers whose direct/nested child is also a block)
      let hasChildBlock = false;
      let child = node.firstElementChild;
      while (child) {
        if (BLOCK_TAGS.has(child.tagName)) {
          hasChildBlock = true;
          break;
        }
        child = child.nextElementSibling;
      }
      if (!hasChildBlock) {
        count += 1;
      }
    }
    node = walker.nextNode() as HTMLElement | null;
  }
  return count;
}

function computeProseMirrorCursor(proseEl: HTMLElement): CursorInfo | null {
  const sel = window.getSelection();
  if (!sel || !sel.focusNode || !proseEl.contains(sel.focusNode)) {
    return null;
  }
  const selectedChars = sel.isCollapsed ? 0 : characterCount(sel.toString());
  const focusEl =
    sel.focusNode.nodeType === Node.ELEMENT_NODE
      ? (sel.focusNode as HTMLElement)
      : sel.focusNode.parentElement;
  const focusBlock = focusEl?.closest<HTMLElement>(BLOCK_SELECTOR) ?? null;

  let line = 1;
  let column = 1;

  if (focusBlock && proseEl.contains(focusBlock)) {
    line = countPrecedingLeafBlocks(proseEl, focusBlock) + 1;
    try {
      const range = document.createRange();
      range.setStart(focusBlock, 0);
      range.setEnd(sel.focusNode, sel.focusOffset);
      const parts = range.toString().split('\n');
      line += parts.length - 1;
      column = parts[parts.length - 1].length + 1;
    } catch {
      column = 1;
    }
  } else {
    try {
      const range = document.createRange();
      range.setStart(proseEl, 0);
      range.setEnd(sel.focusNode, sel.focusOffset);
      const parts = range.toString().split('\n');
      line = parts.length;
      column = parts[parts.length - 1].length + 1;
    } catch {
      // fallback
    }
  }

  return {
    line: Math.max(1, line),
    column: Math.max(1, column),
    selectedChars,
  };
}

interface MilkdownEditorProps {
  /** Body markdown (without YAML frontmatter) */
  bodyMarkdown: string;
  /** File path of the active document for resolving relative local images */
  filePath: string | null;
  /** Stable document identity across tab and mode changes. */
  docKey: string;
  isDark: boolean;
  spellCheck: boolean;
  onChange: (nextBodyMarkdown: string) => void;
  onCursorChange?: (info: CursorInfo) => void;
  onLayoutUpdated?: () => void;
}

// A newly mounted scroller already starts at zero. Writing scrollTop during
// the first layout effect forces layout before the editor has any content.
const usedScrollers = new WeakSet<HTMLElement>();

// Both content boxes exclude padding, so changing the writing space cannot
// change the fit decision. Count the prose's top inset but not its bottom one.
function observeWritingSpace(host: HTMLElement, scroller: HTMLElement, prose: HTMLElement) {
  const header = host.parentElement?.querySelector('.mdkit-yaml-preview');
  let headerHeight = 0;
  let available = 0;
  let height = 0;
  let frame = 0;
  const observer = new ResizeObserver(entries => {
    for (const { target, contentRect, borderBoxSize } of entries) {
      if (target === scroller) available = contentRect.height;
      else if (target === header) headerHeight = borderBoxSize[0].blockSize;
      else height = contentRect.y + contentRect.height;
    }
    // Padding changes resize the parent canvas observed by the outline and split panes.
    const fits = Math.round(headerHeight + height) <= Math.round(available);
    cancelAnimationFrame(frame);
    if (host.hasAttribute('data-fits-page') !== fits) {
      frame = requestAnimationFrame(() => host.toggleAttribute('data-fits-page', fits));
    }
  });
  if (header) observer.observe(header, { box: 'border-box' });
  observer.observe(scroller);
  observer.observe(prose);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
}

type ToolHint = { anchorRef: { current: HTMLElement }; content: string };

// Crepe mounts the controls lazily. Observe only direct children of the
// editor shell and toolbars, never changes inside the document.
function observeToolHints(root: HTMLElement, publish: (hints: ToolHint[]) => void) {
  const editor = root.querySelector('.milkdown')!;
  const observer = new MutationObserver(collect);
  function collect() {
    const hints: ToolHint[] = [];
    const strips = editor.querySelectorAll(':scope > .milkdown-toolbar, :scope > .milkdown-block-handle');
    for (const strip of strips) {
      observer.observe(strip, { childList: true });
      for (const item of strip.querySelectorAll<HTMLElement>('[data-toolbar-item], .operation-item')) {
        // Reuse Crepe's localized shortcut, suppressing the browser tooltip.
        if (item.title) {
          item.dataset.mdkitHint = item.title;
          item.removeAttribute('title');
        }
        const content = item.classList.contains('operation-item')
          ? (item.classList.contains('add') ? '插入内容块' : '拖动内容块')
          : item.dataset.mdkitHint ?? item.ariaLabel;
        if (!content) continue;
        hints.push({ anchorRef: { current: item }, content });
      }
    }
    publish(hints);
  }
  observer.observe(editor, { childList: true });
  collect();
  return () => observer.disconnect();
}

// A header has no ProseMirror positions. Record only its prefix in the native
// history so undo/redo stays ordered with body edits without reparsing the body.
class HeaderStep extends Step {
  readonly before: string;
  readonly after: string;
  constructor(before: string, after: string) {
    super();
    this.before = before;
    this.after = after;
  }
  apply(doc: ProseNode) { return StepResult.ok(doc); }
  invert() { return new HeaderStep(this.after, this.before); }
  map() { return this; }
  toJSON() { return { stepType: 'header', before: this.before, after: this.after }; }
}

function createSession(
  initial: MilkdownEditorProps,
  showToast: ReturnType<typeof useToast>,
  extensions: MarkdownExtensions,
) {
  const root = document.createElement('section');
  let props = initial;
  let attached = false;
  let ready = false;
  let syncing = false;
  let body = initial.bodyMarkdown;
  const removedRows = new WeakMap<ProseNode, string>();
  const placeholders = new WeakSet<ProseNode>();
  let pending: { commit: MilkdownEditorProps['onChange']; before: ProseNode } | null = null;
  let timer = 0;
  let scrollTop = 0;
  let clearCopyFeedback: (() => void) | undefined;

  // Crepe calls onCopy after the clipboard write, keeping focus on the button.
  function confirmCodeCopy() {
    if (!attached) return;
    clearCopyFeedback?.();
    const button = root.querySelector('.milkdown-code-block .copy-button:focus');
    const label = button?.lastChild;
    if (!button || !(label instanceof Text)) {
      showToast({ body: '代码已复制', uniqueID: 'code-copied' });
      return;
    }
    const original = label.data;
    label.data = '✓ 已复制';
    button.toggleAttribute('data-copied', true);
    const timeout = window.setTimeout(() => clearCopyFeedback?.(), 1500);
    clearCopyFeedback = () => {
      window.clearTimeout(timeout);
      label.data = original;
      button.removeAttribute('data-copied');
      clearCopyFeedback = undefined;
    };
  }

  const layout = () => {
    if (attached) props.onLayoutUpdated?.();
  };

  // Crepe refreshes previews on text/language edits only. Key callbacks by the
  // mounted SVG so deleted blocks don't retain their Vue view or source.
  const diagrams = new WeakMap<Element, () => void>();
  async function renderDiagram(content: string, apply: (html: string) => void, previous?: Element) {
    const dark = props.isDark;
    const { id, html, afterMount } = await renderMermaidDiagram(content, dark);
    if (previous && !root.contains(previous)) return;
    if (dark !== props.isDark) {
      void renderDiagram(content, apply, previous);
      return;
    }
    apply(html);
    requestAnimationFrame(() => {
      const svg = id && root.querySelector('#' + id);
      if (svg) {
        const refresh = () => void renderDiagram(content, apply, svg);
        diagrams.set(svg, refresh);
        if (dark !== props.isDark) return refresh();
      }
      afterMount?.();
      layout();
    });
  }

  const upload = async (file: File) => {
    try {
      return await saveUploadedImage(props.filePath, file, useEditorStore.getState().settings.defaultAssetsDir);
    } catch (error) {
      showToast({ type: 'error', body: '图片保存失败，' + String(error) });
      throw error;
    }
  };

  const crepe = new Crepe({
    root,
    defaultValue: body,
    preserveSource: true,
    features: {
      // LaTeX and Mermaid use the code block view even without syntax colors.
      [Crepe.Feature.CodeMirror]: true,
      [Crepe.Feature.ListItem]: true,
      [Crepe.Feature.LinkTooltip]: true,
      [Crepe.Feature.Cursor]: true,
      [Crepe.Feature.ImageBlock]: true,
      [Crepe.Feature.BlockEdit]: true,
      [Crepe.Feature.Toolbar]: true,
      [Crepe.Feature.Placeholder]: true,
      [Crepe.Feature.Table]: extensions.tables,
      [Crepe.Feature.Latex]: extensions.math,
    },
    featureConfigs: {
      [Crepe.Feature.ListItem]: {
        // CSS paints the box on device pixels. Only the tick needs antialiasing.
        checkBoxUncheckedIcon: '<svg aria-hidden="true" viewBox="0 0 16 16"></svg>',
        checkBoxCheckedIcon: `<svg aria-hidden="true" viewBox="0 0 16 16">
          <path d="M3.5 8 6.5 11 12.5 5" fill="none" stroke="currentColor"
            stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>`,
      },
      [Crepe.Feature.Toolbar]: {
        boldLabel: '加粗',
        italicLabel: '斜体',
        strikethroughLabel: '删除线',
        codeLabel: '行内代码',
        latexLabel: '行内公式',
        linkLabel: '插入链接',
      },
      [Crepe.Feature.BlockEdit]: {
        listGroup: extensions.taskLists ? undefined : { taskList: null },
        blockHandle: {
          getOffset: () => 8,
        },
      },
      [Crepe.Feature.Placeholder]: {
        text: '开始写作，或输入 / 查看可插入的内容',
        mode: 'block',
      },
      [Crepe.Feature.Latex]: {
        katexOptions: {
          throwOnError: false,
        },
      },
      [Crepe.Feature.CodeMirror]: {
        languages: extensions.codeHighlight ? languages : [],
        theme: props.isDark ? oneDarkTheme : [],
        extensions: [editorHighlight],
        copyText: '复制',
        onCopy: confirmCodeCopy,
        searchPlaceholder: '搜索编程语言…',
        noResultText: '未找到语言',
        previewLabel: '图表 / 公式预览',
        previewLoading: '正在渲染预览…',
        previewOnlyByDefault: true,
        previewToggleText: (previewOnly) => (previewOnly ? '编辑源码' : '隐藏源码'),
        renderPreview: (language, content, applyPreview) => {
          if (extensions.mermaid && language.toLowerCase() === 'mermaid') {
            if (!content.trim()) {
              return '<p class="mdkit-mermaid-empty">输入 Mermaid 语法以实时预览图表</p>';
            }
            void renderDiagram(content, applyPreview);
            return undefined;
          }
          return null;
        },
      },
      [Crepe.Feature.ImageBlock]: {
        proxyDomURL: (url) => resolveImageUrl(props.filePath, url),
        onUpload: upload,
        inlineUploadPlaceholderText: '输入图片路径或拖拽上传',
        blockUploadPlaceholderText: '或粘贴本地路径 / 网络图片链接',
        blockCaptionPlaceholderText: '输入图片说明（可选）',
      },
    },
  });

  function serializeEdit(before: ProseNode) {
    return crepe.editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { state } = view;
      const changes = changedBlocks(before, state.doc, placeholders);
      if (!changes) return null;
      if (!changes.length) return body;
      let source = markdownSourceKey.getState(state)?.current;
      if (!source) return null;
      if (source.source !== body) {
        // A structural edit used the full serializer. Its output needs a new
        // source map before the next block edit can use local offsets.
        try {
          source = ctx.get(sourceParserCtx)(body).source;
          if (!source || computeDocDiff(before, source.doc, {
            ignoreAttrs: { heading: ['id'] },
          }).length) return null;
        } catch {
          return null;
        }
      }
      // Publish offsets only if every changed block round-trips.
      const codec = {
        parse: ctx.get(parserCtx),
        remark: ctx.get(remarkCtx),
        serialize: ctx.get(serializerCtx),
        removedRows,
      };
      for (const index of changes) {
        source = patchPreviewBlock(source, before, state.doc, index, codec);
        if (!source) return null;
      }
      view.dispatch(state.tr.setMeta(markdownSourceKey, { source })
        .setMeta('addToHistory', false));
      return source.source;
    });
  }

  function flush() {
    window.clearTimeout(timer);
    if (!pending) return;
    const { commit, before } = pending;
    const next = serializeEdit(before) ?? crepe.getMarkdown();
    pending = null;
    if (next === body) return;
    body = next;
    commit(next);
    requestAnimationFrame(layout);
  }

  crepe.on((listener) => {
    // stateUpdated runs during the transaction, before the listener's delayed
    // markdownUpdated. Only user changes schedule serialization.
    listener.stateUpdated((_ctx, state, before) => {
      if (ready && attached && (state.doc !== before.doc || state.storedMarks !== before.storedMarks || !state.selection.eq(before.selection))) queueMicrotask(publishEditorActions);
      if (!ready || syncing || state.doc === before.doc) return;
      pending ??= { commit: props.onChange, before: before.doc };
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, 160);
    });
  });

  function sync(next: MilkdownEditorProps) {
    const themeChanged = props.isDark !== next.isDark;
    props = next;
    if (!ready) return;
    if (themeChanged) {
      crepe.editor.action(setCodeMirrorTheme(props.isDark ? oneDarkTheme : []));
      root.querySelectorAll('.mdkit-mermaid-preview > svg').forEach(svg => diagrams.get(svg)?.());
    }
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    view.dom.spellcheck = props.spellCheck;
    if (body === next.bodyMarkdown || pending) return;
    syncing = true;
    try {
      const updated = patchParagraph(crepe, next.bodyMarkdown, body) ||
        crepe.editor.action(setMarkdown(next.bodyMarkdown, {
          addToHistory: false, origin: 'source', deferWhileComposing: false,
          ignoreAttrs: { heading: ['id'] },
        }));
      if (updated) body = next.bodyMarkdown;
      requestAnimationFrame(layout);
    } finally {
      syncing = false;
    }
  }

  const created = (async () => {
    crepe.editor.config(ctx => ctx.update(trailingConfig.key, config => ({
      ...config,
      getNode(state) {
        const node = config.getNode(state);
        placeholders.add(node);
        return node;
      },
    })));
    crepe.editor.use($prose(() => new Plugin({
      // Milkdown clears this flag on keydown. Seed it at mount so the first
      // key doesn't invalidate selection styles across the entire document.
      props: { attributes: { 'data-dragging': 'false' } },
      appendTransaction(transactions) {
        for (const tr of transactions) {
          for (const step of tr.steps) {
            if (!(step instanceof HeaderStep)) continue;
            const store = useEditorStore.getState();
            const tab = store.tabs.find(t => t.id === props.docKey);
            if (!tab) continue;
            const { body } = parseFrontmatter(tab.content, false);
            // A later source edit may already have replaced this header.
            if (tab.content.slice(0, tab.content.length - body.length) !== step.before) continue;
            store.updateTabContent(tab.id, step.after + body, tab.revision);
            queueMicrotask(publishEditorActions);
          }
        }
        return null;
      },
    })));
    await configureMarkdownExtensions(crepe.editor, extensions);
    await crepe.create();
    ready = true;
    sync(props);
    requestAnimationFrame(layout);
  })();

  function attach(host: HTMLElement, publishHints: (hints: ToolHint[]) => void) {
    attached = true;
    host.appendChild(root);
    let disposed = false;
    let disconnectHints: (() => void) | undefined;
    let stopWritingSpace: (() => void) | undefined;
    let unregisterActions: (() => void) | undefined;
    let stopTracking: (() => void) | undefined;
    void created.then(() => {
      if (disposed) return;
      disconnectHints = observeToolHints(root, publishHints);
      const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
      if (scroller) stopWritingSpace = observeWritingSpace(host, scroller, view.dom);
      const restart = restoredPosition(props.docKey, 'preview');
      if (restart) {
        const doc = view.state.doc;
        const pos = doc.resolve(Math.max(0, Math.min(restart.cursor, doc.content.size)));
        view.dispatch(view.state.tr.setSelection(TextSelection.near(pos)));
        requestAnimationFrame(() => {
          if (disposed) return;
          if (scroller) scroller.scrollTop = restart.scroll;
          restart.done();
        });
      }
      stopTracking = trackPosition(props.docKey, 'preview', () => ({
        cursor: view.state.selection.head,
        scroll: scroller?.scrollTop ?? 0,
      }));
      unregisterActions = registerEditorActions(props.docKey, 'preview', {
        editHeader: (before, after) => {
          if (view.composing) return false;
          view.dispatch(closeHistory(view.state.tr).step(new HeaderStep(before, after)));
          view.dispatch(closeHistory(view.state.tr));
          return true;
        },
        selectedText: () => view.state.doc.textBetween(view.state.selection.from, view.state.selection.to, '\n'),
        status: () => {
          const { state } = view;
          const marks = state.storedMarks ?? state.selection.$from.marks();
          const hasMark = (name: string) => state.selection.empty
            ? marks.some((mark) => mark.type.name === name)
            : state.doc.rangeHasMark(state.selection.from, state.selection.to, state.schema.marks[name]);
          const { $from } = state.selection;
          let list = '';
          let blockquote = false;
          for (let i = $from.depth; i > 0; i--) {
            const node = $from.node(i);
            if (node.type.name === 'blockquote') blockquote = true;
            if (!list && node.type.name === 'list_item') list = node.attrs.checked != null
              ? 'taskList' : $from.node(i - 1).type.name;
          }
          return {
            heading: $from.parent.type.name === 'heading' ? $from.parent.attrs.level : 0,
            taskList: list === 'taskList', bulletList: list === 'bullet_list', orderedList: list === 'ordered_list',
            blockquote, codeBlock: $from.parent.type.name === 'code_block', inlineCode: hasMark('inlineCode'),
            canUndo: undoDepth(state) > 0, canRedo: redoDepth(state) > 0,
            bold: hasMark('strong'),
            italic: hasMark('emphasis'),
            strikethrough: hasMark('strike_through'),
          };
        },
        run: (action: EditorAction, payload?: ActionPayload) => {
          if (view.composing) return false;
          view.focus();
          // Isolate each explicit toolbar edit from adjacent typing in history.
          view.dispatch(closeHistory(view.state.tr));
          let changed = true;
          switch (action) {
            case 'undo': changed = undo(view.state, view.dispatch); break;
            case 'redo': changed = redo(view.state, view.dispatch); break;
            case 'bold': changed = crepe.editor.action(callCommand(toggleStrongCommand.key)); break;
            case 'italic': changed = crepe.editor.action(callCommand(toggleEmphasisCommand.key)); break;
            case 'strikethrough': changed = crepe.editor.action(callCommand(toggleStrikethroughCommand.key)); break;
            case 'inlineCode': changed = crepe.editor.action(callCommand(toggleInlineCodeCommand.key)); break;
            case 'taskList':
              if (!extensions.taskLists) return false;
              changed = crepe.editor.action(callCommand(toggleTaskListCommand.key)); break;
            case 'bulletList': changed = crepe.editor.action(callCommand(toggleBulletListCommand.key)); break;
            case 'orderedList': changed = crepe.editor.action(callCommand(toggleOrderedListCommand.key)); break;
            case 'blockquote': changed = crepe.editor.action(callCommand(toggleBlockquoteCommand.key)); break;
            case 'paragraph': changed = crepe.editor.action(callCommand(turnIntoTextCommand.key)); break;
            case 'codeBlock': changed = crepe.editor.action(callCommand(createCodeBlockCommand.key)); break;
            case 'hr': changed = crepe.editor.action(callCommand(insertHrCommand.key)); break;
            case 'table':
              if (!extensions.tables) return false;
              changed = crepe.editor.action(callCommand(insertTableCommand.key, { row: 3, col: 2 })); break;
            case 'image':
              if (!payload?.url.trim()) return false;
              changed = crepe.editor.action(callCommand(insertImageCommand.key, { src: payload.url.trim().replace(/\\/g, '/'), alt: payload.text })); break;
            case 'link': {
              if (!payload?.url.trim()) return false;
              const { from, to } = view.state.selection;
              const selected = view.state.doc.textBetween(from, to, '\n');
              const text = payload.text || selected || '链接文字';
              if (from !== to && text !== selected) {
                const tr = view.state.tr.replaceSelectionWith(view.state.schema.text(text), true);
                const end = tr.selection.from;
                view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end - text.length, end)));
              }
              changed = crepe.editor.action(callCommand(setLinkCommand.key, { href: payload.url.trim(), text }));
              break;
            }
            case 'math':
              if (!extensions.math) return false;
              crepe.editor.action(insert('$$\nE = mc^2\n$$')); break;
            case 'mermaid':
              if (!extensions.mermaid) return false;
              crepe.editor.action(insert('```mermaid\ngraph TD\n  A[开始] --> B[结束]\n```')); break;
            default:
              changed = crepe.editor.action(callCommand(wrapInHeadingCommand.key, Number(action.slice(7))));
          }
          flush();
          publishEditorActions();
          return changed;
        },
      });
    });
    const scroller = host.closest<HTMLElement>('.mdkit-editor-scroll, .mdkit-split-preview-scroll');
    if (scroller) {
      if (scrollTop || usedScrollers.has(scroller)) scroller.scrollTop = scrollTop;
      usedScrollers.add(scroller);
    }
    const unregister = registerEditor(props.docKey, flush);
    let cursorTimer = 0;
    function cursor() {
      if (cursorTimer) return;
      cursorTimer = window.setTimeout(() => {
        cursorTimer = 0;
        const el = root.querySelector<HTMLElement>('.ProseMirror');
        const info = el && computeProseMirrorCursor(el);
        if (info) props.onCursorChange?.(info);
      }, 90);
    }
    document.addEventListener('selectionchange', cursor);
    root.addEventListener('focusout', flush);
    const focus = () => focusEditorActions(props.docKey, 'preview');
    root.addEventListener('focusin', focus);
    requestAnimationFrame(layout);
    return () => {
      disposed = true;
      stopWritingSpace?.();
      stopTracking?.();
      disconnectHints?.();
      clearCopyFeedback?.();
      unregisterActions?.();
      unregister();
      flush();
      attached = false;
      scrollTop = scroller?.scrollTop ?? 0;
      root.remove();
      window.clearTimeout(cursorTimer);
      document.removeEventListener('selectionchange', cursor);
      root.removeEventListener('focusout', flush);
      root.removeEventListener('focusin', focus);
    };
  }

  return { extensions, attach, sync, destroy: () => created.then(() => crepe.destroy()) };
}

// Keep the ProseMirror selection, history and schema together. Inactive views
// are detached from the document and released when their tab is closed.
const sessions = new Map<string, ReturnType<typeof createSession>>();

// YAML lives outside ProseMirror. Toggling its property bar or reverting
// settings before returning to a tab should retain that tab's undo history.
function samePreviewFeatures(a: MarkdownExtensions, b: MarkdownExtensions) {
  return a === b || (a.tables === b.tables && a.taskLists === b.taskLists &&
    a.math === b.math && a.mermaid === b.mermaid &&
    a.codeHighlight === b.codeHighlight && a.relativeImages === b.relativeImages);
}

useEditorStore.subscribe(({ tabs }, prev) => {
  if (tabs.length >= prev.tabs.length) return;
  for (const [id, session] of sessions) {
    if (tabs.some((tab) => tab.id === id)) continue;
    sessions.delete(id);
    void session.destroy();
  }
});

export const MilkdownEditor = memo(function MilkdownEditor(props: MilkdownEditorProps) {
  const host = useRef<HTMLElement | null>(null);
  const [hints, setHints] = useState<ToolHint[]>([]);
  const [hintVersion, resetHints] = useState(0);
  const showToast = useToast();
  const extensions = useEditorStore((s) => s.settings.markdown);
  useLayoutEffect(() => {
    // Detached tabs can still have a parser built with the old settings.
    let session = sessions.get(props.docKey);
    if (!session || !samePreviewFeatures(session.extensions, extensions)) {
      void session?.destroy();
      session = createSession(props, showToast, extensions);
      sessions.set(props.docKey, session);
    }
    return session.attach(host.current!, setHints);
  }, [props.docKey, showToast, extensions]);

  useLayoutEffect(() => sessions.get(props.docKey)?.sync(props), [props]);

  return (
    <section
      ref={host}
      className="mdkit-milkdown-host"
      data-theme={props.isDark ? 'dark' : 'light'}
      onKeyDownCapture={(event) => {
        // ProseMirror consumes Escape before Astryx's document listener.
        if (event.key === 'Escape' && !event.nativeEvent.isComposing &&
            hints.some(({ anchorRef }) => anchorRef.current.matches(':hover, :focus'))) {
          resetHints((version) => version + 1);
        }
      }}
      onClick={(event) => {
        const anchor = (event.target as HTMLElement).closest('a');
        const href = anchor?.getAttribute('href');
        if (href && /^https?:\/\//i.test(href) && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          void openExternalLink(href);
        }
      }}>
      {hints.map(({ anchorRef, content }) => (
        <Tooltip key={hintVersion + content} anchorRef={anchorRef} content={content} />
      ))}
    </section>
  );
});
