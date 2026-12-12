import { memo, useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { Crepe } from '@milkdown/crepe';
import { setCodeMirrorTheme } from '@milkdown/crepe/feature/code-mirror';
import { editorViewCtx, parserCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { Fragment, type Node as ProseNode } from '@milkdown/kit/prose/model';
import { replaceAll } from '@milkdown/kit/utils';
import { languages } from '@codemirror/language-data';
import { oneDark } from '@codemirror/theme-one-dark';
import { renderMermaidDiagram } from '../lib/mermaidRenderer';
import {
  openExternalLink,
  resolveImageUrl,
  saveUploadedImage,
} from '../lib/tauri';
import type { CursorInfo, OutlineHeading } from '../types/editor';

export interface MilkdownEditorHandle {
  flushPendingChange: () => void;
}

function topLevelBlocksMatch(a: ProseNode, b: ProseNode): boolean {
  if (a.type !== b.type) return false;
  if (a.type.name === 'heading') {
    return a.attrs.level === b.attrs.level && a.content.eq(b.content);
  }
  return a.eq(b);
}

/**
 * Incrementally patches ONLY the changed top-level ProseMirror blocks instead of
 * tearing down and re-mounting all embedded CodeMirror code blocks and tables.
 * Falls back to Milkdown's replaceAll() if incremental patching throws.
 */
function patchMilkdownIncremental(markdown: string) {
  return (ctx: Ctx) => {
    const view = ctx.get(editorViewCtx);
    const parser = ctx.get(parserCtx);
    const newDoc = parser(markdown);
    if (!newDoc) return;

    const { state } = view;
    const oldDoc = state.doc;
    if (oldDoc.eq(newDoc)) return;

    const oldCount = oldDoc.childCount;
    const newCount = newDoc.childCount;

    let prefix = 0;
    let oldFrom = 0;
    while (
      prefix < oldCount &&
      prefix < newCount &&
      topLevelBlocksMatch(oldDoc.child(prefix), newDoc.child(prefix))
    ) {
      oldFrom += oldDoc.child(prefix).nodeSize;
      prefix += 1;
    }

    let suffix = 0;
    let oldTo = oldDoc.content.size;
    while (
      suffix < oldCount - prefix &&
      suffix < newCount - prefix &&
      topLevelBlocksMatch(
        oldDoc.child(oldCount - 1 - suffix),
        newDoc.child(newCount - 1 - suffix),
      )
    ) {
      oldTo -= oldDoc.child(oldCount - 1 - suffix).nodeSize;
      suffix += 1;
    }

    if (prefix + suffix === oldCount && prefix + suffix === newCount) {
      return;
    }

    const changedNodes: ProseNode[] = [];
    for (let i = prefix; i < newCount - suffix; i += 1) {
      changedNodes.push(newDoc.child(i));
    }

    const tr = state.tr.replaceWith(
      oldFrom,
      oldTo,
      Fragment.fromArray(changedNodes),
    );
    view.dispatch(tr);
  };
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
  const selectedChars = sel.isCollapsed ? 0 : sel.toString().length;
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
  ref?: Ref<MilkdownEditorHandle>;
  /** Body markdown (without YAML frontmatter) */
  bodyMarkdown: string;
  /** File path of the active document for resolving relative local images */
  filePath: string | null;
  /** External load revision key; remounts/syncs cleanly when switching tabs */
  docKey: string;
  isDark: boolean;
  spellCheck: boolean;
  onChange: (nextBodyMarkdown: string) => void;
  onHeadingsChange: (headings: OutlineHeading[]) => void;
  onCursorChange?: (info: CursorInfo) => void;
  onLayoutUpdated?: () => void;
}

export const MilkdownEditor = memo(function MilkdownEditor({
  ref,
  bodyMarkdown,
  filePath,
  docKey,
  isDark,
  spellCheck,
  onChange,
  onHeadingsChange,
  onCursorChange,
  onLayoutUpdated,
}: MilkdownEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const crepeRef = useRef<Crepe | null>(null);
  const emitTimerRef = useRef<number | null>(null);
  const pendingMarkdownRef = useRef<string | null>(null);

  const filePathRef = useRef(filePath);
  const isDarkRef = useRef(isDark);
  const onChangeRef = useRef(onChange);
  const onHeadingsChangeRef = useRef(onHeadingsChange);
  const onCursorChangeRef = useRef(onCursorChange);
  const onLayoutUpdatedRef = useRef(onLayoutUpdated);
  const initialBodyRef = useRef(bodyMarkdown);
  const lastEmittedBodyRef = useRef(bodyMarkdown);
  const isSyncingExternalRef = useRef(false);
  const lastHeadingsSigRef = useRef('');

  filePathRef.current = filePath;
  isDarkRef.current = isDark;
  onChangeRef.current = onChange;
  onHeadingsChangeRef.current = onHeadingsChange;
  onCursorChangeRef.current = onCursorChange;
  onLayoutUpdatedRef.current = onLayoutUpdated;
  initialBodyRef.current = bodyMarkdown;

  const flushPendingEmit = () => {
    if (emitTimerRef.current !== null) {
      window.clearTimeout(emitTimerRef.current);
      emitTimerRef.current = null;
    }
    if (pendingMarkdownRef.current === null) return;
    const next = pendingMarkdownRef.current;
    pendingMarkdownRef.current = null;
    lastEmittedBodyRef.current = next;
    onChangeRef.current(next);
  };

  useImperativeHandle(ref, () => ({
    flushPendingChange() {
      flushPendingEmit();
    },
  }));

  const syncDomHeadings = () => {
    const root = containerRef.current;
    if (!root) return;
    const elements = root.querySelectorAll<HTMLElement>(
      '.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6',
    );
    const extracted: OutlineHeading[] = [];
    const usedIds = new Set<string>();
    elements.forEach((el, idx) => {
      const label = (el.textContent || '').trim();
      if (!label) return;
      const level = Number(el.tagName.slice(1)) as 1 | 2 | 3 | 4 | 5 | 6;
      // Prefer Milkdown's schema-managed heading id (from syncHeadingIdPlugin)
      // so ProseMirror updates never clobber it; fall back only when missing.
      let id = el.id.trim();
      if (!id || usedIds.has(id)) {
        id = `md-heading-${idx}`;
        while (usedIds.has(id)) {
          id = `${id}-${idx}`;
        }
        el.id = id;
      }
      usedIds.add(id);
      extracted.push({ id, label, level });
    });
    const sig = extracted.map((h) => `${h.id}\u0000${h.level}\u0000${h.label}`).join('\u0001');
    if (sig !== lastHeadingsSigRef.current) {
      lastHeadingsSigRef.current = sig;
      onHeadingsChangeRef.current(extracted);
    }
  };

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    let cancelled = false;
    let frameId = 0;

    const scheduleHeadingSync = () => {
      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        if (!cancelled) {
          syncDomHeadings();
        }
      });
    };

    const crepe = new Crepe({
      root,
      defaultValue: initialBodyRef.current,
      features: {
        [Crepe.Feature.CodeMirror]: true,
        [Crepe.Feature.ListItem]: true,
        [Crepe.Feature.LinkTooltip]: true,
        [Crepe.Feature.Cursor]: true,
        [Crepe.Feature.ImageBlock]: true,
        [Crepe.Feature.BlockEdit]: true,
        [Crepe.Feature.Toolbar]: true,
        [Crepe.Feature.Placeholder]: true,
        [Crepe.Feature.Table]: true,
        [Crepe.Feature.Latex]: true,
      },
      featureConfigs: {
        [Crepe.Feature.BlockEdit]: {
          blockHandle: {
            getOffset: () => 8,
          },
        },
        [Crepe.Feature.Placeholder]: {
          text: '开始写作，或输入 / 插入标题、表格、代码块、公式、Mermaid 图表…',
          mode: 'block',
        },
        [Crepe.Feature.Latex]: {
          katexOptions: {
            throwOnError: false,
          },
        },
        [Crepe.Feature.CodeMirror]: {
          languages,
          theme: isDarkRef.current ? oneDark : [],
          copyText: '复制',
          searchPlaceholder: '搜索编程语言…',
          noResultText: '未找到语言',
          previewLabel: '图表 / 公式预览',
          previewLoading: '正在渲染预览…',
          previewOnlyByDefault: true,
          previewToggleText: (previewOnly) => (previewOnly ? '编辑源码' : '隐藏源码'),
          renderPreview: (language, content, applyPreview) => {
            if (language.toLowerCase() === 'mermaid') {
              if (!content.trim()) {
                return '<div class="mdkit-mermaid-empty">输入 Mermaid 语法以实时预览图表</div>';
              }
              void renderMermaidDiagram(content, isDarkRef.current).then(
                (html) => {
                  if (!cancelled) {
                    applyPreview(html);
                    requestAnimationFrame(() => {
                      if (!cancelled) {
                        onLayoutUpdatedRef.current?.();
                      }
                    });
                  }
                },
              );
              return undefined;
            }
            return null;
          },
        },
        [Crepe.Feature.ImageBlock]: {
          proxyDomURL: (url) => resolveImageUrl(filePathRef.current, url),
          onUpload: (file) => saveUploadedImage(filePathRef.current, file),
          inlineOnUpload: (file) =>
            saveUploadedImage(filePathRef.current, file),
          blockOnUpload: (file) => saveUploadedImage(filePathRef.current, file),
          inlineUploadPlaceholderText: '输入图片路径或拖拽上传',
          blockUploadPlaceholderText: '或粘贴本地路径 / 网络图片链接',
          blockCaptionPlaceholderText: '输入图片说明（可选）',
        },
      },
    });

    crepe.on((listener) => {
      listener.markdownUpdated((_ctx, nextMarkdown, prevMarkdown) => {
        if (cancelled || isSyncingExternalRef.current || nextMarkdown === prevMarkdown) {
          return;
        }
        pendingMarkdownRef.current = nextMarkdown;
        lastEmittedBodyRef.current = nextMarkdown;
        if (emitTimerRef.current !== null) {
          window.clearTimeout(emitTimerRef.current);
        }
        emitTimerRef.current = window.setTimeout(() => {
          flushPendingEmit();
        }, 140);
        scheduleHeadingSync();
      });
    });

    crepe.create().then(() => {
      if (cancelled) {
        void crepe.destroy();
        return;
      }
      crepeRef.current = crepe;
      const proseEl = root.querySelector<HTMLElement>('.ProseMirror');
      if (proseEl) {
        proseEl.spellcheck = spellCheck;
      }
      scheduleHeadingSync();
      requestAnimationFrame(() => {
        if (!cancelled) {
          onLayoutUpdatedRef.current?.();
        }
      });
    });

    const handleLinkClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest('a');
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (href && /^https?:\/\//i.test(href) && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        void openExternalLink(href);
      }
    };

    let cursorTimer = 0;
    const scheduleSyncCursor = () => {
      if (cursorTimer !== 0) return;
      cursorTimer = window.setTimeout(() => {
        cursorTimer = 0;
        if (cancelled) return;
        const proseEl = root.querySelector<HTMLElement>('.ProseMirror');
        if (!proseEl) return;
        const info = computeProseMirrorCursor(proseEl);
        if (info) {
          onCursorChangeRef.current?.(info);
        }
      }, 90);
    };

    root.addEventListener('click', handleLinkClick);
    root.addEventListener('focusout', flushPendingEmit);
    root.addEventListener('keyup', scheduleSyncCursor, { passive: true });
    root.addEventListener('mouseup', scheduleSyncCursor, { passive: true });
    document.addEventListener('selectionchange', scheduleSyncCursor);

    return () => {
      flushPendingEmit();
      cancelled = true;
      cancelAnimationFrame(frameId);
      if (cursorTimer !== 0) window.clearTimeout(cursorTimer);
      root.removeEventListener('click', handleLinkClick);
      root.removeEventListener('focusout', flushPendingEmit);
      root.removeEventListener('keyup', scheduleSyncCursor);
      root.removeEventListener('mouseup', scheduleSyncCursor);
      document.removeEventListener('selectionchange', scheduleSyncCursor);
      crepeRef.current = null;
      void crepe.destroy();
    };
  }, [docKey]);

  // Update CodeMirror dark/light theme dynamically without tearing down the editor
  useEffect(() => {
    const crepe = crepeRef.current;
    if (!crepe) return;
    try {
      crepe.editor.action(setCodeMirrorTheme(isDark ? oneDark : []));
    } catch {
      // ignore if editor is still initializing
    }
  }, [isDark]);

  // Sync external markdown edits (e.g. from source pane in split mode) incrementally
  // so unchanged code blocks, tables, and headings stay mounted without 800ms rebuilds.
  useEffect(() => {
    if (
      pendingMarkdownRef.current !== null ||
      bodyMarkdown === lastEmittedBodyRef.current
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      const crepe = crepeRef.current;
      if (!crepe) return;
      isSyncingExternalRef.current = true;
      lastEmittedBodyRef.current = bodyMarkdown;
      try {
        try {
          crepe.editor.action(patchMilkdownIncremental(bodyMarkdown));
        } catch {
          crepe.editor.action(replaceAll(bodyMarkdown));
        }
        requestAnimationFrame(() => {
          syncDomHeadings();
          onLayoutUpdatedRef.current?.();
        });
      } catch {
        // ignore transient sync error while editor initializes
      } finally {
        window.setTimeout(() => {
          isSyncingExternalRef.current = false;
        }, 0);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [bodyMarkdown]);

  // Update spellcheck dynamically
  useEffect(() => {
    const proseEl = containerRef.current?.querySelector<HTMLElement>('.ProseMirror');
    if (proseEl) {
      proseEl.spellcheck = spellCheck;
    }
  }, [spellCheck]);

  return (
    <div
      ref={containerRef}
      className="mdkit-milkdown-host"
      data-theme={isDark ? 'dark' : 'light'}
    />
  );
});
