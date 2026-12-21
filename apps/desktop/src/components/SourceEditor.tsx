import '../editors/source.css';
import { useTranslation } from 'react-i18next';
import { codePhrases } from '../i18n/codePhrases';
import { characterCount } from '../lib/textCount';
import { memo, useEffect, useLayoutEffect, useImperativeHandle, useRef, type Ref } from 'react';
import {
  Compartment,
  EditorState,
  StateEffect,
  StateField,
  Transaction,
} from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  scrollPastEnd,
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  historyField,
  indentWithTab,
  undo,
  redo,
  undoDepth,
  redoDepth,
  isolateHistory,
} from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { markdown } from '@codemirror/lang-markdown';
import { syntaxStyle } from '../themes/syntax';
import { useAppearance } from '../themes/registry';
import { Strikethrough, Table } from '@lezer/markdown';
import { styleTags, tags } from '@lezer/highlight';
import { languages } from '@codemirror/language-data';
import { syntaxTree } from '@codemirror/language';
import { listMarker, quoteMarker, sourceHighlight } from '../themes/editorHighlight';
import { registerEditor, useEditorStore } from '../store/useEditorStore';
import { restoredPosition, trackPosition } from '../store/updateSession';
import type { CursorInfo } from '../types/editor';
import { focusEditorActions, publishEditorActions, registerEditorActions } from '../lib/editorActions';
import { markdownAction } from '../lib/markdownActions';

const historyFields = { history: historyField };
const sessions = new Map<string, {
  state: ReturnType<EditorState['toJSON']>;
  scroll: StateEffect<unknown>;
}>();

useEditorStore.subscribe(({ tabs }, prev) => {
  if (tabs.length >= prev.tabs.length) return;
  for (const id of sessions.keys()) {
    if (!tabs.some((tab) => tab.id === id)) sessions.delete(id);
  }
});

export interface SourceEditorHandle {
  getScrollElement: () => HTMLElement | null;
  getLineOffsetTop: (line: number) => number | null;
  refineLineScrollTop: (line: number, marginTop?: number) => number | null;
  getTopVisibleLine: (offsetPx?: number) => number | null;
  flashLine: (line: number) => void;
  focusLine: (line: number) => void;
}

interface SourceEditorProps {
  ref?: Ref<SourceEditorHandle>;
  value: string;
  docKey: string;
  isDark: boolean;
  showLineNumbers: boolean;
  isSplit?: boolean;
  onChange: (nextValue: string) => void;
  onCursorChange?: (info: CursorInfo) => void;
  onScrollElementReady?: (el: HTMLElement | null) => void;
}

const setFlashLineEffect = StateEffect.define<number | null>();

const flashLineField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    let next = decorations.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setFlashLineEffect)) {
        if (effect.value === null) {
          next = Decoration.none;
        } else {
          const clamped = Math.max(1, Math.min(tr.state.doc.lines, effect.value));
          const line = tr.state.doc.line(clamped);
          next = Decoration.set([
            Decoration.line({ class: 'cm-mdkit-jump-flash' }).range(line.from),
          ]);
        }
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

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
    fontSize: 'var(--mdkit-editor-font-size)',
    backgroundColor: 'transparent',
    color: 'var(--color-text-primary)',
  },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily:
      'var(--font-family-code, ui-monospace, "JetBrains Mono", "Fira Code", Consolas, monospace)',
    lineHeight: 'var(--mdkit-editor-line-height, 1.75)',
    scrollbarGutter: 'stable',
  },
  '.cm-content': {
    paddingBlock: 'var(--spacing-5)',
    paddingInline: 'var(--spacing-4)',
    caretColor: 'var(--color-text-primary)',
  },
  '.cm-line': {
    paddingInline: 'var(--spacing-0-5)',
  },
  '&.cm-editor .cm-cursor, &.cm-editor .cm-dropCursor': {
    borderLeftWidth: 'var(--mdkit-caret-width)',
    borderLeftStyle: 'solid',
    borderLeftColor: 'var(--color-text-primary)',
    borderRadius: 'var(--border-width)',
    marginLeft: 'calc(-1 * var(--border-width))',
  },
  '&.cm-editor.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, &.cm-editor .cm-selectionBackground, .cm-content ::selection':
    {
      backgroundColor: 'var(--color-info-muted)',
    },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in srgb, var(--color-info) 6%, transparent)',
  },
  '.cm-selectionMatch': {
    backgroundColor: 'color-mix(in srgb, var(--color-info) 16%, transparent)',
    borderRadius: 'var(--spacing-0-5)',
  },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    borderRight: 'var(--border-width) solid var(--color-border)',
    color: 'var(--color-text-secondary)',
    userSelect: 'none',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    padding: '0 calc(var(--spacing-2) + var(--spacing-0-5)) 0 var(--spacing-3)',
    minWidth: '2.375rem',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'color-mix(in srgb, var(--color-info) 10%, transparent)',
    color: 'var(--color-text-primary)',
    fontWeight: '600',
  },
  '.cm-panels': {
    backgroundColor: 'var(--color-background-muted)',
    color: 'var(--color-text-primary)',
    borderColor: 'var(--color-border)',
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--color-background-popover)',
    border: 'var(--border-width) solid var(--color-border)',
    color: 'var(--color-text-primary)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
});

