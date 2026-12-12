import { useEffect, useRef } from 'react';
import { Crepe } from '@milkdown/crepe';
import { setCodeMirrorTheme } from '@milkdown/crepe/feature/code-mirror';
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

const BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, li, pre, tr, blockquote';

function computeProseMirrorCursor(proseEl: HTMLElement): CursorInfo | null {
  const sel = window.getSelection();
  if (!sel || !sel.focusNode || !proseEl.contains(sel.focusNode)) {
    return null;
  }
  const selectedChars = sel.toString().length;
  const focusEl =
    sel.focusNode.nodeType === Node.ELEMENT_NODE
      ? (sel.focusNode as HTMLElement)
      : sel.focusNode.parentElement;
  const focusBlock = focusEl?.closest<HTMLElement>(BLOCK_SELECTOR) ?? null;

  let line = 1;
  let column = 1;

  if (focusBlock && proseEl.contains(focusBlock)) {
    const leafBlocks = Array.from(
      proseEl.querySelectorAll<HTMLElement>(BLOCK_SELECTOR),
    ).filter((b) => !b.querySelector(BLOCK_SELECTOR));
    const idx = leafBlocks.indexOf(focusBlock);
    if (idx >= 0) {
      line = idx + 1;
    }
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
  /** External load revision key; remounts/syncs cleanly when switching tabs */
  docKey: string;
  isDark: boolean;
  spellCheck: boolean;
  onChange: (nextBodyMarkdown: string) => void;
  onHeadingsChange: (headings: OutlineHeading[]) => void;
  onCursorChange?: (info: CursorInfo) => void;
  onLayoutUpdated?: () => void;
}

export function MilkdownEditor({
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
        lastEmittedBodyRef.current = nextMarkdown;
        onChangeRef.current(nextMarkdown);
        scheduleHeadingSync();
      });
      listener.updated(() => {
        if (!cancelled) {
          scheduleHeadingSync();
        }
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

    const syncCursor = () => {
      const proseEl = root.querySelector<HTMLElement>('.ProseMirror');
      if (!proseEl) return;
      const info = computeProseMirrorCursor(proseEl);
      if (info) {
        onCursorChangeRef.current?.(info);
      }
    };

    root.addEventListener('click', handleLinkClick);
    root.addEventListener('keyup', syncCursor);
    root.addEventListener('mouseup', syncCursor);
    document.addEventListener('selectionchange', syncCursor);

    return () => {
      cancelled = true;
      cancelAnimationFrame(frameId);
      root.removeEventListener('click', handleLinkClick);
      root.removeEventListener('keyup', syncCursor);
      root.removeEventListener('mouseup', syncCursor);
      document.removeEventListener('selectionchange', syncCursor);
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

  // Sync external markdown edits (e.g. from source pane in split mode) live
  useEffect(() => {
    if (bodyMarkdown === lastEmittedBodyRef.current) return;
    const timer = window.setTimeout(() => {
      const crepe = crepeRef.current;
      if (!crepe) return;
      isSyncingExternalRef.current = true;
      lastEmittedBodyRef.current = bodyMarkdown;
      try {
        crepe.editor.action(replaceAll(bodyMarkdown));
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
    }, 120);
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
}
