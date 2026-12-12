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
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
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
  useEditorStore,
} from './store/useEditorStore';
import { composeRawMarkdown, parseFrontmatter } from './lib/frontmatter';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { EditorTabs } from './components/EditorTabs';
import { FrontmatterBar } from './components/FrontmatterBar';
import { MilkdownEditor } from './components/MilkdownEditor';
import { SourceEditor, type SourceEditorHandle } from './components/SourceEditor';
import { OutlinePanel } from './components/OutlinePanel';
import { SearchDialog } from './components/SearchDialog';
import { SettingsView } from './components/SettingsView';
import { StatusBar } from './components/StatusBar';
import type { ContentWidthPreset } from './types/editor';

const WIDTH_MAP: Record<ContentWidthPreset, string> = {
  compact: '720px',
  standard: '860px',
  wide: '1080px',
  full: '100%',
};

function WorkspaceApp({ isDark }: { isDark: boolean }) {
  const showToast = useToast();
  const [scrollContainerEl, setScrollContainerEl] =
    useState<HTMLDivElement | null>(null);
  const sourceEditorRef = useRef<SourceEditorHandle | null>(null);
  const workspaceRowRef = useRef<HTMLDivElement | null>(null);
  const sidebarAsideRef = useRef<HTMLElement | null>(null);

  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const dragStartRef = useRef<{
    startX: number;
    startWidth: number;
    contentWidth: number;
  } | null>(null);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const viewMode = useEditorStore((s) => s.viewMode);
  const activeView = useEditorStore((s) => s.activeView);
  const headings = useEditorStore((s) => s.headings);
  const settings = useEditorStore((s) => s.settings);
  const workspaceRoot = useEditorStore((s) => s.workspaceRoot);
  const isSidebarCollapsed = useEditorStore((s) => s.isSidebarCollapsed);
  const sidebarManualWidth = useEditorStore((s) => s.sidebarManualWidth);

  const createNewTab = useEditorStore((s) => s.createNewTab);
  const closeTab = useEditorStore((s) => s.closeTab);
  const updateActiveContent = useEditorStore((s) => s.updateActiveContent);
  const openFileViaDialog = useEditorStore((s) => s.openFileViaDialog);
  const openWorkspaceFolder = useEditorStore((s) => s.openWorkspaceFolder);
  const loadWorkspaceTree = useEditorStore((s) => s.loadWorkspaceTree);
  const saveActiveFile = useEditorStore((s) => s.saveActiveFile);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const setActiveView = useEditorStore((s) => s.setActiveView);
  const setHeadings = useEditorStore((s) => s.setHeadings);
  const setSearchOpen = useEditorStore((s) => s.setSearchOpen);
  const setCommandPaletteOpen = useEditorStore((s) => s.setCommandPaletteOpen);
  const setSidebarManualWidth = useEditorStore((s) => s.setSidebarManualWidth);
  const resetSidebarWidth = useEditorStore((s) => s.resetSidebarWidth);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );

  const parsedDoc = useMemo(
    () => (activeTab ? parseFrontmatter(activeTab.content) : null),
    [activeTab?.content],
  );

  const hasOpenDocument = Boolean(activeTab && parsedDoc);

  // Restore last opened workspace folder on startup
  useEffect(() => {
    if (workspaceRoot) {
      void loadWorkspaceTree(workspaceRoot);
    }
  }, []);

  // Toggle [data-scrolling='true'] on any actively scrolling element so scrollbars
  // appear light during scroll, stay hidden at rest, and darken on direct hover.
  useEffect(() => {
    const timers = new WeakMap<HTMLElement, number>();
    const onAnyScroll = (event: Event) => {
      const el = event.target;
      if (!(el instanceof HTMLElement)) return;
      el.dataset.scrolling = 'true';
      const prevTimer = timers.get(el);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
      }
      const nextTimer = window.setTimeout(() => {
        delete el.dataset.scrolling;
        timers.delete(el);
      }, 800);
      timers.set(el, nextTimer);
    };
    document.addEventListener('scroll', onAnyScroll, {
      capture: true,
      passive: true,
    });
    return () => {
      document.removeEventListener('scroll', onAnyScroll, true);
    };
  }, []);

  // Reset editor scroll position when switching tabs
  useEffect(() => {
    if (scrollContainerEl) {
      scrollContainerEl.scrollTop = 0;
    }
  }, [activeTabId, scrollContainerEl]);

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
        if (activeTabId) closeTab(activeTabId);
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

  const handleMilkdownBodyChange = useCallback(
    (nextBody: string) => {
      if (!activeTab) return;
      const current = parseFrontmatter(activeTab.content);
      const nextRaw = composeRawMarkdown(
        current.hasFrontmatter ? current.rawYaml : null,
        nextBody,
      );
      updateActiveContent(nextRaw, false);
    },
    [activeTab, updateActiveContent],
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

  const editorCanvasStyle: CSSProperties = {
    maxWidth: viewMode === 'split' ? '100%' : WIDTH_MAP[settings.contentWidth],
    width: '100%',
    marginInline: 'auto',
    ['--mdkit-editor-font-size' as string]: `${settings.fontSize}px`,
    ['--mdkit-editor-line-height' as string]: String(settings.lineHeight),
  };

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

  return (
    <div
      className="mdkit-shell"
      data-resizing={isResizingSidebar ? 'true' : undefined}>
      {/* Layer 1A: 顶部标题栏 */}
      <header className="mdkit-topbar">
        <TitleBar isDark={isDark} />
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
                    className="mdkit-editor-scroll"
                    role="region"
                    label="Markdown 编辑区"
                    padding={4}
                    isScrollable>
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
                              variant="ghost"
                              icon={<Icon icon={FolderOpenIcon} size="xsm" />}
                              onClick={() => void openWorkspaceFolder()}
                            />
                          </HStack>
                        </VStack>
                      </Center>
                    ) : (
                      <HStack gap={4} vAlign="start" className="mdkit-doc-stage">
                        <StackItem size="fill">
                          <VStack gap={4} style={editorCanvasStyle}>
                            {viewMode === 'wysiwyg' ? (
                              <>
                                {settings.showFrontmatter && (
                                  <FrontmatterBar
                                    markdown={activeTab.content}
                                    onChange={handleFrontmatterChange}
                                  />
                                )}
                                <MilkdownEditor
                                  key={`${activeTab.id}:${activeTab.revision}`}
                                  bodyMarkdown={parsedDoc.body}
                                  filePath={activeTab.filePath}
                                  docKey={`${activeTab.id}:${activeTab.revision}`}
                                  isDark={isDark}
                                  spellCheck={settings.spellCheck}
                                  onChange={handleMilkdownBodyChange}
                                  onHeadingsChange={setHeadings}
                                />
                              </>
                            ) : viewMode === 'split' ? (
                              <HStack
                                gap={4}
                                vAlign="stretch"
                                className="mdkit-split-stage">
                                <StackItem
                                  size="fill"
                                  className="mdkit-split-pane">
                                  <SourceEditor
                                    ref={sourceEditorRef}
                                    value={activeTab.content}
                                    docKey={`${activeTab.id}:${activeTab.revision}:split-source`}
                                    isDark={isDark}
                                    onChange={(val) =>
                                      updateActiveContent(val, false)
                                    }
                                  />
                                </StackItem>
                                <StackItem
                                  size="fill"
                                  className="mdkit-split-pane mdkit-split-preview">
                                  <VStack gap={4}>
                                    {settings.showFrontmatter && (
                                      <FrontmatterBar
                                        markdown={activeTab.content}
                                        onChange={handleFrontmatterChange}
                                      />
                                    )}
                                    <MilkdownEditor
                                      key={`${activeTab.id}:${activeTab.revision}:split-preview`}
                                      bodyMarkdown={parsedDoc.body}
                                      filePath={activeTab.filePath}
                                      docKey={`${activeTab.id}:${activeTab.revision}:split-preview`}
                                      isDark={isDark}
                                      spellCheck={settings.spellCheck}
                                      onChange={handleMilkdownBodyChange}
                                      onHeadingsChange={setHeadings}
                                    />
                                  </VStack>
                                </StackItem>
                              </HStack>
                            ) : (
                              <SourceEditor
                                ref={sourceEditorRef}
                                value={activeTab.content}
                                docKey={`${activeTab.id}:${activeTab.revision}:source`}
                                isDark={isDark}
                                onChange={(val) => updateActiveContent(val, false)}
                                onHeadingsChange={setHeadings}
                              />
                            )}
                          </VStack>
                        </StackItem>

                        {settings.showOutline && (
                          <OutlinePanel
                            headings={headings}
                            scrollContainer={scrollContainerEl}
                            activeTabId={activeTabId}
                            isSourceMode={viewMode === 'source'}
                            onSourceHeadingClick={(line) =>
                              sourceEditorRef.current?.scrollToLine(line)
                            }
                          />
                        )}
                      </HStack>
                    )}
                  </LayoutContent>
                }
              />
            )}
          </div>
          {activeView === 'editor' && hasOpenDocument && <StatusBar />}
        </main>
      </div>

      {/* Layer 2: 上层浮层与临时反馈 (Dialog / CommandPalette / Toast) */}
      <SearchDialog isDark={isDark} />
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