const lightSurfaceTheme = EditorView.theme({
  '&.cm-editor': {
    color: 'var(--color-syntax-variable)',
    backgroundColor: 'var(--color-background-surface)',
  },
}, { dark: false });
const darkSurfaceTheme = EditorView.theme(
  {
    '&.cm-editor.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
      {
        backgroundColor: 'var(--color-info-muted)',
      },
    '.cm-activeLine': {
      backgroundColor: 'color-mix(in srgb, var(--color-info) 9%, transparent)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'color-mix(in srgb, var(--color-info) 14%, transparent)',
    },
  },
  { dark: true },
);

function buildLineNumbersExtension(show: boolean) {
  return show ? [lineNumbers(), highlightActiveLineGutter()] : [];
}

// Distinguish Markdown delimiters from prose without scanning the document
// or treating the contents of fenced code blocks as Markdown.
const markdownStyles = {
  props: [styleTags({
    HeaderMark: tags.heading,
    'TableHeader/...': tags.strong,
    ListMark: listMarker,
    QuoteMark: quoteMarker,
    'TableDelimiter LinkMark CodeMark': tags.separator,
    'InlineCode/...': tags.monospace,
    URL: tags.string,
  })],
};

export const SourceEditor = memo(function SourceEditor({
  ref,
  value,
  docKey,
  isDark,
  showLineNumbers,
  isSplit = false,
  onChange,
  onCursorChange,
  onScrollElementReady,
}: SourceEditorProps) {
  const { i18n } = useTranslation();
  const { family, mode } = useAppearance();
  const syntax = useEditorStore(s => s.settings.syntaxTheme);
  const phrases = useRef(new Compartment());
  const codeHighlight = useEditorStore((s) => s.settings.markdown.codeHighlight);
  const hostRef = useRef<HTMLElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const lineNumbersCompartmentRef = useRef<Compartment>(new Compartment());
  const themeCompartmentRef = useRef<Compartment>(new Compartment());
  const flashTimerRef = useRef<number | null>(null);
  const emitTimerRef = useRef<number | null>(null);
  const pendingChange = useRef<SourceEditorProps['onChange'] | null>(null);
  const isSyncingExternalRef = useRef(false);
  const lastEmittedValueRef = useRef<string>(value);

  const onChangeRef = useRef(onChange);
  const onCursorChangeRef = useRef(onCursorChange);
  const onScrollElementReadyRef = useRef(onScrollElementReady);
  const initialValueRef = useRef(value);
  const initialIsDarkRef = useRef(isDark);
  const initialShowLineNumbersRef = useRef(showLineNumbers);

  onChangeRef.current = onChange;
  onCursorChangeRef.current = onCursorChange;
  onScrollElementReadyRef.current = onScrollElementReady;
  initialValueRef.current = value;
  initialIsDarkRef.current = isDark;
  initialShowLineNumbersRef.current = showLineNumbers;

  const flushEmitNow = () => {
    if (emitTimerRef.current !== null) {
      window.clearTimeout(emitTimerRef.current);
      emitTimerRef.current = null;
    }
    const commit = pendingChange.current;
    if (!commit) return;
    pendingChange.current = null;
    const view = viewRef.current;
    if (!view) return;
    const text = view.state.doc.toString();
    lastEmittedValueRef.current = text;
    commit(text);
  };

  useImperativeHandle(ref, () => ({
    getScrollElement() {
      return viewRef.current?.scrollDOM ?? null;
    },
    getLineOffsetTop(lineNumber: number) {
      const view = viewRef.current;
      if (!view) return null;
      const clampedLine = Math.max(1, Math.min(view.state.doc.lines, lineNumber));
      return view.lineBlockAt(view.state.doc.line(clampedLine).from).top + view.documentPadding.top;
    },
    refineLineScrollTop(lineNumber: number, marginTop = 24) {
      const view = viewRef.current;
      if (!view) return null;
      const clampedLine = Math.max(1, Math.min(view.state.doc.lines, lineNumber));
      const lineInfo = view.state.doc.line(clampedLine);
      const scroller = view.scrollDOM;
      const coords = view.coordsAtPos(lineInfo.from);
      if (coords) {
        const scrollerRect = scroller.getBoundingClientRect();
        return Math.max(
          0,
          coords.top - scrollerRect.top + scroller.scrollTop - marginTop,
        );
      }
      const block = view.lineBlockAt(lineInfo.from);
      return Math.max(0, block.top + view.documentPadding.top - marginTop);
    },
    getTopVisibleLine(offsetPx = 28) {
      const view = viewRef.current;
      if (!view) return null;
      const height = Math.max(
        0,
        view.scrollDOM.scrollTop + offsetPx - view.documentPadding.top,
      );
      const block = view.lineBlockAtHeight(height);
      return view.state.doc.lineAt(block.from).number;
    },
    flashLine(lineNumber: number) {
      const view = viewRef.current;
      if (!view) return;
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
      view.dispatch({ effects: setFlashLineEffect.of(lineNumber) });
      flashTimerRef.current = window.setTimeout(() => {
        flashTimerRef.current = null;
        viewRef.current?.dispatch({ effects: setFlashLineEffect.of(null) });
      }, 680);
    },
    focusLine(lineNumber: number) {
      const view = viewRef.current;
      if (!view) return;
      const clampedLine = Math.max(1, Math.min(view.state.doc.lines, lineNumber));
      const lineInfo = view.state.doc.line(clampedLine);
      view.dispatch({
        selection: { anchor: lineInfo.from },
        effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' }),
      });
      view.contentDOM.focus({ preventScroll: true });
    },
  }));

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const lineNumbersCompartment = new Compartment();
    const themeCompartment = new Compartment();
    lineNumbersCompartmentRef.current = lineNumbersCompartment;
    themeCompartmentRef.current = themeCompartment;

    lastEmittedValueRef.current = initialValueRef.current;

    // The scroller and gutters stretch to the viewport. CodeMirror's height
    // map gives the actual wrapped document, including virtualized lines.
    const measureWritingSpace = {
      read(view: EditorView) {
        const height = (view.contentHeight - view.documentPadding.bottom) / view.scaleY;
        return Math.round(height) <= view.scrollDOM.clientHeight;
      },
      write(fits: boolean, view: EditorView) {
        if (host.hasAttribute('data-fits-page') === fits) return;
        host.toggleAttribute('data-fits-page', fits);
        // Refresh the line number gutter's minimum height after padding changes.
        view.requestMeasure(measureWritingSpace);
      },
    };

    const extensions = [
      lineNumbersCompartment.of(
        buildLineNumbersExtension(initialShowLineNumbersRef.current),
      ),
      drawSelection({ cursorBlinkRate: 1100 }),
      highlightActiveLine(),
      highlightSelectionMatches(),
      isSplit ? [] : scrollPastEnd(),
      history(),
      EditorView.lineWrapping,
      markdown({ codeLanguages: codeHighlight ? languages : [], extensions: [Strikethrough, Table, markdownStyles] }),
      sourceHighlight,
      phrases.current.of(codePhrases()),
      themeCompartment.of(initialIsDarkRef.current ? darkSurfaceTheme : lightSurfaceTheme),
      baseEditorTheme,
      flashLineField,
      keymap.of([
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap,
        indentWithTab,
      ]),
      EditorView.updateListener.of((update) => {
        if (update.geometryChanged) update.view.requestMeasure(measureWritingSpace);
        if (update.docChanged || update.selectionSet) publishEditorActions();
        if (update.docChanged && !isSyncingExternalRef.current) {
          pendingChange.current ??= onChangeRef.current;
          if (emitTimerRef.current !== null) {
            window.clearTimeout(emitTimerRef.current);
          }
          emitTimerRef.current = window.setTimeout(() => {
            flushEmitNow();
          }, 140);
        }
        if (
          !isSyncingExternalRef.current &&
          (update.selectionSet || update.docChanged)
        ) {
          const sel = update.state.selection.main;
          const lineObj = update.state.doc.lineAt(sel.head);
          const selectedChars = update.state.selection.ranges.reduce(
            (sum, r) => sum + (r.empty ? 0 : characterCount(update.state.sliceDoc(r.from, r.to))),
            0,
          );
          onCursorChangeRef.current?.({
            line: lineObj.number,
            column: sel.head - lineObj.from + 1,
            selectedChars,
          });
        }
      }),
      EditorView.domEventHandlers({
        focus: () => { focusEditorActions(docKey, 'source'); },
        blur: () => {
          flushEmitNow();
        },
      }),
    ];
    const saved = sessions.get(docKey);
    sessions.delete(docKey);
    const restart = restoredPosition(docKey, 'source');
    let restoring = saved?.state.doc === initialValueRef.current ? saved : undefined;
    const state = restoring
      ? EditorState.fromJSON(restoring.state, { extensions }, historyFields)
      : EditorState.create({ doc: initialValueRef.current, extensions });

    const view = new EditorView({
      state,
      scrollTo: restoring?.scroll,
      parent: host,
    });
    viewRef.current = view;
    view.requestMeasure(measureWritingSpace);
    const stopTracking = trackPosition(docKey, 'source', () => ({
      cursor: view.state.selection.main.head,
      scroll: view.scrollDOM.scrollTop,
    }));
    const unregister = registerEditor(docKey, flushEmitNow);
    const unregisterActions = registerEditorActions(docKey, 'source', {
      selection: (content) => {
        const { state } = view;
        if (view.composing || state.doc.toString() !== content) return null;
        const range = state.selection.main;
        const replace = (text: string) => {
          view.dispatch({
            ...state.replaceSelection(text),
            annotations: [Transaction.userEvent.of('input.cli'), isolateHistory.of('full')],
          });
          flushEmitNow();
        };
        return { editor: 'source', range,
          replace: !range.empty && state.selection.ranges.length === 1 ? replace : undefined };
      },
      selectedText: () => {
        const { from, to } = view.state.selection.main;
        return view.state.sliceDoc(from, to);
      },
      status: () => {
        let heading = 0;
        let inlineCode = false;
        let blockquote = false;
        let codeBlock = false;
        let list = '';
        let bold = false;
        let italic = false;
        let strikethrough = false;
        const { from } = view.state.selection.main;
        const line = view.state.doc.lineAt(from);
        const side = line.to === from && line.from < from ? -1 : 1;
        let node = syntaxTree(view.state).resolveInner(from, side);
        for (;;) {
          heading ||= Number(/^(?:ATX|Setext)Heading([1-6])$/.exec(node.name)?.[1] ?? 0);
          inlineCode ||= node.name === 'InlineCode';
          codeBlock ||= node.name === 'FencedCode' || node.name === 'CodeBlock';
          blockquote ||= node.name === 'Blockquote';
          if (!list && node.name === 'ListItem' && useEditorStore.getState().settings.markdown.taskLists &&
            /^(?:[-+*]|\d+[.)])\s+\[[ xX]\]/.test(view.state.sliceDoc(node.from, Math.min(node.from + 24, node.to)))) list = 'TaskList';
          if (!list && (node.name === 'BulletList' || node.name === 'OrderedList')) list = node.name;
          bold ||= node.name === 'StrongEmphasis';
          italic ||= node.name === 'Emphasis';
          strikethrough ||= node.name === 'Strikethrough';
          if (!node.parent) break;
          node = node.parent;
        }
        return { heading, blockquote, inlineCode, codeBlock,
          bulletList: list === 'BulletList', orderedList: list === 'OrderedList', taskList: list === 'TaskList',
          canUndo: undoDepth(view.state) > 0, canRedo: redoDepth(view.state) > 0, bold, italic, strikethrough };
      },
      editHeader: (before, after) => {
        if (view.composing || view.state.sliceDoc(0, before.length) !== before) return false;
        const diff = computeMinimalDiff(before, after);
        if (!diff) return true;
        const changes = view.state.changes(diff);
        view.dispatch({
          changes,
          selection: view.state.selection.map(changes, 1),
          annotations: [Transaction.userEvent.of('input.properties'), isolateHistory.of('full')],
        });
        flushEmitNow();
        return true;
      },
      run: (action, payload) => {
        if (view.composing) return false;
        view.focus();
        if (action === 'undo' || action === 'redo') {
          const changed = (action === 'undo' ? undo : redo)(view);
          flushEmitNow();
          return changed;
        }
        let { from, to } = view.state.selection.main;
        if (action === 'strikethrough' && from === to) {
          // A caret inside an existing span toggles the span as a whole.
          let node = syntaxTree(view.state).resolveInner(from, 1);
          while (node.name !== 'Strikethrough' && node.parent) node = node.parent;
          if (node.name === 'Strikethrough') {
            from = node.from;
            to = node.to;
          }
        }
        const edit = markdownAction(view.state.doc.toString(), from, to, action, payload);
        if (!edit) return false;
        view.dispatch({
          changes: { from: edit.from, to: edit.to, insert: edit.insert },
          selection: { anchor: edit.anchor, head: edit.head },
          annotations: [Transaction.userEvent.of('input.toolbar'), isolateHistory.of('full')],
          scrollIntoView: true,
        });
        flushEmitNow();
        return true;
      },
    });
    const restoreFrame = requestAnimationFrame(() => {
      restoring = undefined;
      if (restart) {
        view.scrollDOM.scrollTop = restart.scroll;
        restart.done();
      }
    });
    if (restart) {
      view.dispatch({ selection: { anchor: Math.max(0, Math.min(restart.cursor, state.doc.length)) } });
    } else if (restoring) {
      view.dispatch({ selection: state.selection, effects: setFlashLineEffect.of(null) });
    }
    onScrollElementReadyRef.current?.(view.scrollDOM);

    return () => {
      cancelAnimationFrame(restoreFrame);
      stopTracking();
      unregister();
      unregisterActions();
      flushEmitNow();
      if (useEditorStore.getState().tabs.some((tab) => tab.id === docKey)) {
        sessions.set(docKey, {
          state: view.state.toJSON(historyFields),
          scroll: restoring?.scroll ?? view.scrollSnapshot(),
        });
      }
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
      if (emitTimerRef.current !== null) {
        window.clearTimeout(emitTimerRef.current);
        emitTimerRef.current = null;
      }
      onScrollElementReadyRef.current?.(null);
      viewRef.current = null;
      view.destroy();
    };
  }, [docKey, codeHighlight, isSplit]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: phrases.current.reconfigure(codePhrases()) });
  }, [i18n.language]);

  // Hot-toggle line numbers without destroying EditorView (preserves undo stack & scroll)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: lineNumbersCompartmentRef.current.reconfigure(
        buildLineNumbersExtension(showLineNumbers),
      ),
    });
  }, [showLineNumbers]);

  // Hot-switch light/dark syntax theme without destroying EditorView
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(isDark ? darkSurfaceTheme : lightSurfaceTheme),
    });
  }, [isDark]);

  // Sync external edits (e.g. from the preview pane in split mode) using a minimal
  // diff patch so CodeMirror keeps measured line heights, selection, and scroll anchor.
  // Fast O(1) bailout when `value` came from our own keystroke emission or while typing.
  useLayoutEffect(() => {
    if (pendingChange.current || value === lastEmittedValueRef.current) return;
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    lastEmittedValueRef.current = value;
    const diff = computeMinimalDiff(current, value);
    if (!diff) return;

    const scroller = view.scrollDOM;
    let anchorPos: number | null = null;
    let anchorLineOffsetInViewport = 0;
    const scrollerRect = scroller.getBoundingClientRect();
    const probePos = view.posAtCoords({
      x: scrollerRect.left + 48,
      y: scrollerRect.top + 28,
    });
    if (probePos !== null) {
      const lineInfo = view.state.doc.lineAt(probePos);
      const coords = view.coordsAtPos(lineInfo.from);
      if (coords) {
        anchorPos = view.state.changes(diff).mapPos(lineInfo.from, 1);
        anchorLineOffsetInViewport = coords.top - scrollerRect.top;
      }
    }

    isSyncingExternalRef.current = true;
    try {
      view.dispatch({
        changes: diff,
        annotations: Transaction.addToHistory.of(false),
      });
    } finally {
      isSyncingExternalRef.current = false;
    }

    if (anchorPos !== null) {
      const targetPos = anchorPos;
      const targetOffset = anchorLineOffsetInViewport;
      requestAnimationFrame(() => {
        const currentView = viewRef.current;
        if (!currentView) return;
        const info = currentView.state.doc.lineAt(Math.min(currentView.state.doc.length, targetPos));
        const coords = currentView.coordsAtPos(info.from);
        if (!coords) return;
        const nextRect = currentView.scrollDOM.getBoundingClientRect();
        const delta = coords.top - nextRect.top - targetOffset;
        if (Math.abs(delta) > 1) {
          currentView.scrollDOM.scrollTop += delta;
        }
      });
    }
  }, [value]);

  return (
    <section
      ref={hostRef}
      className="mdkit-source-host"
      style={syntaxStyle(family, mode, syntax, true)}
      data-line-numbers={showLineNumbers ? 'true' : 'false'}
    />
  );
});
