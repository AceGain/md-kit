import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { EditorState } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { markdown } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import {
  defaultHighlightStyle,
  syntaxHighlighting,
} from '@codemirror/language';
import { oneDark } from '@codemirror/theme-one-dark';
import { extractOutlineFromMarkdown } from '../lib/frontmatter';
import type { CursorInfo, OutlineHeading } from '../types/editor';

export interface SourceEditorHandle {
  scrollToLine: (
    line: number,
    options?: { focus?: boolean; scrollContainer?: HTMLElement | null },
  ) => void;
  getLineOffsetTop: (
    line: number,
    scrollContainer: HTMLElement,
  ) => number | null;
}

interface SourceEditorProps {
  ref?: Ref<SourceEditorHandle>;
  value: string;
  docKey: string;
  isDark: boolean;
  scrollContainer?: HTMLElement | null;
  onChange: (nextValue: string) => void;
  onHeadingsChange?: (headings: OutlineHeading[]) => void;
  onCursorChange?: (info: CursorInfo) => void;
}

function computeMinimalDiff(
  prev: string,
  next: string,
): { from: number; to: number; insert: string } | null {
  if (prev === next) return null;
  const prevLen = prev.length;
  const nextLen = next.length;
  const minLen = Math.min(prevLen, nextLen);

  let prefix = 0;
  while (prefix < minLen && prev.charCodeAt(prefix) === next.charCodeAt(prefix)) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    prev.charCodeAt(prevLen - 1 - suffix) === next.charCodeAt(nextLen - 1 - suffix)
  ) {
    suffix += 1;
  }

  return {
    from: prefix,
    to: prevLen - suffix,
    insert: next.slice(prefix, nextLen - suffix),
  };
}

const baseEditorTheme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: 'var(--mdkit-editor-font-size, 14px)',
    backgroundColor: 'transparent',
  },
  '.cm-scroller': {
    fontFamily:
      'ui-monospace, "JetBrains Mono", "Fira Code", Consolas, monospace',
    lineHeight: 'var(--mdkit-editor-line-height, 1.75)',
  },
  '.cm-content': {
    paddingBlock: '16px',
    paddingInline: '8px',
  },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    borderRight: '1px solid var(--color-border-subtle, rgba(128,128,128,0.2))',
    color: 'var(--color-text-secondary)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
});

