import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Theme } from '@astryxdesign/core/theme';
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout';
import { VStack, HStack, StackItem } from '@astryxdesign/core/Stack';
import { Center } from '@astryxdesign/core/Center';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { useHotkeys, useMediaQuery } from '@astryxdesign/core/hooks';
import { useToast } from '@astryxdesign/core/Toast';
import {
  PlusIcon,
  FolderOpenIcon,
  DocumentTextIcon,
} from '@heroicons/react/24/outline';
import { neutralTheme } from './themes/neutral/neutralTheme';
import {
  MAIN_PANEL_MIN_WIDTH,
  SIDEBAR_AUTO_MAX_WIDTH,
  SIDEBAR_AUTO_RATIO_PERCENT,
  SIDEBAR_FIXED_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_NARROW_MAX_PERCENT,
  SPLIT_RATIO_MAX,
  SPLIT_RATIO_MIN,
  useEditorStore,
} from './store/useEditorStore';
import {
  composeRawMarkdown,
  extractOutlineFromParsed,
  parseFrontmatter,
} from './lib/frontmatter';
import {
  ALIGN_TOP_MARGIN,
  buildHybridSyncAnchors,
  buildPreviewHeadingOffsets,
  computePreviewHeadingScrollTop,
  extractMarkdownTopLevelBlocks,
  findActiveHeadingIdByOffset,
  flashPreviewHeading,
  mapAnchorScroll,
  resolvePreviewHeadingElement,
  runSynchronizedJump,
  type CachedHeadingOffset,
  type JumpTarget,
  type ParsedMarkdownBlocks,
  type ScrollAnchor,
} from './lib/splitScrollSync';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { EditorTabs } from './components/EditorTabs';
import { FrontmatterBar } from './components/FrontmatterBar';
import {
  MilkdownEditor,
  type MilkdownEditorHandle,
} from './components/MilkdownEditor';
import {
  SourceEditor,
  type SourceEditorHandle,
} from './components/SourceEditor';
import { OutlinePanel } from './components/OutlinePanel';
import { SearchDialog } from './components/SearchDialog';
import { ConfirmDialogs } from './components/ConfirmDialogs';
import { SettingsView } from './components/SettingsView';
import { StatusBar } from './components/StatusBar';
import type { ContentWidthPreset, OutlineHeading } from './types/editor';

const WIDTH_MAP: Record<ContentWidthPreset, string> = {
  compact: '720px',
  standard: '860px',
  wide: '1080px',
  full: '100%',
};

const SCROLL_NAV_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' ',
]);

type CoordinatorMode =
  | 'idle'
  | 'user-source'
  | 'user-preview'
  | 'jumping'
  | 'jump-settled';

