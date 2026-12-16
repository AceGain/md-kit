import { memo, useEffect, useMemo, useRef } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Section } from '@astryxdesign/core/Section';
import { TextInput } from '@astryxdesign/core/TextInput';
import { List, ListItem } from '@astryxdesign/core/List';
import { VStack, HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Badge } from '@astryxdesign/core/Badge';
import { Icon } from '@astryxdesign/core/Icon';
import { Divider } from '@astryxdesign/core/Divider';
import { CommandPalette, CommandPaletteFooter, CommandPaletteInput } from '@astryxdesign/core/CommandPalette';
import { createStaticSource } from '@astryxdesign/core/Typeahead';
import { useToast } from '@astryxdesign/core/Toast';
import {
  MagnifyingGlassIcon,
  DocumentTextIcon,
} from '@heroicons/react/24/outline';
import { flushEditors, selectTabLabels, useEditorStore } from '../store/useEditorStore';
import { normalizeFsPath } from '../lib/workspaceFiles';
import { readShortcut, withShortcut } from '../lib/shortcuts';

interface SearchDialogProps {
  isDark: boolean;
  onProperties: () => void;
  outlineOpen: boolean;
  onToggleOutline: () => void;
}

export const SearchDialog = memo(function SearchDialog({
  isDark, onProperties, outlineOpen, onToggleOutline,
}: SearchDialogProps) {
  const showToast = useToast();

  const isSearchOpen = useEditorStore((s) => s.isSearchOpen);
  const setSearchOpen = useEditorStore((s) => s.setSearchOpen);
  const searchQuery = useEditorStore((s) => s.searchQuery);
  const setSearchQuery = useEditorStore((s) => s.setSearchQuery);
  const searchHits = useEditorStore((s) => s.searchHits);
  const isSearching = useEditorStore((s) => s.isSearching);
  const workspaces = useEditorStore((s) => s.workspaces);
  const runWorkspaceSearch = useEditorStore((s) => s.runWorkspaceSearch);

  const isCommandPaletteOpen = useEditorStore((s) => s.isCommandPaletteOpen);
  const setCommandPaletteOpen = useEditorStore((s) => s.setCommandPaletteOpen);
  const paletteInput = useRef<HTMLInputElement>(null);

  const tabs = useEditorStore(selectTabLabels);
  const inEditor = useEditorStore(s => s.activeView === 'editor' && !!s.activeTabId);
  const recentFiles = useEditorStore((s) => s.recentFiles);
  const viewMode = useEditorStore((s) => s.viewMode);
  const settings = useEditorStore((s) => s.settings);

  const createNewTab = useEditorStore((s) => s.createNewTab);
  const selectTab = useEditorStore((s) => s.selectTab);
  const openFileViaDialog = useEditorStore((s) => s.openFileViaDialog);
  const openFileByPath = useEditorStore((s) => s.openFileByPath);
  const openWorkspaceFolder = useEditorStore((s) => s.openWorkspaceFolder);
  const saveActiveFile = useEditorStore((s) => s.saveActiveFile);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const setActiveView = useEditorStore((s) => s.setActiveView);
  const updateSettings = useEditorStore((s) => s.updateSettings);

  useEffect(() => {
    if (!isSearchOpen || !searchQuery.trim()) return;
    const timer = setTimeout(() => {
      void runWorkspaceSearch(searchQuery);
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, isSearchOpen, runWorkspaceSearch]);

  const commandItems = useMemo(() => {
    const { shortcuts } = settings;
    const baseCommands = [
      { id: 'cmd:new', label: withShortcut('新建 Markdown 文档', shortcuts.new), auxiliaryData: { group: '命令' } },
      { id: 'cmd:open-file', label: withShortcut('打开本地文件…', shortcuts.openFile), auxiliaryData: { group: '命令' } },
      { id: 'cmd:open-folder', label: withShortcut('打开工作区文件夹…', shortcuts.openFolder), auxiliaryData: { group: '命令' } },
      { id: 'cmd:save', label: withShortcut('保存当前文档', shortcuts.save), auxiliaryData: { group: '命令' } },
      { id: 'cmd:save-as', label: withShortcut('另存为…', shortcuts.saveAs), auxiliaryData: { group: '命令' } },
      {
        id: 'cmd:mode-wysiwyg',
        label: '切换为所见即所得预览模式',
        auxiliaryData: { group: '视图' },
      },
      {
        id: 'cmd:mode-split',
        label: '切换为分屏同时预览模式',
        auxiliaryData: { group: '视图' },
      },
      {
        id: 'cmd:mode-source',
        label: '切换为纯源码模式',
        auxiliaryData: { group: '视图' },
      },
      ...(inEditor ? [{
        id: 'cmd:toggle-outline',
        label: outlineOpen ? '隐藏右侧大纲' : '显示右侧大纲',
        auxiliaryData: { group: '视图' },
      }] : []),
      ...(settings.markdown.frontmatter && inEditor ? [{
        id: 'cmd:properties',
        label: withShortcut('文档属性（YAML Frontmatter）', shortcuts.properties),
        auxiliaryData: { group: '视图' },
      }] : []),
      {
        id: 'cmd:toggle-line-numbers',
        label: settings.showSourceLineNumbers ? '隐藏源码行号' : '显示源码行号',
        auxiliaryData: { group: '视图' },
      },
      {
        id: 'cmd:toggle-split-sync',
        label: settings.splitScrollSync ? '关闭分屏同步滚动' : '开启分屏同步滚动',
        auxiliaryData: { group: '视图' },
      },
      {
        id: 'cmd:toggle-theme',
        label: isDark ? '切换为浅色主题' : '切换为深色主题',
        auxiliaryData: { group: '视图' },
      },
      { id: 'cmd:settings', label: withShortcut('打开偏好设置', shortcuts.settings), auxiliaryData: { group: '系统' } },
      { id: 'cmd:toggle-toolbar', label: settings.showEditorToolbar ? '隐藏编辑工具栏' : '显示编辑工具栏', auxiliaryData: { group: '视图' } },
    ];

    const openTabItems = tabs.map((tab) => ({
      id: `tab:${tab.id}`,
      label: `切换到标签：${tab.title}${tab.directory ? ' · ' + tab.directory : ''}`,
      auxiliaryData: { group: '已打开标签' },
    }));

    const recentItems = recentFiles.map((file) => ({
      id: `recent:${file.path}`,
      label: `打开最近文档：${file.name}`,
      auxiliaryData: { group: '最近打开' },
    }));

    return [...baseCommands, ...openTabItems, ...recentItems];
  }, [
    tabs,
    recentFiles,
    viewMode,
    outlineOpen,
    settings.shortcuts,
    settings.showEditorToolbar,
    settings.markdown.frontmatter,
    inEditor,
    settings.showSourceLineNumbers,
    settings.splitScrollSync,
    isDark,
  ]);

  const searchSource = useMemo(
    () => createStaticSource(commandItems),
    [commandItems],
  );

  const handleCommandSelect = (id: string) => {
    setCommandPaletteOpen(false);
    if (id === 'cmd:new') createNewTab();
    else if (id === 'cmd:open-file') void openFileViaDialog();
    else if (id === 'cmd:open-folder') void openWorkspaceFolder();
    else if (id === 'cmd:save' || id === 'cmd:save-as') {
      void saveActiveFile(id === 'cmd:save-as').catch((err) =>
        showToast({ type: 'error', body: '保存失败，' + String(err) }),
      );
    } else if (id === 'cmd:mode-wysiwyg') setViewMode('wysiwyg');
    else if (id === 'cmd:mode-split') setViewMode('split');
    else if (id === 'cmd:mode-source') setViewMode('source');
    else if (id === 'cmd:toggle-outline') onToggleOutline();
    else if (id === 'cmd:properties') onProperties();
    else if (id === 'cmd:toggle-line-numbers')
      updateSettings({ showSourceLineNumbers: !settings.showSourceLineNumbers });
    else if (id === 'cmd:toggle-split-sync')
      updateSettings({ splitScrollSync: !settings.splitScrollSync });
    else if (id === 'cmd:toggle-theme')
      updateSettings({ colorMode: isDark ? 'light' : 'dark' });
    else if (id === 'cmd:settings') setActiveView('settings');
    else if (id === 'cmd:toggle-toolbar') updateSettings({ showEditorToolbar: !settings.showEditorToolbar });
    else if (id.startsWith('tab:')) selectTab(id.slice(4));
    else if (id.startsWith('recent:')) {
      void openFileByPath(id.slice(7)).catch((err) =>
        showToast({
          body: `打开失败：${err instanceof Error ? err.message : String(err)}`,
          type: 'error',
        }),
      );
    }
  };

  const openFullTextSearch = () => {
    const query = paletteInput.current?.value.trim() ?? '';
    setCommandPaletteOpen(false);
    setSearchOpen(true);
    setSearchQuery(query);
  };

  const handleHitClick = async (hitPath: string, line: number) => {
    try {
      const existing = tabs.find((t) => t.id === hitPath || t.filePath === hitPath);
      if (existing) selectTab(existing.id);
      else await openFileByPath(hitPath);
      flushEditors(useEditorStore.getState().activeTabId);
      const { activeTabId, viewMode, tabs: currentTabs, searchQuery: currentQuery, isSearchOpen } = useEditorStore.getState();
      if (!activeTabId || !isSearchOpen || currentQuery !== searchQuery) return;
      const active = currentTabs.find(tab => tab.id === activeTabId);
      if (!active || (active.id !== hitPath &&
          (!active.filePath || normalizeFsPath(active.filePath) !== normalizeFsPath(hitPath)))) return;
      const text = active.content.split('\n')[line - 1];
      if (!text?.toLowerCase().includes(searchQuery.trim().toLowerCase())) {
        showToast({ body: '文档已变化，正在刷新搜索结果' });
        await runWorkspaceSearch(searchQuery);
        return;
      }
      // Line numbers refer to raw Markdown, including YAML and fenced code.
      if (viewMode === 'wysiwyg') setViewMode('source');
      useEditorStore.setState({ searchTarget: { tabId: activeTabId, line } });
      setSearchOpen(false);
    } catch (err) {
      showToast({
        body: `打开搜索结果失败：${err instanceof Error ? err.message : String(err)}`,
        type: 'error',
      });
    }
  };

  if (!isSearchOpen && !isCommandPaletteOpen) return null;

  return (
    <>
      <Dialog isOpen={isSearchOpen} onOpenChange={setSearchOpen} width={640}>
        <DialogHeader
          title={workspaces.length > 0 ? '工作空间全文搜索' : '搜索已打开文档'}
          onOpenChange={setSearchOpen}
        />
        <Section padding={4} variant="transparent">
          <VStack gap={3}>
            <TextInput
              label="搜索关键字"
              isLabelHidden
              hasAutoFocus
              hasClear
              width="100%"
              startIcon={MagnifyingGlassIcon}
              placeholder="输入关键字搜索 Markdown 内容…"
              value={searchQuery}
              onChange={setSearchQuery}
            />
            <HStack hAlign="between" vAlign="center">
              <Text type="supporting" color="secondary">
                {workspaces.length > 0
                  ? `范围：${workspaces.map(w => w.name).join('、')}${workspaces.some(w => w.truncated) ? '（部分目录过深或无法读取）' : ''}`
                  : '打开工作区文件夹后，可搜索整个目录中的文档。'}
              </Text>
              {searchQuery.trim() && (
                <Badge
                  label={isSearching ? '搜索中…' : `${searchHits.length} 条结果`}
                  variant="neutral"
                />
              )}
            </HStack>
            <Divider />
            <VStack className="mdkit-scrollable" style={{ maxHeight: 360, overflowY: 'auto' }}>
              {!searchQuery.trim() ? (
                <Text type="supporting" color="secondary">
                  输入关键词开始检索标题、正文或代码块内容。
                </Text>
              ) : searchHits.length === 0 && !isSearching ? (
                <Text type="supporting" color="secondary">
                  未找到包含 “{searchQuery}” 的内容。
                </Text>
              ) : (
                <List density="compact">
                  {searchHits.map((hit, i) => (
                    <ListItem
                      key={`${hit.path}-${hit.line}-${i}`}
                      label={hit.name}
                      description={`第 ${hit.line} 行 · ${hit.snippet}`}
                      startContent={<Icon icon={DocumentTextIcon} size="sm" />}
                      onClick={() => void handleHitClick(hit.path, hit.line)}
                    />
                  ))}
                </List>
              )}
            </VStack>
          </VStack>
        </Section>
      </Dialog>

      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        searchSource={searchSource}
        label="命令与搜索"
        input={
          <CommandPaletteInput
            ref={paletteInput}
            label="搜索命令或文档"
            placeholder="搜索命令、文档或正文…"
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              const input = event.currentTarget;
              // Let the palette handle Enter whenever its result list is open.
              const searchOnEnter = event.key === 'Enter' && input.value.trim() &&
                input.getAttribute('aria-expanded') === 'false';
              if (!searchOnEnter && readShortcut(event.nativeEvent) !== settings.shortcuts.search) return;
              event.preventDefault();
              openFullTextSearch();
            }}
            endContent={
              <Button
                label="全文搜索"
                variant="ghost"
                size="sm"
                endContent={settings.shortcuts.search ? <Kbd keys={settings.shortcuts.search} /> : undefined}
                onClick={openFullTextSearch}
              />
            }
          />
        }
        footer={
          <CommandPaletteFooter>
            <HStack gap={1} vAlign="center"><Kbd keys="up" /><Kbd keys="down" />选择</HStack>
            <HStack gap={1} vAlign="center"><Kbd keys="enter" />确认</HStack>
            <HStack gap={1} vAlign="center"><Kbd keys="escape" />关闭</HStack>
          </CommandPaletteFooter>
        }
        emptySearchText="没有匹配的命令或文档，按 Enter 全文搜索"
        emptyBootstrapText="输入命令或文件名"
        onValueChange={handleCommandSelect}
      />
    </>
  );
});
