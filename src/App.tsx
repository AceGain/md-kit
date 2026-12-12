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
import { VStack, HStack } from '@astryxdesign/core/Stack';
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
import { useEditorStore } from './store/useEditorStore';
import { composeRawMarkdown, parseFrontmatter } from './lib/frontmatter';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { EditorTabs } from './components/EditorTabs';
import { FrontmatterBar } from './components/FrontmatterBar';
import { MilkdownEditor } from './components/MilkdownEditor';
import { SourceEditor } from './components/SourceEditor';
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

const COLLAPSED_SIDEBAR_WIDTH = 48;
const DEFAULT_SIDEBAR_WIDTH = 260;

function WorkspaceApp({ isDark }: { isDark: boolean }) {
  const showToast = useToast();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const dragStartRef = useRef<{ startX: number; startWidth: number } | null>(
    null,
  );

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const viewMode = useEditorStore((s) => s.viewMode);
  const activeView = useEditorStore((s) => s.activeView);
  const headings = useEditorStore((s) => s.headings);
  const settings = useEditorStore((s) => s.settings);
  const workspaceRoot = useEditorStore((s) => s.workspaceRoot);
  const isSidebarCollapsed = useEditorStore((s) => s.isSidebarCollapsed);
  const sidebarWidth = useEditorStore((s) => s.sidebarWidth);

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
  const setSidebarWidth = useEditorStore((s) => s.setSidebarWidth);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );

  const parsedDoc = useMemo(
    () => (activeTab ? parseFrontmatter(activeTab.content) : null),
    [activeTab?.content],
  );

  // Restore last opened workspace folder on startup
  useEffect(() => {
    if (workspaceRoot) {
      void loadWorkspaceTree(workspaceRoot);
    }
  }, []);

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
      onPress: () =>
        setViewMode(viewMode === 'wysiwyg' ? 'source' : 'wysiwyg'),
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
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      startX: e.clientX,
      startWidth: sidebarWidth,
    };
    setIsResizingSidebar(true);
  };

  const handleSashPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const deltaX = e.clientX - dragStartRef.current.startX;
    setSidebarWidth(dragStartRef.current.startWidth + deltaX);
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
    if (!isSidebarCollapsed) {
      setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    }
  };

  const editorCanvasStyle: CSSProperties = {
    maxWidth: WIDTH_MAP[settings.contentWidth],
    width: '100%',
    marginInline: 'auto',
    ['--mdkit-editor-font-size' as string]: `${settings.fontSize}px`,
    ['--mdkit-editor-line-height' as string]: String(settings.lineHeight),
  };

  const effectiveSidebarWidth = isSidebarCollapsed
    ? COLLAPSED_SIDEBAR_WIDTH
    : sidebarWidth;

  return (
    <div
      className="mdkit-shell"
      data-resizing={isResizingSidebar ? 'true' : undefined}>
      {/* Layer 1A: 顶部标题栏 */}
      <header className="mdkit-topbar">
        <TitleBar isDark={isDark} />
      </header>

      {/* Layer 1B: 左侧菜单栏 + 8px 渐变拖拽分割条 + 主内容区域（四周均留 8px 底层页面背景） */}
      <div className="mdkit-workspace-row">
        <aside
          className="mdkit-surface-panel mdkit-sidebar-panel"
          style={{ width: effectiveSidebarWidth }}
          aria-label="左侧菜单栏">
          <Sidebar />
        </aside>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="调节左侧菜单栏宽度"
          aria-valuenow={effectiveSidebarWidth}
          aria-valuemin={180}
          aria-valuemax={440}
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
                header={<EditorTabs />}
                end={
                  settings.showOutline && activeTab ? (
                    <OutlinePanel
                      headings={headings}
                      scrollContainerRef={scrollContainerRef}
                      isSourceMode={viewMode === 'source'}
                    />
                  ) : undefined
                }
                content={
                  <LayoutContent
                    ref={scrollContainerRef}
                    role="region"
                    label="Markdown 编辑区"
                    padding={6}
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
                              bodyMarkdown={parsedDoc.body}
                              filePath={activeTab.filePath}
                              docKey={`${activeTab.id}:${activeTab.revision}`}
                              isDark={isDark}
                              spellCheck={settings.spellCheck}
                              onChange={handleMilkdownBodyChange}
                              onHeadingsChange={setHeadings}
                            />
                          </>
                        ) : (
                          <SourceEditor
                            value={activeTab.content}
                            docKey={`${activeTab.id}:${activeTab.revision}:source`}
                            isDark={isDark}
                            onChange={(val) => updateActiveContent(val, false)}
                            onHeadingsChange={setHeadings}
                          />
                        )}
                      </VStack>
                    )}
                  </LayoutContent>
                }
              />
            )}
          </div>
          <StatusBar />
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
