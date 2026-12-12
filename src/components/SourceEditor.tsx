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
  onChange: (nextValue: string) => void;
  onHeadingsChange?: (headings: OutlineHeading[]) => void;
  onCursorChange?: (info: CursorInfo) => void;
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
  onChange,
  onHeadingsChange,
  onCursorChange,
}: SourceEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const isSyncingExternalRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onHeadingsChangeRef = useRef(onHeadingsChange);
  const onCursorChangeRef = useRef(onCursorChange);
  const initialValueRef = useRef(value);

  onChangeRef.current = onChange;
  onHeadingsChangeRef.current = onHeadingsChange;
  onCursorChangeRef.current = onCursorChange;
  initialValueRef.current = value;

  useImperativeHandle(ref, () => ({
    getLineOffsetTop(lineNumber: number, scrollContainer: HTMLElement) {
      const view = viewRef.current;
      if (!view) return null;
      const clampedLine = Math.max(1, Math.min(view.state.doc.lines, lineNumber));
      const lineInfo = view.state.doc.line(clampedLine);
      const block = view.lineBlockAt(lineInfo.from);
      const containerRect = scrollContainer.getBoundingClientRect();
      const contentRect = view.contentDOM.getBoundingClientRect();
      const contentOffsetInScroll =
        contentRect.top - containerRect.top + scrollContainer.scrollTop;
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
      const scrollContainer = options?.scrollContainer ?? null;

      if (scrollContainer) {
        const block = view.lineBlockAt(lineInfo.from);
        const containerRect = scrollContainer.getBoundingClientRect();
        const contentRect = view.contentDOM.getBoundingClientRect();
        const nextTop =
          contentRect.top - containerRect.top + scrollContainer.scrollTop + block.top - 24;
        scrollContainer.scrollTo({
          top: Math.max(0, nextTop),
          behavior: 'smooth',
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
          if (update.selectionSet || update.docChanged) {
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

  // Sync external edits (e.g. from the preview pane in split mode) without remounting
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    isSyncingExternalRef.current = true;
    try {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    } finally {
      isSyncingExternalRef.current = false;
    }
  }, [value]);

  return <div ref={hostRef} className="mdkit-source-host" />;
}
