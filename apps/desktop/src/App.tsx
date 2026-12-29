import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import zhCN from '@astryxdesign/core/locales/zh-CN.generated.js';
import zhTW from '@astryxdesign/core/locales/zh-TW.generated.js';
import { useTranslation } from 'react-i18next';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { Theme } from '@astryxdesign/core/theme';
import { LayerProvider } from '@astryxdesign/core/Layer';
import { Layout, LayoutContent, LayoutHeader, LayoutPanel } from '@astryxdesign/core/Layout';
import { VStack, HStack, StackItem } from '@astryxdesign/core/Stack';
import { Center } from '@astryxdesign/core/Center';
import { ContextMenu } from '@astryxdesign/core/ContextMenu';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { ListTree } from 'lucide-react';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { readShortcut, shortcutOwner, type ShortcutId } from './lib/shortcuts';
import { useToast } from '@astryxdesign/core/Toast';
import {
  PlusIcon,
  FolderOpenIcon,
  DocumentTextIcon,
} from '@heroicons/react/24/outline';
import { themes, ThemeContext } from './themes/registry';
import {
  SPLIT_RATIO_MAX,
  SPLIT_RATIO_MIN,
  useEditorStore,
  flushEditors,
  initializeStartupTabs,
  openExplorerFile,
  watchAutoSave,
} from './store/useEditorStore';
import {
  parseFrontmatter,
} from './lib/frontmatter';
import {
  ALIGN_TOP_MARGIN,
  buildPreviewHeadingOffsets,
  computePreviewHeadingScrollTop,
  findActiveHeadingIdByOffset,
  flashPreviewHeading,
  isAtScrollEnd,
  mapSplitScroll,
  measureScrollAnchors,
  maxScrollTop,
  resolvePreviewHeadingElement,
  runSynchronizedJump,
  type CachedHeadingOffset,
  type JumpTarget,
  type ParsedMarkdownBlocks,
  type ScrollAnchor,
  type SplitPane,
} from './lib/splitScrollSync';
import { createBlockParser } from './lib/markdownBlocks';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { EditorTabs } from './components/EditorTabs';
import { EditorToolbar } from './components/EditorToolbar';
import { DocumentChangeBanner } from './components/DocumentChangeBanner';
import { watchDocuments } from './store/documentSync';
import {
  canvasLayoutRem, FULL_MIN_REM, splitLayout, SPLIT_MIN_REM,
  SIDEBAR_FIXED_DEFAULT_WIDTH, SIDEBAR_MIN_WIDTH,
} from './lib/outlineLayout';
import { useWorkspaceLayout } from './lib/useWorkspaceLayout';
import { trackPreviewPosition } from './lib/previewPosition';
import { useFloatingSidebar } from './lib/useFloatingSidebar';
import { useScrollbarHover } from './lib/useScrollbarHover';
import { STARTUP_RENDER_BUDGET_MS } from './lib/launch';
import { isDocumentLaunch, isTauriRuntime, openExternalLink, setWallpaperBackdrop, subscribeOpenFiles } from './lib/tauri';
import { restoreUpdateSession } from './store/updateSession';
import { subscribeAppBridge } from './store/appBridge';
import { version } from '../../../package.json';
import { getEditorActionTarget, subscribeEditorActions } from './lib/editorActions';
import { DocumentProperties, YamlPreview, type PropertyRequest } from './components/DocumentProperties';
import type { SourceEditorHandle } from './components/SourceEditor';
import { FileOpening, MilkdownEditor, SourceEditor } from './editors/EditorHost';
import { preloadEditors } from './editors/editorLoader';
import { OutlinePanel } from './components/OutlinePanel';
import { SearchDialog } from './components/SearchDialog';
import { ConfirmDialogs } from './components/ConfirmDialogs';
import { SettingsView } from './components/SettingsView';
import { UpdateNotifications } from './components/UpdateSettings';
import { releaseUrl } from './lib/projectLinks';
import { StatusBar } from './components/StatusBar';
import type { OutlineHeading } from './types/editor';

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

function updateSashHighlight({ currentTarget, clientY }: ReactPointerEvent<HTMLElement>) {
  // Pointer capture keeps delivering moves even outside the sash.
  const { top, height } = currentTarget.getBoundingClientRect();
  if (!height) return;
  const position = Math.max(0, Math.min(1, (clientY - top) / height));
  currentTarget.style.setProperty('--mdkit-sash-y', `${position * 100}%`);
}

// Scroll listeners and animation frames outlive individual renders. Keep one
// stable entry point per action, so callbacks with different dependencies
// cannot retain each other's old render scopes and detached editor nodes.
function useScrollCallback<Args extends unknown[], Result>(fn: (...args: Args) => Result) {
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
}

function DesktopSession({ isDark }: { isDark: boolean }) {
  const { t } = useTranslation();
  const showToast = useToast();
  // Let fast reads finish before laying out the workspace. A slow read must
  // never block the title bar, retry UI or the native loading fallback.
  const [deferWorkspace, setDeferWorkspace] = useState(isDocumentLaunch);
  useEffect(() => {
    if (!deferWorkspace) return;
    const show = () => setDeferWorkspace(false);
    const deadline = setTimeout(show, STARTUP_RENDER_BUDGET_MS);
    function check() {
      const { openingFile, activeTabId, viewMode } = useEditorStore.getState();
      if (openingFile && openingFile.error === undefined) return;
      stop();
      // Reuse the import started in main, including after update recovery.
      if (activeTabId) void preloadEditors(viewMode)?.then(show);
      else show();
    }
    const stop = useEditorStore.subscribe(check);
    check();
    return () => { stop(); clearTimeout(deadline); };
  }, [deferWorkspace]);

  const notifyOpenFailure = useEffectEvent((error: unknown) => {
    // A failed subscription or queue read must also release the startup hint.
    if (useEditorStore.getState().openingFile?.path === null) useEditorStore.setState({ openingFile: null });
    showToast({ type: 'error', body: t($ => $.common.openFailed, { error: String(error) }) });
  });
  const restart = useRef<ReturnType<typeof restoreUpdateSession> | null>(null);
  const notifyStartup = useEffectEvent((message: Parameters<typeof showToast>[0]) => showToast(message));
  useEffect(() => {
    if (!isTauriRuntime()) {
      initializeStartupTabs(false);
      return;
    }
    let disposed = false;
    let stop: (() => void) | undefined;
    // Consume the saved session once, before draining requests from Explorer.
    restart.current ??= restoreUpdateSession();
    void restart.current.then(result => {
      if (disposed || !result) return;
      if (result.version === version) {
        notifyStartup({
          body: t($ => $.common.updated, { version }),
          uniqueID: 'update-complete',
          endContent: <Button label={t($ => $.common.whatsNew)} size="sm" variant="secondary"
            onClick={() => void openExternalLink(releaseUrl(version))} />,
        });
      }
      if (result.missing.length) {
        notifyStartup({ type: 'error', body: t($ => $.common.reopenFailed, { count: result.missing.length }) });
      }
    }).catch(() => {
      if (!disposed) notifyStartup({ type: 'error', body: t($ => $.common.restoreFailed) });
    }).finally(() => {
      if (disposed) return;
      const stopBridge = subscribeAppBridge();
      const stopOpenFiles = subscribeOpenFiles(openExplorerFile, notifyOpenFailure, initializeStartupTabs);
      stop = () => { stopBridge?.(); stopOpenFiles?.(); };
    });
    return () => { disposed = true; stop?.(); };
  }, []);

  return deferWorkspace ? null : <WorkspaceApp isDark={isDark} />;
}