function WorkspaceApp({ isDark }: { isDark: boolean }) {
  const showToast = useToast();
  const [scrollContainerEl, setScrollContainerEl] =
    useState<HTMLDivElement | null>(null);
  const [sourceScrollEl, setSourceScrollEl] = useState<HTMLElement | null>(null);
  const [splitPreviewScrollEl, setSplitPreviewScrollEl] =
    useState<HTMLElement | null>(null);

  const sourceEditorRef = useRef<SourceEditorHandle | null>(null);
  const milkdownEditorRef = useRef<MilkdownEditorHandle | null>(null);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);
  const sidebarAsideRef = useRef<HTMLElement | null>(null);
  const splitStageRef = useRef<HTMLDivElement | null>(null);

  // Unified scroll & outline jump coordinator refs (zero React re-renders during scroll)
  const coordinatorModeRef = useRef<CoordinatorMode>('idle');
  const activeSplitPaneRef = useRef<'source' | 'preview'>('preview');
  const cancelJumpRef = useRef<(() => void) | null>(null);
  const anchorsRef = useRef<ScrollAnchor[]>([{ line: 1, prev: 0 }]);
  const anchorsDirtyRef = useRef<boolean>(true);
  const previewHeadingOffsetsRef = useRef<CachedHeadingOffset[]>([]);
  const lastPublishedHeadingIdRef = useRef<string>('');
  const anchorRebuildTimerRef = useRef<number | null>(null);
  const anchorRebuildRafRef = useRef<number>(0);
  const headingOffsetRafRef = useRef<number>(0);
  const userIdleTimerRef = useRef<number | null>(null);
  const splitScrollVisTimerRef = useRef<number | null>(null);
  const spyRafRef = useRef<number>(0);
  const previewToSourceRefineRafRef = useRef<number>(0);
  const programmaticSourceTopRef = useRef<number | null>(null);
  const programmaticPreviewTopRef = useRef<number | null>(null);
  const ignoreSourceScrollUntilRef = useRef<number>(0);
  const ignorePreviewScrollUntilRef = useRef<number>(0);
  const splitResizeObserverRef = useRef<ResizeObserver | null>(null);
  const observedProseElRef = useRef<Element | null>(null);
  const parsedBlocksRef = useRef<ParsedMarkdownBlocks | null>(null);

  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [isResizingSplit, setIsResizingSplit] = useState(false);
  const dragStartRef = useRef<{
    startX: number;
    startWidth: number;
    contentWidth: number;
  } | null>(null);
  const splitDragRef = useRef<{
    stageLeft: number;
    stageWidth: number;
  } | null>(null);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const viewMode = useEditorStore((s) => s.viewMode);
  const activeView = useEditorStore((s) => s.activeView);
  const headings = useEditorStore((s) => s.headings);
  const settings = useEditorStore((s) => s.settings);
  const isSidebarCollapsed = useEditorStore((s) => s.isSidebarCollapsed);
  const sidebarManualWidth = useEditorStore((s) => s.sidebarManualWidth);
  const splitRatio = useEditorStore((s) => s.splitRatio);

  const createNewTab = useEditorStore((s) => s.createNewTab);
  const requestCloseTab = useEditorStore((s) => s.requestCloseTab);
  const updateActiveContent = useEditorStore((s) => s.updateActiveContent);
  const openFileViaDialog = useEditorStore((s) => s.openFileViaDialog);
  const openWorkspaceFolder = useEditorStore((s) => s.openWorkspaceFolder);
  const loadAllWorkspaces = useEditorStore((s) => s.loadAllWorkspaces);
  const saveActiveFile = useEditorStore((s) => s.saveActiveFile);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const setActiveView = useEditorStore((s) => s.setActiveView);
  const setHeadings = useEditorStore((s) => s.setHeadings);
  const setActiveHeadingId = useEditorStore((s) => s.setActiveHeadingId);
  const setCursorInfo = useEditorStore((s) => s.setCursorInfo);
  const setSearchOpen = useEditorStore((s) => s.setSearchOpen);
  const setCommandPaletteOpen = useEditorStore((s) => s.setCommandPaletteOpen);
  const setSidebarManualWidth = useEditorStore((s) => s.setSidebarManualWidth);
  const resetSidebarWidth = useEditorStore((s) => s.resetSidebarWidth);
  const setSplitRatio = useEditorStore((s) => s.setSplitRatio);
  const resetSplitRatio = useEditorStore((s) => s.resetSplitRatio);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );

  // Parse YAML frontmatter ONCE per content change
  const parsedDoc = useMemo(
    () => (activeTab ? parseFrontmatter(activeTab.content) : null),
    [activeTab?.content],
  );

  // Only extract source line-numbered headings when Source or Split mode needs them
  const sourceHeadings = useMemo(
    () =>
      activeTab && parsedDoc && (viewMode === 'source' || viewMode === 'split')
        ? extractOutlineFromParsed(parsedDoc, activeTab.content)
        : [],
    [activeTab?.content, parsedDoc, viewMode],
  );

  // Merge source line numbers onto Milkdown headings in split mode so Outline
  // clicks and scroll-spy align both Source and Preview to the exact same heading.
  const effectiveHeadings = useMemo(() => {
    if (viewMode === 'source') return sourceHeadings;
    if (viewMode !== 'split') return headings;
    if (headings.length === 0) return sourceHeadings;
    return headings.map((h, idx) => ({
      ...h,
      line: h.line ?? sourceHeadings[idx]?.line,
    }));
  }, [viewMode, headings, sourceHeadings]);

  const effectiveHeadingsRef = useRef<OutlineHeading[]>(effectiveHeadings);
  effectiveHeadingsRef.current = effectiveHeadings;
  const splitScrollSyncRef = useRef(settings.splitScrollSync);
  splitScrollSyncRef.current = settings.splitScrollSync;
  const activeTabContentRef = useRef<string>(activeTab?.content ?? '');
  activeTabContentRef.current = activeTab?.content ?? '';
  const parsedDocRef = useRef(parsedDoc);
  parsedDocRef.current = parsedDoc;

  const hasOpenDocument = Boolean(activeTab && parsedDoc);

  // Restore persisted workspace folders on startup
  useEffect(() => {
    void loadAllWorkspaces();
  }, [loadAllWorkspaces]);

  // Publish active heading ID to Zustand ONLY when it actually changes
  const publishActiveHeading = useCallback(
    (id: string) => {
      if (id === lastPublishedHeadingIdRef.current) return;
      lastPublishedHeadingIdRef.current = id;
      setActiveHeadingId(id);
    },
    [setActiveHeadingId],
  );

  // Toggle `.mdkit-is-scrolling` directly on the two split scroll containers
  // (zero React re-renders, zero full-subtree style invalidation)
  const markSplitScrolling = useCallback(() => {
    if (sourceScrollEl && !sourceScrollEl.classList.contains('mdkit-is-scrolling')) {
      sourceScrollEl.classList.add('mdkit-is-scrolling');
    }
    if (
      splitPreviewScrollEl &&
      !splitPreviewScrollEl.classList.contains('mdkit-is-scrolling')
    ) {
      splitPreviewScrollEl.classList.add('mdkit-is-scrolling');
    }
    if (splitScrollVisTimerRef.current !== null) {
      window.clearTimeout(splitScrollVisTimerRef.current);
    }
    splitScrollVisTimerRef.current = window.setTimeout(() => {
      sourceScrollEl?.classList.remove('mdkit-is-scrolling');
      splitPreviewScrollEl?.classList.remove('mdkit-is-scrolling');
      splitScrollVisTimerRef.current = null;
    }, 760);
  }, [sourceScrollEl, splitPreviewScrollEl]);

  // Cache preview heading offsets so ScrollSpy does zero DOM reads during scroll
  const rebuildPreviewHeadingOffsetsNow = useCallback(() => {
    const previewEl =
      viewMode === 'split'
        ? splitPreviewScrollEl
        : viewMode === 'wysiwyg'
          ? scrollContainerEl
          : null;
    if (!previewEl || effectiveHeadingsRef.current.length === 0) {
      previewHeadingOffsetsRef.current = [];
      return;
    }
    previewHeadingOffsetsRef.current = buildPreviewHeadingOffsets(
      effectiveHeadingsRef.current,
      previewEl,
    );
  }, [viewMode, splitPreviewScrollEl, scrollContainerEl]);

  const schedulePreviewHeadingOffsetsRebuild = useCallback(() => {
    if (headingOffsetRafRef.current !== 0) {
      cancelAnimationFrame(headingOffsetRafRef.current);
    }
    headingOffsetRafRef.current = requestAnimationFrame(() => {
      headingOffsetRafRef.current = 0;
      rebuildPreviewHeadingOffsetsNow();
    });
  }, [rebuildPreviewHeadingOffsetsNow]);

  // Rebuild cached hybrid line <-> preview anchor map (100% immune to CM6 wrap drift)
  const rebuildAnchorsNow = useCallback(() => {
    if (
      viewMode !== 'split' ||
      !splitPreviewScrollEl ||
      !activeTabContentRef.current
    ) {
      anchorsRef.current = [{ line: 1, prev: 0 }];
      anchorsDirtyRef.current = false;
      return;
    }
    if (!parsedBlocksRef.current) {
      parsedBlocksRef.current = extractMarkdownTopLevelBlocks(
        activeTabContentRef.current,
        parsedDocRef.current,
      );
    }
    const totalSourceLines =
      sourceEditorRef.current?.getLineCount() ??
      activeTabContentRef.current.split(/\r?\n/).length;
    anchorsRef.current = buildHybridSyncAnchors({
      parsedBlocks: parsedBlocksRef.current,
      totalSourceLines,
      previewScrollEl: splitPreviewScrollEl,
    });
    anchorsDirtyRef.current = false;
  }, [viewMode, splitPreviewScrollEl]);

  // Never rebuild full-document anchors mid-scroll; defer to idle debounce instead
  const scheduleAnchorRebuild = useCallback(
    (immediate = false) => {
      anchorsDirtyRef.current = true;
      const mode = coordinatorModeRef.current;
      if (
        !immediate &&
        (mode === 'user-source' || mode === 'user-preview' || mode === 'jumping')
      ) {
        return;
      }
      if (anchorRebuildTimerRef.current !== null) {
        window.clearTimeout(anchorRebuildTimerRef.current);
        anchorRebuildTimerRef.current = null;
      }
      const runInRaf = () => {
        if (anchorRebuildRafRef.current !== 0) {
          cancelAnimationFrame(anchorRebuildRafRef.current);
        }
        anchorRebuildRafRef.current = requestAnimationFrame(() => {
          anchorRebuildRafRef.current = 0;
          rebuildAnchorsNow();
          rebuildPreviewHeadingOffsetsNow();
        });
      };
      if (immediate) {
        runInRaf();
      } else {
        anchorRebuildTimerRef.current = window.setTimeout(() => {
          anchorRebuildTimerRef.current = null;
          runInRaf();
        }, 180);
      }
    },
    [rebuildAnchorsNow, rebuildPreviewHeadingOffsetsNow],
  );

  // Called when Milkdown finishes async mount, Mermaid diagram renders, or external sync applies
  const handlePreviewLayoutUpdated = useCallback(() => {
    // Attach ResizeObserver to `.ProseMirror` once async Crepe mount creates it
    if (viewMode === 'split' && splitPreviewScrollEl && splitResizeObserverRef.current) {
      const proseEl = splitPreviewScrollEl.querySelector('.ProseMirror');
      if (proseEl && proseEl !== observedProseElRef.current) {
        if (observedProseElRef.current) {
          splitResizeObserverRef.current.unobserve(observedProseElRef.current);
        }
        splitResizeObserverRef.current.observe(proseEl);
        observedProseElRef.current = proseEl;
      }
    }
    schedulePreviewHeadingOffsetsRebuild();
    if (viewMode === 'split') {
      scheduleAnchorRebuild(true);
    }
  }, [
    viewMode,
    splitPreviewScrollEl,
    schedulePreviewHeadingOffsetsRebuild,
    scheduleAnchorRebuild,
  ]);

  // Zero-reflow ScrollSpy: O(log H) binary search on cached heading offsets (Preview)
  // or O(log N) CodeMirror lineBlockAtHeight (Source)
  const computeActiveHeading = useCallback(
    (driver: 'preview' | 'source') => {
      const list = effectiveHeadingsRef.current;
      if (list.length === 0) return;

      if (driver === 'source') {
        const scroller = sourceScrollEl;
        if (!scroller) return;
        if (scroller.scrollTop <= 4) {
          publishActiveHeading(list[0].id);
          return;
        }
        const topLine = sourceEditorRef.current?.getTopVisibleLine(44);
        if (topLine == null) return;
        let nextId = list[0].id;
        for (let i = 0; i < list.length; i += 1) {
          const hLine = list[i].line;
          if (hLine != null && hLine <= topLine) {
            nextId = list[i].id;
          } else if (hLine != null) {
            break;
          }
        }
        publishActiveHeading(nextId);
        return;
      }

      const previewEl =
        viewMode === 'split' ? splitPreviewScrollEl : scrollContainerEl;
      if (!previewEl) return;
      if (previewHeadingOffsetsRef.current.length === 0) {
        rebuildPreviewHeadingOffsetsNow();
      }
      const nextId = findActiveHeadingIdByOffset(
        previewHeadingOffsetsRef.current,
        previewEl.scrollTop,
        44,
      );
      if (nextId) {
        publishActiveHeading(nextId);
      }
    },
    [
      viewMode,
      sourceScrollEl,
      splitPreviewScrollEl,
      scrollContainerEl,
      publishActiveHeading,
      rebuildPreviewHeadingOffsetsNow,
    ],
  );

  const scheduleSpyCompute = useCallback(
    (driver: 'preview' | 'source') => {
      if (spyRafRef.current !== 0) return;
      spyRafRef.current = requestAnimationFrame(() => {
        spyRafRef.current = 0;
        if (
          coordinatorModeRef.current === 'jumping' ||
          coordinatorModeRef.current === 'jump-settled'
        ) {
          return;
        }
        computeActiveHeading(driver);
      });
    },
    [computeActiveHeading],
  );

  // Invalidate cached parsed blocks when document content changes in split mode
  useEffect(() => {
    parsedBlocksRef.current = null;
    if (viewMode === 'split' && hasOpenDocument) {
      scheduleAnchorRebuild(false);
    }
  }, [activeTab?.content, viewMode, hasOpenDocument, scheduleAnchorRebuild]);

  // Rebuild cached preview heading offsets when headings or typography change
  useEffect(() => {
    if (viewMode === 'source' || !hasOpenDocument) return;
    schedulePreviewHeadingOffsetsRebuild();
    return () => {
      if (headingOffsetRafRef.current !== 0) {
        cancelAnimationFrame(headingOffsetRafRef.current);
        headingOffsetRafRef.current = 0;
      }
    };
  }, [
    viewMode,
    hasOpenDocument,
    effectiveHeadings,
    settings.showFrontmatter,
    settings.fontSize,
    settings.lineHeight,
    settings.contentWidth,
    splitRatio,
    schedulePreviewHeadingOffsetsRebuild,
  ]);

  // Observe layout resizes in single wysiwyg mode to keep cached heading offsets fresh
  useEffect(() => {
    if (viewMode !== 'wysiwyg' || !scrollContainerEl || !hasOpenDocument) return;
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      schedulePreviewHeadingOffsetsRebuild();
    });
    ro.observe(scrollContainerEl);
    const firstChild = scrollContainerEl.firstElementChild;
    if (firstChild) ro.observe(firstChild);
    return () => ro.disconnect();
  }, [viewMode, scrollContainerEl, hasOpenDocument, schedulePreviewHeadingOffsetsRebuild]);

  // Reset scroll positions and coordinator state when switching tabs
  useEffect(() => {
    cancelJumpRef.current?.();
    cancelJumpRef.current = null;
    coordinatorModeRef.current = 'idle';
    programmaticSourceTopRef.current = null;
    programmaticPreviewTopRef.current = null;
    previewHeadingOffsetsRef.current = [];
    anchorsRef.current = [{ line: 1, prev: 0 }];
    anchorsDirtyRef.current = true;
    lastPublishedHeadingIdRef.current = '';
    setActiveHeadingId(effectiveHeadingsRef.current[0]?.id ?? '');

    if (scrollContainerEl) scrollContainerEl.scrollTop = 0;
    if (sourceScrollEl) sourceScrollEl.scrollTop = 0;
    if (splitPreviewScrollEl) splitPreviewScrollEl.scrollTop = 0;
  }, [
    activeTabId,
    scrollContainerEl,
    sourceScrollEl,
    splitPreviewScrollEl,
    setActiveHeadingId,
  ]);

  // Reset coordinator state when switching view modes
  useEffect(() => {
    cancelJumpRef.current?.();
    cancelJumpRef.current = null;
    coordinatorModeRef.current = 'idle';
    programmaticSourceTopRef.current = null;
    programmaticPreviewTopRef.current = null;
    ignoreSourceScrollUntilRef.current = 0;
    ignorePreviewScrollUntilRef.current = 0;
    previewHeadingOffsetsRef.current = [];
    anchorsRef.current = [{ line: 1, prev: 0 }];
    anchorsDirtyRef.current = true;
  }, [viewMode]);

  // Observe Split mode layout/resize changes to refresh cached hybrid block anchors
  useEffect(() => {
    if (
      viewMode !== 'split' ||
      !sourceScrollEl ||
      !splitPreviewScrollEl ||
      !hasOpenDocument
    ) {
      return;
    }

    scheduleAnchorRebuild(true);

    let resizeObserver: ResizeObserver | null = null;
    observedProseElRef.current = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        scheduleAnchorRebuild(false);
      });
      splitResizeObserverRef.current = resizeObserver;
      resizeObserver.observe(splitPreviewScrollEl);
      resizeObserver.observe(sourceScrollEl);
      const previewContent = splitPreviewScrollEl.firstElementChild;
      if (previewContent) {
        resizeObserver.observe(previewContent);
      }
      const proseEl = splitPreviewScrollEl.querySelector('.ProseMirror');
      if (proseEl) {
        resizeObserver.observe(proseEl);
        observedProseElRef.current = proseEl;
      }
    }

    const onImageLoad = () => scheduleAnchorRebuild(false);
    const onWindowResize = () => scheduleAnchorRebuild(false);
    splitPreviewScrollEl.addEventListener('load', onImageLoad, true);
    window.addEventListener('resize', onWindowResize, { passive: true });

    return () => {
      resizeObserver?.disconnect();
      splitResizeObserverRef.current = null;
      observedProseElRef.current = null;
      splitPreviewScrollEl.removeEventListener('load', onImageLoad, true);
      window.removeEventListener('resize', onWindowResize);
      if (anchorRebuildTimerRef.current !== null) {
        window.clearTimeout(anchorRebuildTimerRef.current);
        anchorRebuildTimerRef.current = null;
      }
      if (anchorRebuildRafRef.current !== 0) {
        cancelAnimationFrame(anchorRebuildRafRef.current);
        anchorRebuildRafRef.current = 0;
      }
    };
  }, [
    viewMode,
    sourceScrollEl,
    splitPreviewScrollEl,
    hasOpenDocument,
    settings.showFrontmatter,
    settings.fontSize,
    settings.lineHeight,
    splitRatio,
    activeTabId,
    scheduleAnchorRebuild,
  ]);

  // Unified Split-Mode Scroll Sync & ScrollSpy (deterministic state machine)
  useEffect(() => {
    if (
      viewMode !== 'split' ||
      !sourceScrollEl ||
      !splitPreviewScrollEl ||
      !hasOpenDocument
    ) {
      return;
    }

    const scheduleIdleRelease = (delayMs = 150) => {
      if (userIdleTimerRef.current !== null) {
        window.clearTimeout(userIdleTimerRef.current);
      }
      userIdleTimerRef.current = window.setTimeout(() => {
        userIdleTimerRef.current = null;
        if (
          coordinatorModeRef.current === 'user-source' ||
          coordinatorModeRef.current === 'user-preview'
        ) {
          coordinatorModeRef.current = 'idle';
          if (anchorsDirtyRef.current) {
            scheduleAnchorRebuild(false);
          }
        }
      }, delayMs);
    };

    const claimUserControl = (pane: 'source' | 'preview') => {
      if (coordinatorModeRef.current === 'jumping') {
        cancelJumpRef.current?.();
        cancelJumpRef.current = null;
      }
      if (previewToSourceRefineRafRef.current !== 0) {
        cancelAnimationFrame(previewToSourceRefineRafRef.current);
        previewToSourceRefineRafRef.current = 0;
      }
      activeSplitPaneRef.current = pane;
      coordinatorModeRef.current =
        pane === 'source' ? 'user-source' : 'user-preview';
      if (pane === 'source') {
        programmaticSourceTopRef.current = null;
        ignoreSourceScrollUntilRef.current = 0;
      } else {
        programmaticPreviewTopRef.current = null;
        ignorePreviewScrollUntilRef.current = 0;
      }
      scheduleIdleRelease(160);
    };

    const onSourceUserInput = () => claimUserControl('source');
    const onPreviewUserInput = () => claimUserControl('preview');
    const onSourceKeyDown = (e: KeyboardEvent) => {
      if (SCROLL_NAV_KEYS.has(e.key)) claimUserControl('source');
    };
    const onPreviewKeyDown = (e: KeyboardEvent) => {
      if (SCROLL_NAV_KEYS.has(e.key)) claimUserControl('preview');
    };

    const onSourceScroll = () => {
      markSplitScrolling();
      const mode = coordinatorModeRef.current;
      if (mode === 'jumping' || mode === 'jump-settled') {
        return;
      }
      if (
        mode !== 'user-source' &&
        performance.now() < ignoreSourceScrollUntilRef.current
      ) {
        return;
      }
      if (programmaticSourceTopRef.current !== null) {
        const expected = programmaticSourceTopRef.current;
        if (Math.abs(sourceScrollEl.scrollTop - expected) <= 2) {
          programmaticSourceTopRef.current = null;
          return;
        }
        programmaticSourceTopRef.current = null;
      }
      if (mode === 'user-preview') {
        return;
      }

      coordinatorModeRef.current = 'user-source';
      activeSplitPaneRef.current = 'source';
      scheduleIdleRelease(150);

      if (splitScrollSyncRef.current) {
        if (anchorsRef.current.length <= 1) {
          rebuildAnchorsNow();
        }
        const fracLine =
          sourceEditorRef.current?.getViewportFractionalLine(ALIGN_TOP_MARGIN);
        if (fracLine != null) {
          const mappedPrev = mapAnchorScroll(
            fracLine,
            anchorsRef.current,
            'line',
            'prev',
          );
          if (Math.abs(splitPreviewScrollEl.scrollTop - mappedPrev) > 0.5) {
            ignorePreviewScrollUntilRef.current = performance.now() + 140;
            splitPreviewScrollEl.scrollTop = mappedPrev;
            programmaticPreviewTopRef.current = splitPreviewScrollEl.scrollTop;
          }
        }
      }
      scheduleSpyCompute('source');
    };

    const onPreviewScroll = () => {
      markSplitScrolling();
      const mode = coordinatorModeRef.current;
      if (mode === 'jumping' || mode === 'jump-settled') {
        return;
      }
      if (
        mode !== 'user-preview' &&
        performance.now() < ignorePreviewScrollUntilRef.current
      ) {
        return;
      }
      if (programmaticPreviewTopRef.current !== null) {
        const expected = programmaticPreviewTopRef.current;
        if (Math.abs(splitPreviewScrollEl.scrollTop - expected) <= 2) {
          programmaticPreviewTopRef.current = null;
          return;
        }
        programmaticPreviewTopRef.current = null;
      }
      if (mode === 'user-source') {
        return;
      }

      coordinatorModeRef.current = 'user-preview';
      activeSplitPaneRef.current = 'preview';
      scheduleIdleRelease(150);

      if (splitScrollSyncRef.current) {
        if (anchorsRef.current.length <= 1) {
          rebuildAnchorsNow();
        }
        const targetFracLine = mapAnchorScroll(
          splitPreviewScrollEl.scrollTop,
          anchorsRef.current,
          'prev',
          'line',
        );
        const applySourceTop = () => {
          const mappedSrc =
            sourceEditorRef.current?.getScrollTopForFractionalLine(
              targetFracLine,
              ALIGN_TOP_MARGIN,
            );
          if (
            mappedSrc != null &&
            Math.abs(sourceScrollEl.scrollTop - mappedSrc) > 0.5
          ) {
            ignoreSourceScrollUntilRef.current = performance.now() + 140;
            sourceScrollEl.scrollTop = mappedSrc;
            programmaticSourceTopRef.current = sourceScrollEl.scrollTop;
          }
        };
        applySourceTop();
        // If CodeMirror scrolled into previously unmeasured wrapped lines,
        // refine once on the next frame now that the target line is measured.
        if (previewToSourceRefineRafRef.current !== 0) {
          cancelAnimationFrame(previewToSourceRefineRafRef.current);
        }
        if (targetFracLine > 1.05) {
          previewToSourceRefineRafRef.current = requestAnimationFrame(() => {
            previewToSourceRefineRafRef.current = 0;
            if (
              coordinatorModeRef.current === 'user-preview' ||
              coordinatorModeRef.current === 'idle'
            ) {
              applySourceTop();
            }
          });
        }
      }
      scheduleSpyCompute('preview');
    };

    sourceScrollEl.addEventListener('wheel', onSourceUserInput, { passive: true });
    sourceScrollEl.addEventListener('pointerdown', onSourceUserInput, { passive: true });
    sourceScrollEl.addEventListener('touchstart', onSourceUserInput, { passive: true });
    sourceScrollEl.addEventListener('keydown', onSourceKeyDown, { passive: true });
    sourceScrollEl.addEventListener('scroll', onSourceScroll, { passive: true });

    splitPreviewScrollEl.addEventListener('wheel', onPreviewUserInput, { passive: true });
    splitPreviewScrollEl.addEventListener('pointerdown', onPreviewUserInput, { passive: true });
    splitPreviewScrollEl.addEventListener('touchstart', onPreviewUserInput, { passive: true });
    splitPreviewScrollEl.addEventListener('keydown', onPreviewKeyDown, { passive: true });
    splitPreviewScrollEl.addEventListener('scroll', onPreviewScroll, { passive: true });

    scheduleSpyCompute(activeSplitPaneRef.current);

    return () => {
      sourceScrollEl.removeEventListener('wheel', onSourceUserInput);
      sourceScrollEl.removeEventListener('pointerdown', onSourceUserInput);
      sourceScrollEl.removeEventListener('touchstart', onSourceUserInput);
      sourceScrollEl.removeEventListener('keydown', onSourceKeyDown);
      sourceScrollEl.removeEventListener('scroll', onSourceScroll);

      splitPreviewScrollEl.removeEventListener('wheel', onPreviewUserInput);
      splitPreviewScrollEl.removeEventListener('pointerdown', onPreviewUserInput);
      splitPreviewScrollEl.removeEventListener('touchstart', onPreviewUserInput);
      splitPreviewScrollEl.removeEventListener('keydown', onPreviewKeyDown);
      splitPreviewScrollEl.removeEventListener('scroll', onPreviewScroll);

      sourceScrollEl.classList.remove('mdkit-is-scrolling');
      splitPreviewScrollEl.classList.remove('mdkit-is-scrolling');

      if (userIdleTimerRef.current !== null) {
        window.clearTimeout(userIdleTimerRef.current);
        userIdleTimerRef.current = null;
      }
      if (splitScrollVisTimerRef.current !== null) {
        window.clearTimeout(splitScrollVisTimerRef.current);
        splitScrollVisTimerRef.current = null;
      }
      if (spyRafRef.current !== 0) {
        cancelAnimationFrame(spyRafRef.current);
        spyRafRef.current = 0;
      }
      if (previewToSourceRefineRafRef.current !== 0) {
        cancelAnimationFrame(previewToSourceRefineRafRef.current);
        previewToSourceRefineRafRef.current = 0;
      }
    };
  }, [
    viewMode,
    sourceScrollEl,
    splitPreviewScrollEl,
    hasOpenDocument,
    activeTabId,
    markSplitScrolling,
    rebuildAnchorsNow,
    scheduleAnchorRebuild,
    scheduleSpyCompute,
  ]);

  // Single-pane ScrollSpy (works in BOTH wysiwyg AND pure source mode!)
  useEffect(() => {
    if (viewMode === 'split' || !hasOpenDocument) return;
    const targetEl =
      viewMode === 'source' ? sourceScrollEl : scrollContainerEl;
    if (!targetEl) return;

    const driver: 'source' | 'preview' =
      viewMode === 'source' ? 'source' : 'preview';

    const onUserInterrupt = () => {
      if (coordinatorModeRef.current === 'jumping') {
        cancelJumpRef.current?.();
        cancelJumpRef.current = null;
      }
      if (
        coordinatorModeRef.current === 'jumping' ||
        coordinatorModeRef.current === 'jump-settled'
      ) {
        coordinatorModeRef.current = 'idle';
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (SCROLL_NAV_KEYS.has(e.key)) onUserInterrupt();
    };

    const onScroll = () => {
      if (
        coordinatorModeRef.current === 'jumping' ||
        coordinatorModeRef.current === 'jump-settled'
      ) {
        return;
      }
      scheduleSpyCompute(driver);
    };

    targetEl.addEventListener('wheel', onUserInterrupt, { passive: true });
    targetEl.addEventListener('pointerdown', onUserInterrupt, { passive: true });
    targetEl.addEventListener('touchstart', onUserInterrupt, { passive: true });
    targetEl.addEventListener('keydown', onKeyDown, { passive: true });
    targetEl.addEventListener('scroll', onScroll, { passive: true });

    scheduleSpyCompute(driver);

    return () => {
      targetEl.removeEventListener('wheel', onUserInterrupt);
      targetEl.removeEventListener('pointerdown', onUserInterrupt);
      targetEl.removeEventListener('touchstart', onUserInterrupt);
      targetEl.removeEventListener('keydown', onKeyDown);
      targetEl.removeEventListener('scroll', onScroll);
      if (spyRafRef.current !== 0) {
        cancelAnimationFrame(spyRafRef.current);
        spyRafRef.current = 0;
      }
      if (previewToSourceRefineRafRef.current !== 0) {
        cancelAnimationFrame(previewToSourceRefineRafRef.current);
        previewToSourceRefineRafRef.current = 0;
      }
    };
  }, [
    viewMode,
    hasOpenDocument,
    sourceScrollEl,
    scrollContainerEl,
    scheduleSpyCompute,
  ]);

  // Unified Outline click handler (distance-adaptive synchronized jump + arrival flash)
  const handleOutlineSelect = useCallback(
    (heading: OutlineHeading, index: number) => {
      cancelJumpRef.current?.();
      cancelJumpRef.current = null;

      coordinatorModeRef.current = 'jumping';
      programmaticSourceTopRef.current = null;
      programmaticPreviewTopRef.current = null;
      publishActiveHeading(heading.id);

      const targets: JumpTarget[] = [];
      let flashHeadingEl: HTMLElement | null = null;
      let flashSourceLine: number | null = null;

      const addPreviewTarget = (container: HTMLElement | null) => {
        if (!container) return;
        const el = resolvePreviewHeadingElement(heading.id, index, container);
        if (!el) return;
        flashHeadingEl = el;
        targets.push({
          el: container,
          targetTop: computePreviewHeadingScrollTop(
            el,
            container,
            ALIGN_TOP_MARGIN,
          ),
        });
      };

      const addSourceTarget = () => {
        if (!sourceScrollEl || heading.line == null) return;
        const line = heading.line;
        const lineTop = sourceEditorRef.current?.getLineOffsetTop(line);
        if (lineTop == null) return;
        flashSourceLine = line;
        targets.push({
          el: sourceScrollEl,
          targetTop: Math.max(0, lineTop - ALIGN_TOP_MARGIN),
          refineTop: () =>
            sourceEditorRef.current?.refineLineScrollTop(
              line,
              ALIGN_TOP_MARGIN,
            ) ?? null,
        });
      };

      if (viewMode === 'wysiwyg') {
        addPreviewTarget(scrollContainerEl);
      } else if (viewMode === 'source') {
        addSourceTarget();
      } else if (viewMode === 'split') {
        markSplitScrolling();
        if (splitScrollSyncRef.current) {
          addSourceTarget();
          addPreviewTarget(splitPreviewScrollEl);
        } else if (activeSplitPaneRef.current === 'source') {
          addSourceTarget();
        } else {
          addPreviewTarget(splitPreviewScrollEl);
        }
      }

      if (targets.length === 0) {
        coordinatorModeRef.current = 'jump-settled';
        return;
      }

      cancelJumpRef.current = runSynchronizedJump({
        targets,
        instantThresholdViewports: 1.5,
        shortDurationMs: 200,
        onComplete: () => {
          cancelJumpRef.current = null;
          programmaticSourceTopRef.current = null;
          programmaticPreviewTopRef.current = null;
          coordinatorModeRef.current = 'jump-settled';

          if (flashHeadingEl) {
            flashPreviewHeading(flashHeadingEl);
          }
          if (flashSourceLine !== null) {
            sourceEditorRef.current?.flashLine(flashSourceLine);
            if (viewMode === 'source') {
              sourceEditorRef.current?.focusLine(flashSourceLine);
            }
          }
          if (viewMode === 'split') {
            scheduleAnchorRebuild(true);
          }
        },
      });
    },
    [
      viewMode,
      scrollContainerEl,
      sourceScrollEl,
      splitPreviewScrollEl,
      publishActiveHeading,
      markSplitScrolling,
      scheduleAnchorRebuild,
    ],
  );

  // Optional auto-save for tabs bound to a local file path
  useEffect(() => {
    if (!settings.autoSave || !activeTab || !activeTab.filePath) return;
    if (activeTab.content === activeTab.savedContent) return;
    const timer = setTimeout(() => {
      void saveActiveFile(false);
    }, 1500);
    return () => clearTimeout(timer);
  }, [
    settings.autoSave,
    activeTab?.id,
    activeTab?.filePath,
    activeTab?.content,
    activeTab?.savedContent,
    saveActiveFile,
  ]);

  const handleSaveShortcut = useCallback(
    (saveAs = false) => {
      sourceEditorRef.current?.flushPendingChange();
      milkdownEditorRef.current?.flushPendingChange();
      void saveActiveFile(saveAs)
        .then((saved) => {
          if (saved) {
            showToast({ body: `已保存 ${saved}`, uniqueID: 'hotkey-save' });
          }
        })
        .catch((err) => {
          showToast({
            body: `保存失败：${err instanceof Error ? err.message : String(err)}`,
            type: 'error',
          });
        });
    },
    [saveActiveFile, showToast],
  );

  useHotkeys([
    {
      keys: 'ctrl+k',
      onPress: () => setCommandPaletteOpen(true),
      allowInInputs: true,
    },
    {
      keys: 'meta+k',
      onPress: () => setCommandPaletteOpen(true),
      allowInInputs: true,
    },
    {
      keys: 'ctrl+n',
      onPress: () => createNewTab(),
      allowInInputs: true,
    },
    {
      keys: 'ctrl+o',
      onPress: () => void openFileViaDialog(),
      allowInInputs: true,
    },
    {
      keys: 'ctrl+shift+o',
      onPress: () => void openWorkspaceFolder(),
      allowInInputs: true,
    },
    {
      keys: 'ctrl+s',
      onPress: () => handleSaveShortcut(false),
      allowInInputs: true,
    },
    {
      keys: 'ctrl+shift+s',
      onPress: () => handleSaveShortcut(true),
      allowInInputs: true,
    },
    {
      keys: 'ctrl+w',
      onPress: () => {
        if (activeTabId) requestCloseTab(activeTabId);
      },
      allowInInputs: true,
    },
    {
      keys: 'ctrl+/',
      onPress: () => {
        const nextMode =
          viewMode === 'wysiwyg'
            ? 'split'
            : viewMode === 'split'
              ? 'source'
              : 'wysiwyg';
        setViewMode(nextMode);
      },
      allowInInputs: true,
    },
    {
      keys: 'ctrl+shift+f',
      onPress: () => setSearchOpen(true),
      allowInInputs: true,
    },
    {
      keys: 'ctrl+,',
      onPress: () =>
        setActiveView(activeView === 'settings' ? 'editor' : 'settings'),
      allowInInputs: true,
    },
  ]);

  const handleSourceChange = useCallback(
    (val: string) => updateActiveContent(val, false),
    [updateActiveContent],
  );

  const handleMilkdownBodyChange = useCallback(
    (nextBody: string) => {
      const currentRaw = activeTabContentRef.current;
      if (!currentRaw && !activeTabId) return;
      if (viewMode === 'split') {
        coordinatorModeRef.current = 'user-preview';
        activeSplitPaneRef.current = 'preview';
        if (userIdleTimerRef.current !== null) {
          window.clearTimeout(userIdleTimerRef.current);
        }
        userIdleTimerRef.current = window.setTimeout(() => {
          userIdleTimerRef.current = null;
          if (coordinatorModeRef.current === 'user-preview') {
            coordinatorModeRef.current = 'idle';
          }
        }, 240);
      }
      const current = parsedDocRef.current ?? parseFrontmatter(currentRaw);
      const nextRaw = composeRawMarkdown(
        current.hasFrontmatter ? current.rawYaml : null,
        nextBody,
      );
      updateActiveContent(nextRaw, false);
    },
    [activeTabId, viewMode, updateActiveContent],
  );

  const handleFrontmatterChange = useCallback(
    (nextFullMarkdown: string) => {
      updateActiveContent(nextFullMarkdown, false);
    },
    [updateActiveContent],
  );

  // Drag handlers for the 8px gap between Left Sidebar and Main Content
  const handleSashPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isSidebarCollapsed || e.button !== 0) return;
    const rowEl = workspaceRowRef.current;
    const asideEl = sidebarAsideRef.current;
    if (!rowEl || !asideEl) return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    const rowStyle = window.getComputedStyle(rowEl);
    const padX =
      parseFloat(rowStyle.paddingLeft || '0') +
      parseFloat(rowStyle.paddingRight || '0');
    const contentWidth = Math.max(1, rowEl.clientWidth - padX);

    dragStartRef.current = {
      startX: e.clientX,
      startWidth: asideEl.getBoundingClientRect().width,
      contentWidth,
    };
    setIsResizingSidebar(true);
  };

  const handleSashPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const { startX, startWidth, contentWidth } = dragStartRef.current;
    const maxAllowed = settings.autoResizeSidebar
      ? Math.max(
          SIDEBAR_MIN_WIDTH,
          Math.min(
            SIDEBAR_MAX_WIDTH,
            contentWidth * (SIDEBAR_NARROW_MAX_PERCENT / 100),
            contentWidth - MAIN_PANEL_MIN_WIDTH,
          ),
        )
      : Math.max(
          SIDEBAR_MIN_WIDTH,
          Math.min(SIDEBAR_MAX_WIDTH, contentWidth - 240),
        );
    const nextWidth = Math.max(
      SIDEBAR_MIN_WIDTH,
      Math.min(maxAllowed, startWidth + (e.clientX - startX)),
    );
    setSidebarManualWidth(nextWidth);
  };

  const handleSashPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStartRef.current = null;
    setIsResizingSidebar(false);
  };

  const handleSashDoubleClick = () => {
    if (isSidebarCollapsed) return;
    if (settings.autoResizeSidebar) {
      resetSidebarWidth();
    } else {
      setSidebarManualWidth(SIDEBAR_FIXED_DEFAULT_WIDTH);
    }
  };

  // Drag handlers for the center divider sash between Source and Preview in split mode
  const handleSplitSashPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const stageEl = splitStageRef.current;
    if (!stageEl) return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = stageEl.getBoundingClientRect();
    splitDragRef.current = {
      stageLeft: rect.left,
      stageWidth: Math.max(1, rect.width),
    };
    setIsResizingSplit(true);
  };

  const handleSplitSashPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!splitDragRef.current) return;
    const { stageLeft, stageWidth } = splitDragRef.current;
    setSplitRatio((e.clientX - stageLeft) / stageWidth);
  };

  const handleSplitSashPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!splitDragRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    splitDragRef.current = null;
    setIsResizingSplit(false);
  };

  const editorCanvasStyle: CSSProperties = useMemo(
    () => ({
      maxWidth: WIDTH_MAP[settings.contentWidth],
      width: '100%',
      marginInline: 'auto',
      ['--mdkit-editor-font-size' as string]: `${settings.fontSize}px`,
      ['--mdkit-editor-line-height' as string]: String(settings.lineHeight),
    }),
    [settings.contentWidth, settings.fontSize, settings.lineHeight],
  );

  const editorTypographyVars: CSSProperties = useMemo(
    () => ({
      ['--mdkit-editor-font-size' as string]: `${settings.fontSize}px`,
      ['--mdkit-editor-line-height' as string]: String(settings.lineHeight),
      ['--mdkit-source-max-width' as string]: WIDTH_MAP[settings.contentWidth],
    }),
    [settings.contentWidth, settings.fontSize, settings.lineHeight],
  );

  const narrowYieldCeiling = `max(${SIDEBAR_MIN_WIDTH}px, min(${SIDEBAR_NARROW_MAX_PERCENT}%, calc(100% - ${MAIN_PANEL_MIN_WIDTH}px)))`;
  const fixedSidebarWidth = sidebarManualWidth ?? SIDEBAR_FIXED_DEFAULT_WIDTH;
  const sidebarPanelStyle: CSSProperties = settings.autoResizeSidebar
    ? sidebarManualWidth === null
      ? {
          width: `${SIDEBAR_AUTO_RATIO_PERCENT}%`,
          minWidth: SIDEBAR_MIN_WIDTH,
          maxWidth: `min(${SIDEBAR_AUTO_MAX_WIDTH}px, ${narrowYieldCeiling})`,
        }
      : {
          width: sidebarManualWidth,
          minWidth: SIDEBAR_MIN_WIDTH,
          maxWidth: `min(${SIDEBAR_MAX_WIDTH}px, ${narrowYieldCeiling})`,
        }
    : {
        width: fixedSidebarWidth,
        minWidth: SIDEBAR_MIN_WIDTH,
        maxWidth: SIDEBAR_MAX_WIDTH,
      };

  const isFixedScrollStage =
    hasOpenDocument && (viewMode === 'split' || viewMode === 'source');

  return (
    <div
      className="mdkit-shell"
      data-resizing={isResizingSidebar || isResizingSplit ? 'true' : undefined}>
      {/* Layer 1A: 顶部标题栏 */}
      <header className="mdkit-topbar">
        <TitleBar />
      </header>

      {/* Layer 1B: 左侧菜单栏 + 8px 渐变拖拽分割条 + 主内容区域（四周均留 8px 底层页面背景） */}
      <div ref={workspaceRowRef} className="mdkit-workspace-row">
        <aside
          ref={sidebarAsideRef}
          hidden={isSidebarCollapsed}
          className="mdkit-surface-panel mdkit-sidebar-panel"
          style={sidebarPanelStyle}
          aria-label="左侧菜单栏">
          <Sidebar />
        </aside>

        <div
          hidden={isSidebarCollapsed}
          role="separator"
          aria-orientation="vertical"
          aria-label="调节左侧菜单栏宽度"
          aria-valuenow={
            settings.autoResizeSidebar
              ? (sidebarManualWidth ?? undefined)
              : fixedSidebarWidth
          }
          aria-valuemin={SIDEBAR_MIN_WIDTH}
          aria-valuemax={SIDEBAR_MAX_WIDTH}
          aria-valuetext={
            settings.autoResizeSidebar && sidebarManualWidth === null
              ? '自动'
              : `${fixedSidebarWidth}px`
          }
          className="mdkit-resize-sash"
          data-dragging={isResizingSidebar ? 'true' : undefined}
          data-disabled={isSidebarCollapsed ? 'true' : undefined}
          onPointerDown={handleSashPointerDown}
          onPointerMove={handleSashPointerMove}
          onPointerUp={handleSashPointerUp}
          onPointerCancel={handleSashPointerUp}
          onDoubleClick={handleSashDoubleClick}>
          <div className="mdkit-resize-sash-line" />
        </div>

        <main className="mdkit-surface-panel mdkit-main-panel">
          <div className="mdkit-main-body">
            {activeView === 'settings' ? (
              <SettingsView />
            ) : (
              <Layout
                height="fill"
                header={hasOpenDocument ? <EditorTabs /> : undefined}
                content={
                  <LayoutContent
                    ref={setScrollContainerEl}
                    className={
                      isFixedScrollStage
                        ? 'mdkit-split-container'
                        : 'mdkit-editor-scroll'
                    }
                    role="region"
                    label="Markdown 编辑区"
                    padding={isFixedScrollStage ? 0 : 4}
                    isScrollable={!isFixedScrollStage}>
                    {!activeTab || !parsedDoc ? (
                      <Center height="100%">
                        <VStack gap={4} style={{ alignItems: 'center' }}>
                          <Icon
                            icon={DocumentTextIcon}
                            size="lg"
                            color="secondary"
                          />
                          <Heading level={3}>没有打开的 Markdown 文档</Heading>
                          <Text type="supporting" color="secondary">
                            新建一篇文档，或者打开本地 Markdown 文件与文件夹开始写作
                          </Text>
                          <HStack gap={2}>
                            <Button
                              label="新建文档"
                              variant="primary"
                              icon={<Icon icon={PlusIcon} size="xsm" />}
                              onClick={createNewTab}
                            />
                            <Button
                              label="打开文件"
                              variant="secondary"
                              icon={<Icon icon={DocumentTextIcon} size="xsm" />}
                              onClick={() => void openFileViaDialog()}
                            />
                            <Button
                              label="打开文件夹"
                              variant="secondary"
                              icon={<Icon icon={FolderOpenIcon} size="xsm" />}
                              onClick={() => void openWorkspaceFolder()}
                            />
                          </HStack>
                        </VStack>
                      </Center>
                    ) : viewMode === 'split' ? (
                      <HStack
                        ref={splitStageRef}
                        gap={0}
                        vAlign="stretch"
                        className="mdkit-split-stage"
                        style={editorTypographyVars}>
                        <StackItem
                          size="static"
                          className="mdkit-split-pane mdkit-split-source-pane"
                          style={{ width: `calc(${splitRatio * 100}% - 4px)` }}
                          onFocus={() => {
                            activeSplitPaneRef.current = 'source';
                          }}>
                          <SourceEditor
                            ref={sourceEditorRef}
                            value={activeTab.content}
                            docKey={`${activeTab.id}:${activeTab.revision}:split-source`}
                            isDark={isDark}
                            showLineNumbers={settings.showSourceLineNumbers}
                            onChange={handleSourceChange}
                            onCursorChange={setCursorInfo}
                            onScrollElementReady={setSourceScrollEl}
                          />
                        </StackItem>

                        <div
                          role="separator"
                          aria-orientation="vertical"
                          aria-label="调节分屏源码与预览比例"
                          aria-valuenow={Math.round(splitRatio * 100)}
                          aria-valuemin={Math.round(SPLIT_RATIO_MIN * 100)}
                          aria-valuemax={Math.round(SPLIT_RATIO_MAX * 100)}
                          aria-valuetext={`${Math.round(splitRatio * 100)}%`}
                          className="mdkit-split-sash"
                          data-dragging={isResizingSplit ? 'true' : undefined}
                          onPointerDown={handleSplitSashPointerDown}
                          onPointerMove={handleSplitSashPointerMove}
                          onPointerUp={handleSplitSashPointerUp}
                          onPointerCancel={handleSplitSashPointerUp}
                          onDoubleClick={resetSplitRatio}>
                          <div className="mdkit-split-sash-line" />
                        </div>

                        <StackItem
                          ref={setSplitPreviewScrollEl}
                          size="fill"
                          isScrollable
                          role="region"
                          aria-label="右侧预览区"
                          className="mdkit-split-pane mdkit-split-preview-scroll"
                          onFocus={() => {
                            activeSplitPaneRef.current = 'preview';
                          }}>
                          <VStack gap={4} className="mdkit-split-preview-inner">
                            {settings.showFrontmatter && (
                              <FrontmatterBar
                                markdown={activeTab.content}
                                parsedDoc={parsedDoc}
                                onChange={handleFrontmatterChange}
                              />
                            )}
                            <MilkdownEditor
                              ref={milkdownEditorRef}
                              key={`${activeTab.id}:${activeTab.revision}:split-preview`}
                              bodyMarkdown={parsedDoc.body}
                              filePath={activeTab.filePath}
                              docKey={`${activeTab.id}:${activeTab.revision}:split-preview`}
                              isDark={isDark}
                              spellCheck={settings.spellCheck}
                              onChange={handleMilkdownBodyChange}
                              onHeadingsChange={setHeadings}
                              onCursorChange={setCursorInfo}
                              onLayoutUpdated={handlePreviewLayoutUpdated}
                            />
                          </VStack>
                        </StackItem>
                      </HStack>
                    ) : viewMode === 'source' ? (
                      <VStack
                        className="mdkit-source-single-stage"
                        style={editorTypographyVars}>
                        <SourceEditor
                          ref={sourceEditorRef}
                          value={activeTab.content}
                          docKey={`${activeTab.id}:${activeTab.revision}:source`}
                          isDark={isDark}
                          showLineNumbers={settings.showSourceLineNumbers}
                          isCenteredLayout={settings.contentWidth !== 'full'}
                          onChange={handleSourceChange}
                          onHeadingsChange={setHeadings}
                          onCursorChange={setCursorInfo}
                          onScrollElementReady={setSourceScrollEl}
                        />
                      </VStack>
                    ) : (
                      <VStack gap={4} style={editorCanvasStyle}>
                        {settings.showFrontmatter && (
                          <FrontmatterBar
                            markdown={activeTab.content}
                            parsedDoc={parsedDoc}
                            onChange={handleFrontmatterChange}
                          />
                        )}
                        <MilkdownEditor
                          ref={milkdownEditorRef}
                          key={`${activeTab.id}:${activeTab.revision}`}
                          bodyMarkdown={parsedDoc.body}
                          filePath={activeTab.filePath}
                          docKey={`${activeTab.id}:${activeTab.revision}`}
                          isDark={isDark}
                          spellCheck={settings.spellCheck}
                          onChange={handleMilkdownBodyChange}
                          onHeadingsChange={setHeadings}
                          onCursorChange={setCursorInfo}
                          onLayoutUpdated={handlePreviewLayoutUpdated}
                        />
                      </VStack>
                    )}
                  </LayoutContent>
                }
                end={
                  hasOpenDocument && activeTab && settings.showOutline ? (
                    <LayoutPanel
                      hasDivider
                      isScrollable={false}
                      padding={3}
                      width="clamp(200px, 20%, 300px)"
                      role="complementary"
                      label="文档大纲"
                      className="mdkit-outline-panel">
                      <OutlinePanel
                        documentTitle={activeTab.title}
                        headings={effectiveHeadings}
                        onSelectHeading={handleOutlineSelect}
                      />
                    </LayoutPanel>
                  ) : undefined
                }
              />
            )}
          </div>
          {activeView === 'editor' && hasOpenDocument && <StatusBar />}
        </main>
      </div>

      {/* Layer 2: 上层浮层与临时反馈 (Dialog / CommandPalette / Toast) */}
      <SearchDialog isDark={isDark} />
      <ConfirmDialogs />
    </div>
  );
}

export function App() {
  const colorMode = useEditorStore((s) => s.settings.colorMode);
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)', false);
  const isDark =
    colorMode === 'dark' || (colorMode === 'system' && prefersDark);

  return (
    <Theme theme={neutralTheme} mode={colorMode}>
      <WorkspaceApp isDark={isDark} />
    </Theme>
  );
}

export default App;