export function SourceEditor({
  ref,
  value,
  docKey,
  isDark,
  scrollContainer,
  onChange,
  onHeadingsChange,
  onCursorChange,
}: SourceEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const isSyncingExternalRef = useRef(false);
  const scrollContainerRef = useRef<HTMLElement | null>(scrollContainer ?? null);
  const onChangeRef = useRef(onChange);
  const onHeadingsChangeRef = useRef(onHeadingsChange);
  const onCursorChangeRef = useRef(onCursorChange);
  const initialValueRef = useRef(value);

  scrollContainerRef.current = scrollContainer ?? null;
  onChangeRef.current = onChange;
  onHeadingsChangeRef.current = onHeadingsChange;
  onCursorChangeRef.current = onCursorChange;
  initialValueRef.current = value;

  useImperativeHandle(ref, () => ({
    getLineOffsetTop(lineNumber: number, targetScrollEl: HTMLElement) {
      const view = viewRef.current;
      if (!view) return null;
      const clampedLine = Math.max(1, Math.min(view.state.doc.lines, lineNumber));
      const lineInfo = view.state.doc.line(clampedLine);
      const containerRect = targetScrollEl.getBoundingClientRect();

      // Prefer exact DOM coordinates when the line is currently rendered in the viewport
      const coords = view.coordsAtPos(lineInfo.from);
      if (coords) {
        return Math.max(
          0,
          coords.top - containerRect.top + targetScrollEl.scrollTop,
        );
      }

      const block = view.lineBlockAt(lineInfo.from);
      const contentRect = view.contentDOM.getBoundingClientRect();
      const contentOffsetInScroll =
        contentRect.top - containerRect.top + targetScrollEl.scrollTop;
      return Math.max(0, contentOffsetInScroll + block.top);
    },
    scrollToLine(
      lineNumber: number,
      options?: { focus?: boolean; scrollContainer?: HTMLElement | null },
    ) {
      const view = viewRef.current;
      if (!view) return;
      const clampedLine = Math.max(1, Math.min(view.state.doc.lines, lineNumber));
      const lineInfo = view.state.doc.line(clampedLine);
      const shouldFocus = options?.focus ?? true;
      const targetScrollEl = options?.scrollContainer ?? scrollContainerRef.current;

      if (targetScrollEl) {
        const alignToLine = (behavior: ScrollBehavior) => {
          const currentView = viewRef.current;
          if (!currentView) return;
          const clamped = Math.max(
            1,
            Math.min(currentView.state.doc.lines, lineNumber),
          );
          const info = currentView.state.doc.line(clamped);
          const containerRect = targetScrollEl.getBoundingClientRect();
          const coords = currentView.coordsAtPos(info.from);
          let targetTop: number;
          if (coords) {
            targetTop =
              coords.top - containerRect.top + targetScrollEl.scrollTop - 24;
          } else {
            const block = currentView.lineBlockAt(info.from);
            const contentRect = currentView.contentDOM.getBoundingClientRect();
            targetTop =
              contentRect.top -
              containerRect.top +
              targetScrollEl.scrollTop +
              block.top -
              24;
          }
          targetScrollEl.scrollTo({
            top: Math.max(0, targetTop),
            behavior,
          });
        };

        // Pass 1: jump near the target line so CodeMirror renders and measures
        // actual wrapped line heights around it.
        alignToLine('auto');
        // Pass 2 & 3: refine with exact DOM coordsAtPos once CodeMirror measures
        // wrapped lines in the newly visible viewport.
        requestAnimationFrame(() => {
          alignToLine('auto');
          requestAnimationFrame(() => {
            alignToLine('auto');
          });
        });

        if (shouldFocus) {
          view.dispatch({ selection: { anchor: lineInfo.from } });
          view.focus();
        }
        return;
      }

      view.dispatch({
        selection: { anchor: lineInfo.from },
        effects: EditorView.scrollIntoView(lineInfo.from, { y: 'start', yMargin: 24 }),
      });
      if (shouldFocus) {
        view.focus();
      }
    },
  }));

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    onHeadingsChangeRef.current?.(extractOutlineFromMarkdown(initialValueRef.current));

    const state = EditorState.create({
      doc: initialValueRef.current,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        history(),
        EditorView.lineWrapping,
        markdown({ codeLanguages: languages }),
        isDark ? oneDark : syntaxHighlighting(defaultHighlightStyle),
        baseEditorTheme,
        keymap.of([
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !isSyncingExternalRef.current) {
            const text = update.state.doc.toString();
            onChangeRef.current(text);
            onHeadingsChangeRef.current?.(extractOutlineFromMarkdown(text));
          }
          if (
            !isSyncingExternalRef.current &&
            (update.selectionSet || update.docChanged)
          ) {
            const sel = update.state.selection.main;
            const lineObj = update.state.doc.lineAt(sel.head);
            const selectedChars = update.state.selection.ranges.reduce(
              (sum, r) => sum + Math.abs(r.to - r.from),
              0,
            );
            onCursorChangeRef.current?.({
              line: lineObj.number,
              column: sel.head - lineObj.from + 1,
              selectedChars,
            });
          }
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: host,
    });
    viewRef.current = view;

    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, [docKey, isDark]);

  // Sync external edits (e.g. from the preview pane in split mode) using a minimal
  // diff patch so CodeMirror keeps measured line heights, selection, and scroll anchor.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    const diff = computeMinimalDiff(current, value);
    if (!diff) return;

    const scroller = scrollContainerRef.current;
    // Anchor to the line currently at the top of the viewport before applying the diff
    let anchorLineNum: number | null = null;
    let anchorLineOffsetInViewport = 0;
    if (scroller) {
      const scrollerRect = scroller.getBoundingClientRect();
      const probePos = view.posAtCoords({
        x: scrollerRect.left + 48,
        y: scrollerRect.top + 28,
      });
      if (probePos !== null) {
        const lineInfo = view.state.doc.lineAt(probePos);
        const coords = view.coordsAtPos(lineInfo.from);
        if (coords) {
          anchorLineNum = lineInfo.number;
          anchorLineOffsetInViewport = coords.top - scrollerRect.top;
        }
      }
    }

    isSyncingExternalRef.current = true;
    try {
      view.dispatch({
        changes: diff,
      });
    } finally {
      isSyncingExternalRef.current = false;
    }

    if (scroller && anchorLineNum !== null) {
      const targetLine = anchorLineNum;
      const targetOffset = anchorLineOffsetInViewport;
      requestAnimationFrame(() => {
        const currentView = viewRef.current;
        if (!currentView) return;
        const clamped = Math.max(1, Math.min(currentView.state.doc.lines, targetLine));
        const info = currentView.state.doc.line(clamped);
        const coords = currentView.coordsAtPos(info.from);
        if (!coords) return;
        const scrollerRect = scroller.getBoundingClientRect();
        const delta = coords.top - scrollerRect.top - targetOffset;
        if (Math.abs(delta) > 1) {
          scroller.scrollTop += delta;
        }
      });
    }
  }, [value]);

  return <div ref={hostRef} className="mdkit-source-host" />;
}