function WorkspaceApp({ isDark }: { isDark: boolean }) {
  const layoutReady = useWindowAppearance(isDark);
  const { t } = useTranslation();
  const showToast = useToast();
  const [scrollContainerEl, setScrollContainerEl] =
    useState<HTMLDivElement | null>(null);
  // The CodeMirror scroller owns the entire editor. Retaining it in a render
  // closure also retains the previous tab's view through its change listener.
  const sourceScrollRef = useRef<HTMLElement | null>(null);
  const [sourceMount, setSourceMount] = useState(0);
  const setSourceScrollEl = useCallback((element: HTMLElement | null) => {
    if (sourceScrollRef.current === element) return;
    sourceScrollRef.current = element;
    setSourceMount(mount => mount + 1);
  }, []);
  const [splitPreviewScrollEl, setSplitPreviewScrollEl] =
    useState<HTMLElement | null>(null);

  const sourceEditorRef = useRef<SourceEditorHandle | null>(null);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);
  const sidebarSashRef = useRef<HTMLDivElement | null>(null);
  const mainPanelRef = useRef<HTMLElement | null>(null);
  useScrollbarHover();
  const sidebarAsideRef = useRef<HTMLElement | null>(null);
  const outlineAsideRef = useRef<HTMLElement | null>(null);
  const splitStageRef = useRef<HTMLDivElement | null>(null);

  // Unified scroll & outline jump coordinator refs (zero React re-renders during scroll)
  const coordinatorModeRef = useRef<CoordinatorMode>('idle');
  const activeSplitPaneRef = useRef<SplitPane>('preview');
  const anchorsRef = useRef<ScrollAnchor[]>([]);
  const measuredWidthsRef = useRef<{ source: number; preview: number } | null>(null);
  const keepSplitEndRef = useRef(false);
  const cancelJumpRef = useRef<(() => void) | null>(null);
  const anchorsDirtyRef = useRef<boolean>(true);
  const previewHeadingOffsetsRef = useRef<CachedHeadingOffset[]>([]);
  const lastPublishedHeadingIdRef = useRef<string>('');
  const anchorRebuildTimerRef = useRef<number | null>(null);
  const anchorRebuildRafRef = useRef<number>(0);
  const headingOffsetRafRef = useRef<number>(0);
  const userIdleTimerRef = useRef<number | null>(null);
  const spyRafRef = useRef<number>(0);
  const programmaticSourceTopRef = useRef<number | null>(null);
  const programmaticPreviewTopRef = useRef<number | null>(null);
  const splitResizeObserverRef = useRef<ResizeObserver | null>(null);
  const observedProseElRef = useRef<Element | null>(null);
  const parsedBlocksRef = useRef<ParsedMarkdownBlocks | null>(null);

  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [isResizingSplit, setIsResizingSplit] = useState(false);
  const dragStartRef = useRef<{
    startX: number;
    startWidth: number;
  } | null>(null);
  const splitDragRef = useRef<{
    stageLeft: number;
    stageWidth: number;
  } | null>(null);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const viewMode = useEditorStore((s) => s.viewMode);
  // A new mount must rebind the toolbar observer. Keep the node itself out
  // of toolbar props so React's previous render doesn't keep an editor alive.
  const getCanvasViewport = useCallback(
    () => viewMode === 'source' ? sourceScrollRef.current : scrollContainerEl,
    [viewMode, sourceMount, scrollContainerEl, layoutReady],
  );
  const activeView = useEditorStore((s) => s.activeView);
  const searchTarget = useEditorStore((s) => s.searchTarget);
  const [widths, setWidths] = useState({ main: 0, workspace: 0, rem: 16, sash: 0 });
  const mainWidthRem = widths.main;
  const updateSettings = useEditorStore((s) => s.updateSettings);
  const settings = useEditorStore((s) => s.settings);
  const sidebarHidden = useEditorStore((s) => s.isSidebarCollapsed);
  const setSidebarCollapsed = useEditorStore((s) => s.setSidebarCollapsed);
  const [keepSidebarOpen, setKeepSidebarOpen] = useState(false);
  const sidebarManualWidth = useEditorStore((s) => s.sidebarManualWidth);
  const splitRatio = useEditorStore((s) => s.splitRatio);

  const createNewTab = useEditorStore((s) => s.createNewTab);
  const requestCloseTab = useEditorStore((s) => s.requestCloseTab);
  const updateTabContent = useEditorStore((s) => s.updateTabContent);
  const openFileViaDialog = useEditorStore((s) => s.openFileViaDialog);
  const openingFile = useEditorStore((s) => s.openingFile);
  const openWorkspaceFolder = useEditorStore((s) => s.openWorkspaceFolder);
  const loadAllWorkspaces = useEditorStore((s) => s.loadAllWorkspaces);
  const saveActiveFile = useEditorStore((s) => s.saveActiveFile);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const setActiveView = useEditorStore((s) => s.setActiveView);
  const setActiveHeadingId = useEditorStore((s) => s.setActiveHeadingId);
  const setCursorInfo = useEditorStore((s) => s.setCursorInfo);
  const setSearchOpen = useEditorStore((s) => s.setSearchOpen);
  const setCommandPaletteOpen = useEditorStore((s) => s.setCommandPaletteOpen);
  const setSidebarManualWidth = useEditorStore((s) => s.setSidebarManualWidth);
  const resetSidebarWidth = useEditorStore((s) => s.resetSidebarWidth);
  const setSplitRatio = useEditorStore((s) => s.setSplitRatio);
  const resetSplitRatio = useEditorStore((s) => s.resetSplitRatio);
  const [splitStageRem, setSplitStageRem] = useState(0);
  useLayoutEffect(() => {
    const stage = splitStageRef.current;
    if (!stage) return;
    const measure = () => setSplitStageRem(
      stage.getBoundingClientRect().width / parseFloat(getComputedStyle(document.documentElement).fontSize),
    );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [viewMode, activeView, splitPreviewScrollEl, layoutReady]);
  const split = splitLayout(splitStageRem, splitRatio, SPLIT_RATIO_MIN, SPLIT_RATIO_MAX);
  const moveSplit = (position: number) => setSplitRatio(Math.max(split.min, Math.min(split.max, position)));

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );

  const [propertyRequest, setPropertyRequest] = useState<PropertyRequest | null>(null);
  const { frontmatter } = settings.markdown;
  const parsedDoc = useMemo(
    () => (activeTab ? parseFrontmatter(activeTab.content, frontmatter) : null),
    [activeTab?.content, frontmatter, t],
  );

  // One source of truth for the outline and source line numbers in all modes.
  const { tables, math } = settings.markdown;
  const parseBlocks = useMemo(() => createBlockParser({ tables, math }), [tables, math]);
  const blocks = useMemo(
    () => activeTab && parsedDoc ? parseBlocks(activeTab.content, parsedDoc) : null,
    [activeTab?.content, parsedDoc, parseBlocks],
  );

  parsedBlocksRef.current = blocks;
  const effectiveHeadings = blocks?.headings ?? [];
  const effectiveHeadingsRef = useRef<OutlineHeading[]>(effectiveHeadings);
  effectiveHeadingsRef.current = effectiveHeadings;
  const splitScrollSyncRef = useRef(settings.splitScrollSync);
  splitScrollSyncRef.current = settings.splitScrollSync;
  const hasOpenDocument = Boolean(activeTab && parsedDoc);
  const showDocument = hasOpenDocument || !!openingFile;
  const inEditor = activeView === 'editor' && hasOpenDocument;
  const showEditorFrame = activeView === 'editor' && showDocument;
  // Sample headings on tab activation. Typing or deleting a heading should
  // never move the editor; an explicit request can still show the outline.
  const [outlineTab, setOutlineTab] = useState({ id: activeTabId, enabled: !!effectiveHeadings.length });
  const outlineEnabled = outlineTab.id === activeTabId ? outlineTab.enabled : !!effectiveHeadings.length;
  if (outlineTab.id !== activeTabId) setOutlineTab({ id: activeTabId, enabled: outlineEnabled });

  const pinnedOutline = showEditorFrame && !settings.autoCollapseOutline && settings.showOutline;
  const layout = useWorkspaceLayout({
    workspace: widths.workspace, rem: widths.rem, sash: widths.sash,
    preset: showEditorFrame ? settings.contentWidth : null,
    split: viewMode === 'split',
    sidebar: sidebarHidden ? 'hidden'
      : keepSidebarOpen || isResizingSidebar || !settings.autoCollapseSidebar ? 'fixed' : 'auto',
    // Budget for the outline during slow opens, before headings are known.
    outline: pinnedOutline ? 'fixed'
      : settings.showOutline && (outlineEnabled || openingFile) ? 'auto' : 'hidden',
    autoResize: settings.autoResizeSidebar,
    manualWidth: sidebarManualWidth,
  }, isResizingSidebar);
  const isSidebarCollapsed = !layout.sidebar;
  const outlineDocked = layout.outline && hasOpenDocument;
  const canDockOutline = !settings.autoCollapseOutline || layout.canDock;
  useLayoutEffect(() => {
    if (sidebarHidden || (layout.fitsSidebar && !isResizingSidebar)) setKeepSidebarOpen(false);
  }, [layout.fitsSidebar, sidebarHidden, isResizingSidebar]);
  const toggleSidebar = () => {
    if (isSidebarCollapsed) {
      setKeepSidebarOpen(true);
      layout.reveal();
    }
    setSidebarCollapsed(!isSidebarCollapsed);
  };
  const floatingSidebar = useFloatingSidebar(isSidebarCollapsed, sidebarAsideRef, 'mdkit-sidebar-trigger');
  const closeSidebarMenu = floatingSidebar.close;
  const settingsSection = useEditorStore((s) => s.activeSettingsSection);
  useEffect(() => { closeSidebarMenu(); }, [activeTabId, activeView, settingsSection, closeSidebarMenu]);
  const floatingOutline = useFloatingSidebar(
    inEditor && !canDockOutline, outlineAsideRef, 'mdkit-outline-trigger',
    { openOnHover: true, focusSelector: 'a[aria-current="location"]', focusOptions: { preventScroll: true } },
  );
  const closeFloatingOutline = floatingOutline.close;
  const outlineOpen = inEditor && (outlineDocked || floatingOutline.isOpen);

  // Keep the heading list through its exit, then release it until the next open.
  const [outlinePresent, setOutlinePresent] = useState<'docked' | 'floating' | null>(null);
  const lastOutlineWidth = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (outlineOpen && outlineDocked) lastOutlineWidth.current = layout.outlineWidth;
  }, [outlineOpen, outlineDocked, layout.outlineWidth]);
  useLayoutEffect(() => {
    if (outlineOpen) {
      setOutlinePresent(outlineDocked ? 'docked' : 'floating');
      return;
    }
    if (!outlinePresent) return;
    const exit = outlineAsideRef.current?.getAnimations().find(
      animation => animation instanceof CSSTransition && animation.transitionProperty === 'visibility',
    );
    const release = () => setOutlinePresent(null);
    if (!exit) {
      release();
      return;
    }
    exit.addEventListener('finish', release);
    exit.addEventListener('cancel', release);
    return () => {
      exit.removeEventListener('finish', release);
      exit.removeEventListener('cancel', release);
    };
  }, [outlineOpen, outlineDocked, outlinePresent]);

  useLayoutEffect(() => {
    const panel = mainPanelRef.current!;
    const row = workspaceRowRef.current!;
    const sash = sidebarSashRef.current!;
    const measure = () => {
      if (!row.clientWidth) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const style = getComputedStyle(row);
      const workspace = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      setWidths({
        main: panel.getBoundingClientRect().width / rem,
        workspace, rem, sash: sash.getBoundingClientRect().width,
      });
    };
    measure();
    // Mount the outline before the toolbar's overflow observer measures.
    // Otherwise its synchronous update can mount new observers mid-delivery.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => flushSync(measure));
    });
    observer.observe(panel);
    observer.observe(row);
    observer.observe(sash);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [layoutReady]);

  useEffect(() => {
    closeFloatingOutline();
  }, [activeTabId, viewMode, closeFloatingOutline]);

  const outlineTrigger = !canDockOutline
    ? { ...floatingOutline.triggerProps, 'aria-controls': 'mdkit-floating-outline' }
    : { id: 'mdkit-outline-trigger', 'aria-expanded': outlineOpen, onClick: () => {
      layout.reveal();
      if (!outlineOpen) setOutlineTab({ id: activeTabId, enabled: true });
      updateSettings({ showOutline: !outlineOpen });
    } };

  // Restore workspace folders on startup and rescan when the file filter changes.
  useEffect(() => {
    void loadAllWorkspaces();
  }, [loadAllWorkspaces, settings.showOtherFiles]);

  // Publish active heading ID to Zustand ONLY when it actually changes
  const publishActiveHeading = useCallback(
    (id: string) => {
      if (id === lastPublishedHeadingIdRef.current) return;
      lastPublishedHeadingIdRef.current = id;
      setActiveHeadingId(id);
    },
    [setActiveHeadingId],
  );

  // Cache preview heading offsets so ScrollSpy does zero DOM reads during scroll
  const rebuildPreviewHeadingOffsetsNow = useScrollCallback(() => {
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
  });

  const schedulePreviewHeadingOffsetsRebuild = useScrollCallback(() => {
    if (headingOffsetRafRef.current !== 0) {
      cancelAnimationFrame(headingOffsetRafRef.current);
    }
    headingOffsetRafRef.current = requestAnimationFrame(() => {
      headingOffsetRafRef.current = 0;
      rebuildPreviewHeadingOffsetsNow();
    });
  });

  const splitWidthChanged = useScrollCallback(() => {
    const measured = measuredWidthsRef.current;
    return measured && (measured.source !== sourceScrollRef.current?.clientWidth ||
      measured.preview !== splitPreviewScrollEl?.clientWidth);
  });

  const syncSplitScroll = useScrollCallback((driver: SplitPane, afterLayout = false) => {
    const editor = sourceEditorRef.current;
    const sourceScrollEl = sourceScrollRef.current;
    if (!editor || !sourceScrollEl || !splitPreviewScrollEl || !splitScrollSyncRef.current) return;
    const limits = {
      source: maxScrollTop(sourceScrollEl),
      preview: maxScrollTop(splitPreviewScrollEl),
    };
    // One pane may fit entirely. Don't reset the other pane when it reflows.
    if (!limits.source || !limits.preview) return;
    const sourceDrives = driver === 'source';
    const current = sourceDrives ? sourceScrollEl : splitPreviewScrollEl;
    const follower = sourceDrives ? splitPreviewScrollEl : sourceScrollEl;
    if (afterLayout && keepSplitEndRef.current) {
      current.scrollTop = limits[driver];
    }
    keepSplitEndRef.current = isAtScrollEnd(current);
    const target = mapSplitScroll(
      driver, current.scrollTop, limits, anchorsRef.current,
      line => editor.getLineOffsetTop(line) ?? 0,
    );
    if (Math.abs(follower.scrollTop - target) < 0.5) return;
    follower.scrollTop = target;
    const expected = sourceDrives ? programmaticPreviewTopRef : programmaticSourceTopRef;
    expected.current = follower.scrollTop;
  });

  const rebuildAnchors = useScrollCallback(() => {
    anchorsDirtyRef.current = false;
    const sourceScrollEl = sourceScrollRef.current;
    const parsed = parsedBlocksRef.current;
    if (!settings.splitScrollSync || !sourceScrollEl || !splitPreviewScrollEl || !parsed) {
      anchorsRef.current = [];
      keepSplitEndRef.current = false;
      return;
    }
    if (!splitPreviewScrollEl.querySelector('.ProseMirror')) return;
    const resized = splitWidthChanged();
    measuredWidthsRef.current = {
      source: sourceScrollEl.clientWidth,
      preview: splitPreviewScrollEl.clientWidth,
    };
    anchorsRef.current = measureScrollAnchors(parsed, splitPreviewScrollEl);
    const mode = coordinatorModeRef.current;
    if (mode === 'jumping') return;
    if (mode === 'jump-settled' && !keepSplitEndRef.current) {
      // Reflow can change the position of an outline target in either pane.
      const headings = effectiveHeadingsRef.current;
      const index = headings.findIndex(h => h.id === lastPublishedHeadingIdRef.current);
      if (index >= 0) {
        const line = headings[index].line;
        const top = line == null ? null : sourceEditorRef.current?.getLineOffsetTop(line);
        if (top != null) sourceScrollEl.scrollTop = Math.max(0, top - ALIGN_TOP_MARGIN);
        const el = resolvePreviewHeadingElement(headings, index, splitPreviewScrollEl);
        if (el) splitPreviewScrollEl.scrollTop = computePreviewHeadingScrollTop(el, splitPreviewScrollEl);
      }
      return;
    }
    // CodeMirror retains its visible line through wrapping. The preview can
    // retain a pixel offset that now belongs to a completely different section.
    syncSplitScroll(resized ? 'source' : activeSplitPaneRef.current, true);
  });

  // Defer full-document layout measurements until scrolling settles.
  const scheduleAnchorRebuild = useScrollCallback(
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
          rebuildAnchors();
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
  );

  // Called when Milkdown finishes async mount, Mermaid diagram renders, or external sync applies
  const handlePreviewLayoutUpdated = useScrollCallback(() => {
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
  });

  // Zero-reflow ScrollSpy: O(log H) binary search on cached heading offsets (Preview)
  // or O(log N) CodeMirror lineBlockAtHeight (Source)
  const computeActiveHeading = useScrollCallback(
    (driver: 'preview' | 'source') => {
      const list = effectiveHeadingsRef.current;
      const sourceScrollEl = sourceScrollRef.current;
      if (list.length === 0) return;

      const previewEl =
        viewMode === 'split' ? splitPreviewScrollEl : scrollContainerEl;
      const driverEl = driver === 'source' ? sourceScrollEl : previewEl;
      if (viewMode === 'split' && driverEl && isAtScrollEnd(driverEl)) {
        publishActiveHeading(list[list.length - 1].id);
        return;
      }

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
  );

  const scheduleSpyCompute = useScrollCallback(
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
  );

  // A new edit can change either editor's line wrapping.
  useEffect(() => {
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
    settings.fontSize,
    settings.lineHeight,
    settings.contentWidth,
    splitRatio,
    scrollContainerEl,
    splitPreviewScrollEl,
    schedulePreviewHeadingOffsetsRebuild,
  ]);

  // Observe layout resizes in single wysiwyg mode to keep cached heading offsets fresh
  useEffect(() => {
    if (viewMode !== 'wysiwyg' || !scrollContainerEl || !hasOpenDocument) return;
    if (typeof ResizeObserver === 'undefined') return;
    const position = trackPreviewPosition(scrollContainerEl);
    const ro = new ResizeObserver(entries => {
      const viewport = entries.find(entry => entry.target === scrollContainerEl);
      if (viewport && coordinatorModeRef.current !== 'jumping') position.resize(viewport.contentRect.width);
      schedulePreviewHeadingOffsetsRebuild();
    });
    ro.observe(scrollContainerEl);
    const firstChild = scrollContainerEl.firstElementChild;
    if (firstChild) ro.observe(firstChild);
    return () => {
      ro.disconnect();
      position.dispose();
    };
  }, [viewMode, scrollContainerEl, activeTabId, hasOpenDocument, schedulePreviewHeadingOffsetsRebuild]);

  // Editor sessions own their scroll positions across tab switches.
  useEffect(() => {
    cancelJumpRef.current?.();
    cancelJumpRef.current = null;
    coordinatorModeRef.current = 'idle';
    programmaticSourceTopRef.current = null;
    programmaticPreviewTopRef.current = null;
    previewHeadingOffsetsRef.current = [];
    anchorsDirtyRef.current = true;
    lastPublishedHeadingIdRef.current = '';
    setActiveHeadingId(effectiveHeadingsRef.current[0]?.id ?? '');

  }, [
    activeTabId,
    scrollContainerEl,
    sourceMount,
    splitPreviewScrollEl,
    setActiveHeadingId,
  ]);

  // Reset coordinator state when switching view modes
  useEffect(() => {
    keepSplitEndRef.current = false;
    cancelJumpRef.current?.();
    cancelJumpRef.current = null;
    coordinatorModeRef.current = 'idle';
    programmaticSourceTopRef.current = null;
    programmaticPreviewTopRef.current = null;
    anchorsRef.current = [];
    measuredWidthsRef.current = null;
    previewHeadingOffsetsRef.current = [];
    anchorsDirtyRef.current = true;
  }, [viewMode, activeTabId, settings.splitScrollSync]);

  // Re-measure after line wraps, images or diagrams change either layout.
  useEffect(() => {
    const sourceScrollEl = sourceScrollRef.current;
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
      const sourceContent = sourceScrollEl.querySelector('.cm-content');
      resizeObserver = new ResizeObserver(entries => {
        // Virtualized source lines change height as CodeMirror measures them.
        // Their new offsets are available without scanning the preview again.
        if (entries.every(entry => entry.target === sourceContent) && !anchorsDirtyRef.current) {
          const mode = coordinatorModeRef.current;
          if (mode !== 'jumping' && mode !== 'jump-settled') {
            syncSplitScroll(activeSplitPaneRef.current, true);
          }
          return;
        }
        scheduleAnchorRebuild(true);
      });
      splitResizeObserverRef.current = resizeObserver;
      resizeObserver.observe(splitPreviewScrollEl);
      resizeObserver.observe(sourceScrollEl);
      if (sourceContent) resizeObserver.observe(sourceContent, { box: 'border-box' });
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

    const onReflow = () => scheduleAnchorRebuild(true);
    splitPreviewScrollEl.addEventListener('load', onReflow, true);
    window.addEventListener('resize', onReflow, { passive: true });

    return () => {
      resizeObserver?.disconnect();
      splitResizeObserverRef.current = null;
      observedProseElRef.current = null;
      splitPreviewScrollEl.removeEventListener('load', onReflow, true);
      window.removeEventListener('resize', onReflow);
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
    sourceMount,
    splitPreviewScrollEl,
    hasOpenDocument,
    settings.fontSize,
    settings.lineHeight,
    settings.splitScrollSync,
    splitRatio,
    activeTabId,
    syncSplitScroll,
    scheduleAnchorRebuild,
  ]);

  // Unified Split-Mode Scroll Sync & ScrollSpy (deterministic state machine)
  useEffect(() => {
    // Cleanup must remove listeners from this mount, even after the ref changes.
    const sourceScrollEl = sourceScrollRef.current;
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
      keepSplitEndRef.current = false;
      if (coordinatorModeRef.current === 'jumping') {
        cancelJumpRef.current?.();
        cancelJumpRef.current = null;
      }
      activeSplitPaneRef.current = pane;
      coordinatorModeRef.current =
        pane === 'source' ? 'user-source' : 'user-preview';
      if (pane === 'source') {
        programmaticSourceTopRef.current = null;
      } else {
        programmaticPreviewTopRef.current = null;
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

    const onScroll = (driver: SplitPane) => {
      const mode = coordinatorModeRef.current;
      if (mode === 'jumping' || mode === 'jump-settled') return;
      if (splitScrollSyncRef.current && splitWidthChanged()) {
        scheduleAnchorRebuild(true);
        return;
      }
      const sourceDrives = driver === 'source';
      const el = sourceDrives ? sourceScrollEl : splitPreviewScrollEl;
      const expected = sourceDrives ? programmaticSourceTopRef : programmaticPreviewTopRef;
      const target = expected.current;
      expected.current = null;
      if (target !== null && Math.abs(el.scrollTop - target) <= 1) return;
      if (mode === (sourceDrives ? 'user-preview' : 'user-source')) return;

      coordinatorModeRef.current = sourceDrives ? 'user-source' : 'user-preview';
      activeSplitPaneRef.current = driver;
      scheduleIdleRelease();
      syncSplitScroll(driver);
      scheduleSpyCompute(driver);
    };
    const onSourceScroll = () => onScroll('source');
    const onPreviewScroll = () => onScroll('preview');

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

      if (userIdleTimerRef.current !== null) {
        window.clearTimeout(userIdleTimerRef.current);
        userIdleTimerRef.current = null;
      }
      if (spyRafRef.current !== 0) {
        cancelAnimationFrame(spyRafRef.current);
        spyRafRef.current = 0;
      }
    };
  }, [
    viewMode,
    sourceMount,
    splitPreviewScrollEl,
    hasOpenDocument,
    activeTabId,
    splitWidthChanged,
    syncSplitScroll,
    scheduleAnchorRebuild,
    scheduleSpyCompute,
  ]);

  // Single-pane ScrollSpy (works in BOTH wysiwyg AND pure source mode!)
  useEffect(() => {
    if (viewMode === 'split' || !hasOpenDocument) return;
    const targetEl =
      viewMode === 'source' ? sourceScrollRef.current : scrollContainerEl;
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
    };
  }, [
    viewMode,
    hasOpenDocument,
    sourceMount,
    scrollContainerEl,
    scheduleSpyCompute,
  ]);

  // Unified Outline click handler (distance-adaptive synchronized jump + arrival flash)
  const handleOutlineSelect = useCallback(
    (heading: OutlineHeading, index: number) => {
      const sourceScrollEl = sourceScrollRef.current;
      closeFloatingOutline();
      cancelJumpRef.current?.();
      cancelJumpRef.current = null;

      coordinatorModeRef.current = 'jumping';
      keepSplitEndRef.current = false;
      programmaticSourceTopRef.current = null;
      programmaticPreviewTopRef.current = null;
      publishActiveHeading(heading.id);

      const targets: JumpTarget[] = [];
      let flashHeadingEl: HTMLElement | null = null;
      let flashSourceLine: number | null = null;

      const addPreviewTarget = (container: HTMLElement | null) => {
        if (!container) return;
        const el = resolvePreviewHeadingElement(effectiveHeadingsRef.current, index, container);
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
            keepSplitEndRef.current = targets.every(({ el }) => isAtScrollEnd(el));
            scheduleAnchorRebuild(true);
          }
        },
      });
    },
    [
      closeFloatingOutline,
      viewMode,
      scrollContainerEl,
      splitPreviewScrollEl,
      publishActiveHeading,
      scheduleAnchorRebuild,
    ],
  );

  useEffect(() => watchAutoSave((body) => showToast({ body, type: 'error' })), [showToast]);
  useEffect(() => watchDocuments(body => showToast({ body, uniqueID: body })), [showToast]);

  useEffect(() => {
    const sourceScrollEl = sourceScrollRef.current;
    if (!searchTarget || searchTarget.tabId !== activeTabId || !sourceScrollEl) return;
    if (sourceScrollEl !== sourceEditorRef.current?.getScrollElement()) return;
    const frame = requestAnimationFrame(() => {
      const editor = sourceEditorRef.current;
      if (!editor || editor.getScrollElement() !== sourceScrollEl) return;
      cancelJumpRef.current?.();
      activeSplitPaneRef.current = 'source';
      coordinatorModeRef.current = 'user-source';
      editor.focusLine(searchTarget.line);
      editor.flashLine(searchTarget.line);
      useEditorStore.setState({ searchTarget: null });
    });
    return () => cancelAnimationFrame(frame);
  }, [activeTabId, sourceMount, searchTarget]);

  useEffect(() => {
    setPropertyRequest(null);
  }, [activeTabId, frontmatter, activeView]);

  function openProperties() {
    if (!activeTabId || !frontmatter) return;
    flushEditors(activeTabId);
    setPropertyRequest({ tabId: activeTabId });
  }
  const properties = frontmatter && activeTab && parsedDoc ? (
    <DocumentProperties key={activeTab.id} parsed={parsedDoc} tabId={activeTab.id}
      request={propertyRequest?.tabId === activeTab.id ? propertyRequest : null}
      setRequest={setPropertyRequest} />
  ) : null;

  const handleSaveShortcut = useCallback(
    (saveAs = false) => {
      void saveActiveFile(saveAs)
        .then((saved) => {
          if (saved) {
            showToast({ body: t($ => $.common.savedFile, { saved }), uniqueID: 'hotkey-save' });
          }
        })
        .catch((err) => {
          showToast({
            body: t($ => $.common.saveFailed, { error: err instanceof Error ? err.message : String(err) }),
            type: 'error',
          });
        });
    },
    [saveActiveFile, showToast, t],
  );

  // Hold the original order across repeated Tab presses. Releasing Ctrl
  // starts the next cycle from the document we just switched to.
  const tabCycle = useRef<readonly string[] | null>(null);
  function cycleTabs(direction: number, holdControl: boolean) {
    const { activeTabId, recentTabIds, selectTab } = useEditorStore.getState();
    if (!activeTabId || recentTabIds.length < 2) return;
    const order = tabCycle.current ?? recentTabIds;
    const index = order.indexOf(activeTabId);
    const next = order[(index + direction + order.length) % order.length];
    if (holdControl) tabCycle.current = order;
    selectTab(next, order);
  }

  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (event.target instanceof Element && event.target.closest('dialog, [role="dialog"], [role="alertdialog"], [role="menu"]')) return;
    const keys = readShortcut(event);
    const id = keys && shortcutOwner(settings.shortcuts, keys);
    if (id === 'recentTab' || id === 'reverseRecentTab') {
      if (!inEditor) return;
    } else if (event.key !== 'Shift' && event.key !== 'Control') {
      tabCycle.current = null;
    }
    const editing = event.target instanceof Element && event.target.closest('.cm-content, .ProseMirror') &&
      !event.target.closest('input, textarea, .mdkit-milkdown-host .cm-editor');
    if (!id) {
      if (editing && (keys === 'Ctrl+B' || keys === 'Ctrl+I' || keys === 'Ctrl+Alt+X')) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if ((id === 'bold' || id === 'italic' || id === 'strikethrough') && !editing) return;
    if (id === 'properties' && (!frontmatter || activeView !== 'editor' || !activeTabId)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const commands: Record<ShortcutId, () => void> = {
      palette: () => setCommandPaletteOpen(true),
      properties: openProperties,
      bold: () => getEditorActionTarget(activeTabId, viewMode)?.run('bold'),
      italic: () => getEditorActionTarget(activeTabId, viewMode)?.run('italic'),
      strikethrough: () => getEditorActionTarget(activeTabId, viewMode)?.run('strikethrough'),
      new: createNewTab,
      openFile: () => void openFileViaDialog(),
      openFolder: () => void openWorkspaceFolder(),
      save: () => handleSaveShortcut(false),
      saveAs: () => handleSaveShortcut(true),
      close: () => { if (activeTabId) requestCloseTab(activeTabId); },
      recentTab: () => cycleTabs(1, event.ctrlKey),
      reverseRecentTab: () => cycleTabs(-1, event.ctrlKey),
      cycleView: () => setViewMode(
        viewMode === 'wysiwyg' ? 'split' : viewMode === 'split' ? 'source' : 'wysiwyg',
      ),
      search: () => setSearchOpen(true),
      settings: () => setActiveView(activeView === 'settings' ? 'editor' : 'settings'),
    };
    commands[id]();
  });

  useEffect(() => {
    // Match before CodeMirror or Milkdown handles the same combination.
    const onKeyDown = (event: KeyboardEvent) => handleShortcut(event);
    const resetCycle = () => { tabCycle.current = null; };
    const onKeyUp = (event: KeyboardEvent) => { if (!event.ctrlKey) resetCycle(); };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('pointerdown', resetCycle, true);
    window.addEventListener('blur', resetCycle);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('pointerdown', resetCycle, true);
      window.removeEventListener('blur', resetCycle);
    };
  }, []);

  const handleSourceChange = useCallback(
    (value: string) => {
      if (activeTab) updateTabContent(activeTab.id, value, activeTab.revision);
    },
    [activeTab, updateTabContent],
  );

  const handleMilkdownBodyChange = useCallback(
    (nextBody: string) => {
      if (!activeTab || !parsedDoc) return;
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
      const prefix = activeTab.content.slice(0, activeTab.content.length - parsedDoc.body.length);
      const separator = prefix && !prefix.endsWith('\n') && nextBody ? '\n' : '';
      handleSourceChange(prefix + separator + nextBody);
    },
    [activeTab, parsedDoc, viewMode, handleSourceChange],
  );

  // Drag handlers for the gap between Left Sidebar and Main Content
  const handleSashPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (isSidebarCollapsed || e.button !== 0) return;
    const asideEl = sidebarAsideRef.current;
    if (!asideEl) return;

    updateSashHighlight(e);
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    dragStartRef.current = {
      startX: e.clientX,
      startWidth: asideEl.getBoundingClientRect().width,
    };
    setIsResizingSidebar(true);
  };

  const handleSashPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    updateSashHighlight(e);
    if (!dragStartRef.current) return;
    const { startX, startWidth } = dragStartRef.current;
    const nextWidth = Math.max(SIDEBAR_MIN_WIDTH, Math.min(layout.maxSidebar, startWidth + e.clientX - startX));
    setKeepSidebarOpen(true);
    setSidebarManualWidth(nextWidth);
  };

  const handleSashPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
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
  const handleSplitSashPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const stageEl = splitStageRef.current;
    if (!stageEl) return;

    updateSashHighlight(e);
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = stageEl.getBoundingClientRect();
    splitDragRef.current = {
      stageLeft: rect.left,
      stageWidth: Math.max(1, rect.width),
    };
    setIsResizingSplit(true);
  };

  const handleSplitSashPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    updateSashHighlight(e);
    if (!splitDragRef.current) return;
    const { stageLeft, stageWidth } = splitDragRef.current;
    setSplitRatio((e.clientX - stageLeft) / stageWidth);
  };

  const handleSplitSashPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    if (!splitDragRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    splitDragRef.current = null;
    setIsResizingSplit(false);
  };

  const editorTypographyVars: CSSProperties = useMemo(
    () => ({
      ['--mdkit-editor-font-size' as string]: `${settings.fontSize}px`,
      ['--mdkit-editor-line-height' as string]: String(settings.lineHeight),
    }),
    [settings.fontSize, settings.lineHeight],
  );

  const sidebarWidth = `${layout.sidebarWidth / widths.rem}rem`;

  const isFixedScrollStage =
    hasOpenDocument && (viewMode === 'split' || viewMode === 'source');
  const canvas = showEditorFrame && viewMode !== 'split'
    ? canvasLayoutRem(mainWidthRem, settings.contentWidth)
    : null;
  const dockWidth = outlineDocked ? layout.outlineWidth
    : !outlineOpen && outlinePresent === 'docked' ? lastOutlineWidth.current : null;
  const dockedOutlineWidth = inEditor && dockWidth !== null ? `${dockWidth}rem` : undefined;

  const outline = (outlineOpen || outlinePresent) && activeTab ? (
    <OutlinePanel
      documentTitle={activeTab.title}
      headings={effectiveHeadings}
      onSelectHeading={handleOutlineSelect}
    />
  ) : null;

  const outlineLabel = floatingOutline.isHovering ? t($ => $.common.pinOutline) : outlineOpen ? t($ => $.common.hideOutline) : t($ => $.common.showOutline);
  const outlineButton = showEditorFrame && (
    <IconButton {...outlineTrigger}
      isDisabled={!hasOpenDocument}
      label={outlineLabel}
      tooltip={outlineLabel}
      variant={outlineOpen ? 'secondary' : 'ghost'}
      size="sm"
      icon={<Icon icon={ListTree} size="sm" />} />
  );
  const dockedOutline = dockedOutlineWidth && (
    <HStack ref={outlineAsideRef} gap={0} inert={!outlineOpen} className="mdkit-outline-dock">
      <LayoutPanel
        isScrollable={false}
        padding={3}
        width={dockedOutlineWidth}
        role="complementary"
        label={t($ => $.common.outline)}
        className="mdkit-outline-panel">
        {outline}
      </LayoutPanel>
    </HStack>
  );
  const outlineOverlay = inEditor && !dockedOutlineWidth && (
    <VStack
      as="aside"
      id="mdkit-floating-outline"
      ref={outlineAsideRef}
      hidden={!outline}
      inert={!outlineOpen}
      aria-label={t($ => $.common.outline)}
      onFocusCapture={floatingOutline.onFocus}
      gap={0}
      padding={3}
      className="mdkit-surface-panel mdkit-floating-outline">
      {outline}
    </VStack>
  );

  const showYamlPreview = frontmatter && settings.showYamlInPreview && viewMode !== 'source'
    && parsedDoc?.hasFrontmatter && (parsedDoc.parseError !== null || Object.keys(parsedDoc.data).length > 0);
  const preview = inEditor && activeTab && parsedDoc && viewMode !== 'source' ? (
    <>
      {/* Keep the measured header mounted while editing the YAML fences. */}
      <VStack className="mdkit-yaml-preview" gap={0}>
        {showYamlPreview && (
          <YamlPreview key={activeTab.id} parsed={parsedDoc} tabId={activeTab.id} setRequest={setPropertyRequest} />
        )}
      </VStack>
      <MilkdownEditor
        key={activeTab.id}
        bodyMarkdown={parsedDoc.body}
        filePath={activeTab.filePath}
        docKey={activeTab.id}
        isDark={isDark}
        spellCheck={settings.spellCheck}
        onChange={handleMilkdownBodyChange}
        onCursorChange={setCursorInfo}
        onLayoutUpdated={handlePreviewLayoutUpdated}
      />
    </>
  ) : null;

  return (
    <VStack
      gap={0}
      height="100dvh"
      className="mdkit-shell"
      style={{ '--mdkit-sidebar-width': sidebarWidth } as CSSProperties}
      data-sidebar-collapsed={isSidebarCollapsed}
      onContextMenuCapture={(event) => {
        const target = event.target;
        // Keep native clipboard commands on text fields and editable lines.
        // The editor roots also cover the blank padding beyond the document.
        if (target instanceof Element && target.matches(':read-write:not(.ProseMirror, .cm-content)')) {
          return;
        }
        event.preventDefault();
      }}
      data-resizing={isResizingSidebar || isResizingSplit ? 'true' : undefined}>
      {/* Layer 1A: 顶部标题栏 */}
      <header className="mdkit-topbar">
        <TitleBar
          sidebarWidth={widths.workspace > 0 ? layout.sidebarWidth : 0}
          isSidebarCollapsed={isSidebarCollapsed}
          onToggleSidebar={toggleSidebar}
          outlineButton={settings.showEditorToolbar ? null : outlineButton}
          sidebarTrigger={floatingSidebar.triggerProps}
        />
      </header>

      {/* Layer 1B: 左侧菜单栏、拖拽分隔条与主内容区域 */}
      <HStack
        ref={workspaceRowRef}
        className="mdkit-workspace-row"
        gap={0}
        paddingInline={2}
        paddingBlockEnd={2}>
        <HStack className="mdkit-sidebar-dock" gap={0}>
          <aside
            id="mdkit-sidebar"
            ref={sidebarAsideRef}
            inert={isSidebarCollapsed && !floatingSidebar.isOpen}
            className="mdkit-surface-panel mdkit-sidebar-panel"
            data-floating={isSidebarCollapsed && floatingSidebar.isOpen ? 'true' : undefined}
            onFocusCapture={floatingSidebar.onFocus}
            aria-label={t($ => $.common.sidebar)}>
            <Sidebar />
          </aside>

          <StackItem
            ref={sidebarSashRef}
            aria-hidden={isSidebarCollapsed || undefined}
            role="separator"
            aria-orientation="vertical"
            aria-label={t($ => $.common.resizeSidebar)}
            aria-valuenow={Math.round(layout.sidebarWidth)}
            aria-valuemin={SIDEBAR_MIN_WIDTH}
            aria-valuemax={Math.round(layout.maxSidebar)}
            aria-valuetext={
              settings.autoResizeSidebar && sidebarManualWidth === null
                ? t($ => $.common.auto)
                : `${Math.round(layout.sidebarWidth)}px`
            }
            className="mdkit-sash mdkit-resize-sash"
            data-dragging={isResizingSidebar ? 'true' : undefined}
            data-disabled={isSidebarCollapsed ? 'true' : undefined}
            onPointerEnter={updateSashHighlight}
            onPointerDown={handleSashPointerDown}
            onPointerMove={handleSashPointerMove}
            onPointerUp={handleSashPointerUp}
            onPointerCancel={handleSashPointerUp}
            onLostPointerCapture={handleSashPointerUp}
            onDoubleClick={handleSashDoubleClick} />
        </HStack>

        <main ref={mainPanelRef} className="mdkit-surface-panel mdkit-main-panel"
          data-centered={canvas ? true : undefined}
          data-manual-outline={!settings.autoCollapseOutline || undefined}
          data-outline-collapsed={!outlineDocked}
          style={{
            '--mdkit-panel-width': canvas ? undefined : `${mainWidthRem}rem`,
            '--mdkit-canvas-width': canvas ? `${canvas.width}rem` : undefined,
            '--mdkit-page-inset': canvas ? `${canvas.start}rem` : undefined,
            '--mdkit-end-inset': canvas ? `${canvas.end}rem` : undefined,
            '--mdkit-outline-width': dockedOutlineWidth,
            '--mdkit-editor-reserve': !canvas && settings.autoCollapseOutline
              ? `${viewMode === 'split' ? SPLIT_MIN_REM : FULL_MIN_REM}rem` : undefined,
          } as CSSProperties}>
          <VStack gap={0} className="mdkit-main-body">
            {activeView === 'settings' ? (
              <SettingsView />
            ) : (
              <Layout
                height="fill"
                header={showDocument ? (
                  <VStack gap={0} className="mdkit-editor-header" inert={!hasOpenDocument}>
                    {!settings.integratedTitleBar && (
                      <LayoutHeader hasDivider padding={2}>
                        <EditorTabs />
                      </LayoutHeader>
                    )}
                    {settings.showEditorToolbar && (
                      <EditorToolbar
                        getCanvasViewport={getCanvasViewport}
                        onProperties={frontmatter && viewMode !== 'source' && !showYamlPreview ? openProperties : undefined}
                        outlineButton={outlineButton}
                      />
                    )}
                    {settings.showEditorToolbar && outlineOverlay}
                    {activeTab?.diskChange && (
                      <DocumentChangeBanner key={`disk-${activeTab.id}`} tab={activeTab} onSaveAs={() => handleSaveShortcut(true)} />
                    )}
                    {properties}
                  </VStack>
                ) : undefined}
                content={
                  <VStack gap={0} height="100%" minHeight={0} className="mdkit-document-stage">
                    <LayoutContent
                      ref={setScrollContainerEl}
                      className={
                        isFixedScrollStage
                          ? 'mdkit-split-container'
                          : 'mdkit-editor-scroll'
                      }
                      role="region"
                      label={t($ => $.common.editor)}
                      padding={isFixedScrollStage ? 0 : 4}
                      isScrollable={!isFixedScrollStage}>
                      {openingFile && !activeTab ? (
                        <FileOpening file={openingFile} />
                      ) : !activeTab || !parsedDoc ? (
                        <Center height="100%">
                          <VStack gap={4} style={{ alignItems: 'center' }}>
                            <Icon
                              icon={DocumentTextIcon}
                              size="lg"
                              color="secondary"
                            />
                            <Heading level={3}>{t($ => $.common.empty)}</Heading>
                            <Text type="supporting" color="secondary">
                              {t($ => $.common.getStarted)}</Text>
                            <HStack gap={2}>
                              <Button
                                label={t($ => $.common.newDocument)}
                                variant="primary"
                                icon={<Icon icon={PlusIcon} size="xsm" />}
                                onClick={createNewTab}
                              />
                              <Button
                                label={t($ => $.common.openFile)}
                                variant="secondary"
                                icon={<Icon icon={DocumentTextIcon} size="xsm" />}
                                onClick={() => void openFileViaDialog()}
                              />
                              <Button
                                label={t($ => $.common.openFolder)}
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
                            id="mdkit-split-source"
                            size="static"
                            className="mdkit-split-pane mdkit-split-source-pane"
                            style={{ width: `calc(${split.ratio * 100}% - var(--spacing-1))` }}
                            onFocus={() => {
                              activeSplitPaneRef.current = 'source';
                            }}>
                            <SourceEditor
                              key={activeTab.id}
                              ref={sourceEditorRef}
                              isSplit
                              value={activeTab.content}
                              docKey={activeTab.id}
                              isDark={isDark}
                              showLineNumbers={settings.showSourceLineNumbers}
                              onChange={handleSourceChange}
                              onCursorChange={setCursorInfo}
                              onScrollElementReady={setSourceScrollEl}
                            />
                          </StackItem>

                          <ContextMenu
                            data-menu-scope="split"
                            label={t($ => $.common.splitRatio)}
                            size="sm"
                            items={[
                              { label: t($ => $.common.widenSource), isDisabled: split.ratio >= split.max, onClick: () => moveSplit(split.ratio + 0.05) },
                              { label: t($ => $.common.widenPreview), isDisabled: split.ratio <= split.min, onClick: () => moveSplit(split.ratio - 0.05) },
                              { label: t($ => $.common.equalSplit), onClick: resetSplitRatio },
                            ]}>
                            <StackItem
                              role="separator"
                              tabIndex={0}
                              aria-controls="mdkit-split-source"
                              aria-orientation="vertical"
                              aria-label={t($ => $.common.resizeSplit)}
                              aria-description={t($ => $.common.splitHint)}
                              aria-valuenow={Math.round(split.ratio * 100)}
                              aria-valuemin={Math.round(split.min * 100)}
                              aria-valuemax={Math.round(split.max * 100)}
                              aria-valuetext={t($ => $.common.sourceWidth, { value: Math.round(split.ratio * 100) })}
                              className="mdkit-sash mdkit-split-sash"
                              data-dragging={isResizingSplit ? 'true' : undefined}
                              onKeyDown={e => {
                                if (e.key === 'ArrowLeft') moveSplit(split.ratio - 0.01);
                                else if (e.key === 'ArrowRight') moveSplit(split.ratio + 0.01);
                                else if (e.key === 'Home') moveSplit(split.min);
                                else if (e.key === 'End') moveSplit(split.max);
                                else if (e.key === 'Enter') resetSplitRatio();
                                else return;
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              onPointerEnter={updateSashHighlight}
                              onPointerDown={handleSplitSashPointerDown}
                              onPointerMove={handleSplitSashPointerMove}
                              onPointerUp={handleSplitSashPointerUp}
                              onPointerCancel={handleSplitSashPointerUp}
                              onLostPointerCapture={handleSplitSashPointerUp}
                              onDoubleClick={resetSplitRatio} />
                          </ContextMenu>

                          <StackItem
                            ref={setSplitPreviewScrollEl}
                            size="fill"
                            isScrollable
                            role="region"
                            aria-label={t($ => $.common.previewPane)}
                            className="mdkit-split-pane mdkit-split-preview-scroll"
                            onFocus={() => {
                              activeSplitPaneRef.current = 'preview';
                            }}>
                            <VStack gap={0} className="mdkit-split-preview-inner">
                              {preview}
                            </VStack>
                          </StackItem>
                        </HStack>
                      ) : viewMode === 'source' ? (
                        <VStack
                          className="mdkit-source-single-stage"
                          style={editorTypographyVars}>
                          <SourceEditor
                            key={activeTab.id}
                            ref={sourceEditorRef}
                            value={activeTab.content}
                            docKey={activeTab.id}
                            isDark={isDark}
                            showLineNumbers={settings.showSourceLineNumbers}
                            onChange={handleSourceChange}
                            onCursorChange={setCursorInfo}
                            onScrollElementReady={setSourceScrollEl}
                          />
                        </VStack>
                      ) : (
                        <VStack gap={0} className="mdkit-preview-canvas" style={editorTypographyVars}>
                          {preview}
                        </VStack>
                      )}
                    </LayoutContent>
                    {viewMode !== 'split' && dockedOutline}
                  </VStack>
                }
                end={viewMode === 'split' && dockedOutline}
              />
            )}
          </VStack>
          {showEditorFrame && <StatusBar />}
        </main>
        {!settings.showEditorToolbar && outlineOverlay}
      </HStack>

      {/* Layer 2: 上层浮层与临时反馈 (Dialog / CommandPalette / Toast) */}
      <SearchDialog isDark={isDark} onProperties={openProperties}
        outlineOpen={outlineOpen} onToggleOutline={outlineTrigger.onClick} />
      <ConfirmDialogs />
      <UpdateNotifications />
    </VStack>
  );
}

const componentMessages = { 'zh-CN': zhCN, 'zh-TW': zhTW };

// On Windows the native startup monitor can still reveal the loading UI
// after its normal deadline. Fast opens skip it as soon as the editor mounts.
function revealWhenReady(prepareLayout: () => void) {
  const reveal = () => {
    document.documentElement.setAttribute('data-mdkit-ready', '');
    window.dispatchEvent(new Event('mdkit:ready'));
  };
  if (!isDocumentLaunch()) {
    reveal();
    return;
  }
  let frame = 0;
  let paint: PerformanceObserver | undefined;
  const stopStore = useEditorStore.subscribe(check);
  const stopEditor = subscribeEditorActions(check);
  function stop() {
    stopStore();
    stopEditor();
  }
  function check() {
    const { openingFile, activeTabId, viewMode, activeView } = useEditorStore.getState();
    if (openingFile && openingFile.error === undefined) return;
    if (activeView === 'editor' && activeTabId && !getEditorActionTarget(activeTabId, viewMode)) return;
    stop();
    // Measure the workspace before its first paint. Resize observers alone
    // would let Windows snapshot a zero-width document first.
    frame = requestAnimationFrame(() => {
      // When startup is still hidden the first contentful paint is our
      // document. A frame callback alone can precede WebView2's submission.
      if (document.documentElement.hasAttribute('data-mdkit-opening') &&
          PerformanceObserver.supportedEntryTypes.includes('paint')) {
        paint = new PerformanceObserver(entries => {
          if (!entries.getEntriesByName('first-contentful-paint').length) return;
          paint?.disconnect();
          reveal();
        });
        paint.observe({ type: 'paint', buffered: true });
      }
      document.documentElement.removeAttribute('data-mdkit-opening');
      flushSync(prepareLayout);
      if (!paint) frame = requestAnimationFrame(reveal);
    });
  }
  check();
  return () => { stop(); cancelAnimationFrame(frame); paint?.disconnect(); };
}

function useWindowAppearance(isDark: boolean) {
  const [layoutReady, setLayoutReady] = useState(() => !document.documentElement.hasAttribute('data-mdkit-opening'));
  useEffect(() => {
    let current = true;
    let stop: (() => void) | undefined;
    void setWallpaperBackdrop(isDark).then((enabled) => {
      if (!current) return;
      document.documentElement.toggleAttribute('data-mdkit-mica', enabled);
      stop = revealWhenReady(() => setLayoutReady(true));
    });
    return () => { current = false; stop?.(); };
  }, [isDark]);
  return layoutReady;
}

export function App() {
  const { i18n } = useTranslation();
  const colorMode = useEditorStore((s) => s.settings.colorMode);
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)', false);
  const isDark =
    colorMode === 'dark' || (colorMode === 'system' && prefersDark);

  const mode = isDark ? 'dark' : 'light';
  const family = useEditorStore(s => s.themePreview ?? s.settings.theme);
  const appearance = useMemo(() => ({ family, mode } as const), [family, mode]);

  return (
    <Theme theme={themes[family]} mode={mode}>
      <InternationalizationProvider locale={i18n.language} messages={componentMessages}>
        <ThemeContext.Provider value={appearance}>
          <LayerProvider>
            <DesktopSession isDark={isDark} />
          </LayerProvider>
        </ThemeContext.Provider>
      </InternationalizationProvider>
    </Theme>
  );
}

export default App;
