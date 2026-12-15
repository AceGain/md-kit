import { Activity, memo, useEffect, useMemo, useState } from 'react';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import {
  SideNav,
  SideNavItem,
  SideNavSection,
} from '@astryxdesign/core/SideNav';
import { TreeList, type TreeListItemData } from '@astryxdesign/core/TreeList';
import { Divider } from '@astryxdesign/core/Divider';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Button } from '@astryxdesign/core/Button';
import {
  DropdownMenu,
  DropdownMenuItem,
} from '@astryxdesign/core/DropdownMenu';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Text } from '@astryxdesign/core/Text';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { useToast } from '@astryxdesign/core/Toast';
import {
  PlusIcon,
  FolderOpenIcon,
  MagnifyingGlassIcon,
  FolderIcon,
  EyeIcon,
  EyeSlashIcon,
  PhotoIcon,
  FilmIcon,
  DocumentIcon,
  PaperClipIcon,
  ArrowTopRightOnSquareIcon,
  ClipboardIcon,
  LinkIcon,
  FolderPlusIcon,
  DocumentTextIcon,
  DocumentPlusIcon,
  Cog6ToothIcon,
  ArrowPathIcon,
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  SwatchIcon,
  PencilSquareIcon,
  CommandLineIcon,
  XMarkIcon,
  ArrowsUpDownIcon,
  TrashIcon,
  CheckIcon,
  PencilIcon,
  DocumentDuplicateIcon,
  FolderArrowDownIcon,
  ArrowRightStartOnRectangleIcon,
} from '@heroicons/react/24/outline';
import { EllipsisVerticalIcon as EllipsisVerticalSolidIcon } from '@heroicons/react/24/solid';
import { useEditorStore } from '../store/useEditorStore';
import { SidebarUpdate } from './UpdateSettings';
import { getFileNameFromPath, openWorkspaceAttachment } from '../lib/tauri';
import { getEditorActionTarget } from '../lib/editorActions';
import { attachmentUrl, isAttachment, relativeFilePath } from '../lib/workspaceFiles';
import type { FileNode, SettingsSection } from '../types/editor';

const SETTINGS_NAV_ITEMS: {
  key: SettingsSection;
  label: string;
  icon: typeof SwatchIcon;
  keywords: string;
}[] = [
  {
    key: 'appearance',
    label: '外观与主题',
    icon: SwatchIcon,
    keywords:
      '外观 主题 配色 深色 浅色 画布 宽度 布局 使用一体式标题栏 文档标签页 tabs 侧边栏 菜单栏 自动调整 文件树 引导线 连接线 大纲 toc',
  },
  {
    key: 'editor',
    label: '编辑器',
    icon: PencilSquareIcon,
    keywords: '编辑器 工具栏 视图切换 保存 格式 字号 行高 行号 源码 同步滚动 分屏 光标 拼写检查 markdown 扩展 拓展 milkdown katex latex 数学公式 mermaid 图表 gfm 表格 任务列表 codemirror 代码高亮 本地相对路径图片 在预览中显示 yaml frontmatter 文档属性',
  },
  {
    key: 'workspace',
    label: '文件与工作区',
    icon: FolderIcon,
    keywords: '文件 工作区 工作空间 文件树 目录 文件夹 自动保存 图片 assets 最近记录 显示其他文件 附件 过滤 PDF TXT',
  },
  {
    key: 'shortcuts',
    label: '快捷键',
    icon: CommandLineIcon,
    keywords: '快捷键 自定义 组合键 热键 按键 绑定 ctrl 命令面板 搜索 保存 源码',
  },
  {
    key: 'updates',
    label: '软件更新',
    icon: ArrowDownTrayIcon,
    keywords: '关于 版本 自动 检查 更新 下载 安装 重启 update version',
  },
];

function compareDisplayNames(a: string, b: string): number {
  return a.localeCompare(b, 'zh-CN', { numeric: true, sensitivity: 'base' });
}

const fileIcons = {
  image: PhotoIcon,
  media: FilmIcon,
  office: PaperClipIcon,
  other: DocumentIcon,
  document: DocumentTextIcon,
};

const sideNavProps = {
  className: 'mdkit-sidenav-inner',
  style: {
    width: '100%',
    height: '100%',
    backgroundColor: 'var(--color-background-surface)',
  },
};

function SettingsNavigation() {
  const showToast = useToast();
  const activeSettingsSection = useEditorStore((s) => s.activeSettingsSection);
  const settingsSearchQuery = useEditorStore((s) => s.settingsSearchQuery);
  const setActiveView = useEditorStore((s) => s.setActiveView);
  const setActiveSettingsSection = useEditorStore(
    (s) => s.setActiveSettingsSection,
  );
  const setSettingsSearchQuery = useEditorStore(
    (s) => s.setSettingsSearchQuery,
  );
  const resetSettings = useEditorStore((s) => s.resetSettings);
  const query = settingsSearchQuery.trim().toLowerCase();
  const filteredSettings = query
    ? SETTINGS_NAV_ITEMS.filter(
        (item) =>
          item.label.toLowerCase().includes(query) ||
          item.keywords.toLowerCase().includes(query),
      )
    : SETTINGS_NAV_ITEMS;

  return (
    <SideNav
      {...sideNavProps}
      header={
        <SideNavItem
          label="返回编辑器"
          icon={ArrowLeftIcon}
          onClick={() => setActiveView('editor')}
        />
      }
      topContent={
        <TextInput
          label="搜索设置"
          isLabelHidden
          size="sm"
          width="100%"
          hasClear
          startIcon={MagnifyingGlassIcon}
          placeholder="搜索设置…"
          value={settingsSearchQuery}
          onChange={(val) => {
            setSettingsSearchQuery(val);
            const q = val.trim().toLowerCase();
            if (q) {
              const first = SETTINGS_NAV_ITEMS.find(
                (item) =>
                  item.label.toLowerCase().includes(q) ||
                  item.keywords.toLowerCase().includes(q),
              );
              if (first) setActiveSettingsSection(first.key);
            }
          }}
        />
      }
      footer={
        <SideNavSection title="设置操作" isHeaderHidden>
          <SideNavItem
            label="恢复默认设置"
            icon={ArrowPathIcon}
            onClick={() => {
              resetSettings();
              showToast({
                body: '已恢复所有默认设置',
                uniqueID: 'reset-settings',
              });
            }}
          />
        </SideNavSection>
      }>
      <SideNavSection
        title="设置导航"
        isHeaderHidden
        style={{ paddingBlock: 'var(--spacing-2)' }}>
        {filteredSettings.length === 0 ? (
          <VStack padding={2}>
            <Text type="supporting" color="secondary">
              未找到匹配的设置项
            </Text>
          </VStack>
        ) : (
          filteredSettings.map((item) => (
            <SideNavItem
              key={item.key}
              label={item.label}
              icon={item.icon}
              isSelected={activeSettingsSection === item.key}
              onClick={() => setActiveSettingsSection(item.key)}
            />
          ))
        )}
      </SideNavSection>
    </SideNav>
  );
}

export const Sidebar = memo(function Sidebar() {
  const showToast = useToast();

  const activeFilePath = useEditorStore((s) =>
    s.tabs.find((t) => t.id === s.activeTabId)?.filePath ?? null,
  );
  const activeView = useEditorStore((s) => s.activeView);
  const workspaces = useEditorStore((s) => s.workspaces);
  const workspaceSortOrder = useEditorStore((s) => s.workspaceSortOrder);
  const recentFiles = useEditorStore((s) => s.recentFiles);
  const recentSortOrder = useEditorStore((s) => s.recentSortOrder);
  const showTreeGuides = useEditorStore((s) => s.settings.showTreeGuides);
  const showOtherFiles = useEditorStore((s) => s.settings.showOtherFiles);
  const updateSettings = useEditorStore((s) => s.updateSettings);
  const [selectedOther, setSelectedOther] = useState<string | null>(null);
  useEffect(() => {
    setSelectedOther(null);
  }, [activeFilePath, showOtherFiles, workspaces]);

  const createNewTab = useEditorStore((s) => s.createNewTab);
  const openFileViaDialog = useEditorStore((s) => s.openFileViaDialog);
  const openFileByPath = useEditorStore((s) => s.openFileByPath);
  const openWorkspaceFolder = useEditorStore((s) => s.openWorkspaceFolder);
  const requestRemoveWorkspace = useEditorStore(
    (s) => s.requestRemoveWorkspace,
  );
  const requestCreateEntry = useEditorStore((s) => s.requestCreateEntry);
  const requestRenameEntry = useEditorStore((s) => s.requestRenameEntry);
  const requestDeleteEntry = useEditorStore((s) => s.requestDeleteEntry);
  const duplicateEntryInWorkspace = useEditorStore(
    (s) => s.duplicateEntryInWorkspace,
  );
  const copyEntryToFolder = useEditorStore((s) => s.copyEntryToFolder);
  const moveEntryToFolder = useEditorStore((s) => s.moveEntryToFolder);
  const refreshWorkspaceTree = useEditorStore((s) => s.refreshWorkspaceTree);
  const clearRecentFiles = useEditorStore((s) => s.clearRecentFiles);
  const setRecentSortOrder = useEditorStore((s) => s.setRecentSortOrder);
  const setWorkspaceSortOrder = useEditorStore((s) => s.setWorkspaceSortOrder);
  const setSearchOpen = useEditorStore((s) => s.setSearchOpen);
  const setActiveView = useEditorStore((s) => s.setActiveView);
  const handleOpenPath = async (filePath: string) => {
    setSelectedOther(null);
    try {
      await openFileByPath(filePath);
    } catch (err) {
      showToast({
        body: `无法打开文件：${err instanceof Error ? err.message : String(err)}`,
        type: 'error',
      });
    }
  };

  const handleOpenFileDialog = async () => {
    try {
      await openFileViaDialog();
    } catch (err) {
      showToast({
        body: `打开文件失败：${err instanceof Error ? err.message : String(err)}`,
        type: 'error',
      });
    }
  };

  const handleOpenFolderDialog = async () => {
    try {
      const folder = await openWorkspaceFolder();
      if (folder) {
        showToast({
          body: `已加载工作区：${getFileNameFromPath(folder)}`,
          uniqueID: 'ws-loaded',
        });
      }
    } catch (err) {
      showToast({
        body: `打开文件夹失败：${err instanceof Error ? err.message : String(err)}`,
        type: 'error',
      });
    }
  };

  const handleDuplicateEntry = async (
    entryPath: string,
    workspaceRoot: string,
  ) => {
    try {
      const copiedPath = await duplicateEntryInWorkspace(
        entryPath,
        workspaceRoot,
      );
      showToast({
        body: `已复制为「${getFileNameFromPath(copiedPath)}」`,
        uniqueID: 'ws-duplicated',
      });
    } catch (err) {
      showToast({
        body: `复制失败：${err instanceof Error ? err.message : String(err)}`,
        type: 'error',
      });
    }
  };

  const handleCopyEntryTo = async (entryPath: string) => {
    try {
      const copiedPath = await copyEntryToFolder(entryPath);
      if (copiedPath) {
        showToast({
          body: `已复制到 ${copiedPath}`,
          uniqueID: 'ws-copied-to',
        });
      }
    } catch (err) {
      showToast({
        body: `复制失败：${err instanceof Error ? err.message : String(err)}`,
        type: 'error',
      });
    }
  };

  const handleMoveEntryTo = async (entryPath: string) => {
    try {
      const movedPath = await moveEntryToFolder(entryPath);
      if (movedPath) {
        showToast({
          body: `已移动到 ${movedPath}`,
          uniqueID: 'ws-moved-to',
        });
      }
    } catch (err) {
      showToast({
        body: `移动失败：${err instanceof Error ? err.message : String(err)}`,
        type: 'error',
      });
    }
  };

  const sortedRecentFiles = useMemo(() => {
    if (recentSortOrder === 'recent') return recentFiles;
    const copy = [...recentFiles];
    copy.sort((a, b) =>
      recentSortOrder === 'name-asc'
        ? compareDisplayNames(a.name, b.name)
        : compareDisplayNames(b.name, a.name),
    );
    return copy;
  }, [recentFiles, recentSortOrder]);

  const workspaceTreeItems: TreeListItemData[] = useMemo(() => {
    const activateAttachment = async (node: FileNode, root: string, reveal = false) => {
      try {
        if (reveal || !isAttachment(node.kind)) await revealItemInDir(node.path);
        else await openWorkspaceAttachment(root, node.path);
      } catch (err) {
        showToast({ body: `无法打开「${node.name}」：${String(err)}`, type: 'error' });
      }
    };

    const copyPath = async (path: string) => {
      try {
        await navigator.clipboard.writeText(path);
        showToast({ body: '已复制路径', uniqueID: 'ws-copy-path' });
      } catch {
        showToast({ body: '无法写入剪贴板', type: 'error' });
      }
    };

    const insertAttachment = (node: FileNode) => {
      const { activeTabId, viewMode, tabs } = useEditorStore.getState();
      const document = tabs.find((tab) => tab.id === activeTabId)?.filePath;
      if (!document) {
        showToast({ body: '请先保存当前文档，再插入相对路径。' });
        return;
      }
      const url = attachmentUrl(document, node.path);
      if (!url) {
        showToast({ body: '文档与附件位于不同磁盘，无法生成相对路径。' });
        return;
      }
      const target = getEditorActionTarget(activeTabId, viewMode);
      const action = node.kind === 'image' ? 'image' : 'link';
      try {
        if (target?.run(action, { url, text: target.selectedText() || node.name })) return;
      } catch (err) {
        showToast({ body: `插入失败：${String(err)}`, type: 'error' });
        return;
      }
      showToast({ body: '当前位置无法插入附件', type: 'error' });
    };

    const selectedPath = showOtherFiles && selectedOther ? selectedOther : activeFilePath;
    const sortNodes = (nodes: FileNode[]): FileNode[] => {
      if (workspaceSortOrder === 'added') return nodes;
      return [...nodes].sort((a, b) => {
        if (a.kind === 'folder' && b.kind !== 'folder') return -1;
        if (b.kind === 'folder' && a.kind !== 'folder') return 1;
        return workspaceSortOrder === 'name-asc'
          ? compareDisplayNames(a.name, b.name)
          : compareDisplayNames(b.name, a.name);
      });
    };

    const renderNodeActions = (node: FileNode, workspaceRoot: string) => (
      <HStack
        className="mdkit-tree-row-actions"
        gap={0.5}
        vAlign="center"
        onClick={(e) => e.stopPropagation()}>
        <DropdownMenu
          alignment="end"
          renderTrigger={(triggerProps) => (
            <IconButton
              {...triggerProps}
              label={`${node.name} 更多操作`}
              tooltip="更多操作"
              variant="ghost"
              size="sm"
              icon={<Icon icon={EllipsisVerticalSolidIcon} size="sm" />}
            />
          )}>
          {isAttachment(node.kind) && (
            <DropdownMenuItem
              label="使用系统默认应用打开"
              icon={ArrowTopRightOnSquareIcon}
              onClick={() => void activateAttachment(node, workspaceRoot)}
            />
          )}
          {isAttachment(node.kind) && (
            <DropdownMenuItem
              label={node.kind === 'image' ? '插入图片到当前文档' : '插入链接到当前文档'}
              icon={node.kind === 'image' ? PhotoIcon : LinkIcon}
              onClick={() => insertAttachment(node)}
            />
          )}
          <DropdownMenuItem
            label="在文件管理器中显示"
            icon={FolderOpenIcon}
            onClick={() => void activateAttachment(node, workspaceRoot, true)}
          />
          <DropdownMenuItem
            label="复制相对路径"
            icon={ClipboardIcon}
            onClick={() => void copyPath(relativeFilePath(workspaceRoot, node.path) ?? node.path)}
          />
          <DropdownMenuItem
            label="复制绝对路径"
            icon={ClipboardIcon}
            onClick={() => void copyPath(node.path)}
          />
          <Divider />
          <DropdownMenuItem
            label="重命名"
            icon={PencilIcon}
            onClick={() =>
              requestRenameEntry({
                path: node.path,
                name: node.name,
                isDir: node.kind === 'folder',
                workspaceRoot,
              })
            }
          />
          <DropdownMenuItem
            label="复制"
            icon={DocumentDuplicateIcon}
            onClick={() => void handleDuplicateEntry(node.path, workspaceRoot)}
          />
          <DropdownMenuItem
            label="复制到"
            icon={FolderArrowDownIcon}
            onClick={() => void handleCopyEntryTo(node.path)}
          />
          <DropdownMenuItem
            label="移动到"
            icon={ArrowRightStartOnRectangleIcon}
            onClick={() => void handleMoveEntryTo(node.path)}
          />
          <Divider />
          <DropdownMenuItem
            label="删除"
            icon={TrashIcon}
            variant="destructive"
            onClick={() =>
              requestDeleteEntry({
                path: node.path,
                name: node.name,
                isDir: node.kind === 'folder',
                workspaceRoot,
              })
            }
          />
        </DropdownMenu>
      </HStack>
    );

    const mapNodes = (
      nodes: FileNode[],
      workspaceRoot: string,
    ): TreeListItemData[] =>
      sortNodes(nodes).map((node): TreeListItemData => {
        if (node.kind === 'folder') {
          return {
            id: node.path,
            label: <Text maxLines={1}>{node.name}</Text>,
            endContent: renderNodeActions(node, workspaceRoot),
            isExpanded: false,
            startContent: !node.children?.tree.length ? <Icon icon={FolderIcon} size="xsm" /> : undefined,
            children: mapNodes(node.children?.tree ?? [], workspaceRoot),
          };
        }
        const isDocument = node.kind === 'document';
        return {
          id: node.path,
          label: <Text maxLines={1} color={isDocument ? 'inherit' : 'secondary'}>{node.name}</Text>,
          startContent: <Icon icon={fileIcons[node.kind]} size="xsm" />,
          endContent: renderNodeActions(node, workspaceRoot),
          isSelected: selectedPath === node.path,
          onClick: (event) => {
            if (isDocument) return void handleOpenPath(node.path);
            setSelectedOther(node.path);
            // Keyboard activation produces a click with detail 0.
            if (event.detail === 2 || event.detail === 0) void activateAttachment(node, workspaceRoot);
          },
        };
      });

    const orderedWorkspaces =
      workspaceSortOrder === 'added'
        ? workspaces
        : [...workspaces].sort((a, b) =>
            workspaceSortOrder === 'name-asc'
              ? compareDisplayNames(a.name, b.name)
              : compareDisplayNames(b.name, a.name),
          );

    return orderedWorkspaces.map((ws) => ({
      id: `ws:${ws.path}`,
      label: <Text maxLines={1}>{ws.name}</Text>,
      description: ws.readError ? '无法读取目录' : ws.truncated ? '部分目录过深或无法读取' : undefined,
      startContent: <Icon icon={FolderIcon} size="xsm" />,
      isExpanded: false,
      endContent: (
        <HStack
          className="mdkit-tree-row-actions"
          gap={0.5}
          vAlign="center"
          onClick={(e) => e.stopPropagation()}>
          <IconButton
            label={`在 ${ws.name} 中新建文件`}
            tooltip="新建文件"
            variant="ghost"
            size="sm"
            icon={<Icon icon={DocumentPlusIcon} size="xsm" />}
            onClick={(e) => {
              e.stopPropagation();
              requestCreateEntry({
                kind: 'file',
                parentDir: ws.path,
                workspaceRoot: ws.path,
                parentName: ws.name,
              });
            }}
          />
          <DropdownMenu
            alignment="end"
            menuWidth={180}
            renderTrigger={(triggerProps) => (
              <IconButton
                {...triggerProps}
                label={`${ws.name} 更多操作`}
                tooltip="更多操作"
                variant="ghost"
                size="sm"
                icon={<Icon icon={EllipsisVerticalSolidIcon} size="sm" />}
              />
            )}>
            <DropdownMenuItem
              label="新建目录"
              icon={FolderPlusIcon}
              onClick={() =>
                requestCreateEntry({
                  kind: 'folder',
                  parentDir: ws.path,
                  workspaceRoot: ws.path,
                  parentName: ws.name,
                })
              }
            />
            <DropdownMenuItem
              label="刷新目录"
              icon={ArrowPathIcon}
              onClick={() => void refreshWorkspaceTree(ws.path)}
            />
            <Divider />
            <DropdownMenuItem
              label="从工作空间移除"
              icon={XMarkIcon}
              variant="destructive"
              onClick={() => requestRemoveWorkspace(ws.path)}
            />
          </DropdownMenu>
        </HStack>
      ),
      children: ws.tree.length > 0 ? mapNodes(ws.tree, ws.path) : undefined,
    }));
  }, [
    workspaces,
    workspaceSortOrder,
    activeFilePath,
    selectedOther,
    showOtherFiles,
    showToast,
    refreshWorkspaceTree,
    requestCreateEntry,
    requestRemoveWorkspace,
    requestRenameEntry,
    requestDeleteEntry,
  ]);

  const isSettings = activeView === 'settings';
  return (
    <>
      {isSettings && <SettingsNavigation />}
      {/* TreeList owns expansion state. Keep its navigation and scroll container mounted. */}
      <Activity mode={isSettings ? 'hidden' : 'visible'}>
        <SideNav
          {...sideNavProps}
          footer={
            <SideNavSection title="系统" isHeaderHidden>
              <SidebarUpdate />
              <SideNavItem
                label="设置"
                icon={Cog6ToothIcon}
                isSelected={false}
                onClick={() => setActiveView('settings')}
              />
            </SideNavSection>
          }>
          <SideNavSection title="快捷操作" isHeaderHidden>
            <SideNavItem label="新建" icon={PlusIcon} onClick={createNewTab} />
            <SideNavItem
              label="打开"
              icon={FolderOpenIcon}
              onClick={() => void handleOpenFileDialog()}
            />
            <SideNavItem
              label="搜索"
              icon={MagnifyingGlassIcon}
              onClick={() => setSearchOpen(true)}
            />
          </SideNavSection>

          <Divider />

          <SideNavSection title="最近" isHeaderHidden>
            <SideNavItem
              label="最近"
              className="mdkit-nav-group-toggle"
              collapsible={{ defaultIsCollapsed: false }}
              actions={
                <>
                  <DropdownMenu
                    alignment="end"
                    menuWidth={180}
                    renderTrigger={(triggerProps) => (
                      <IconButton
                        {...triggerProps}
                        label="排序最近文档"
                        tooltip="排序"
                        variant="ghost"
                        size="sm"
                        icon={<Icon icon={ArrowsUpDownIcon} size="xsm" />}
                      />
                    )}>
                    <DropdownMenuItem
                      label="最近打开优先"
                      endContent={
                        recentSortOrder === 'recent' ? (
                          <Icon icon={CheckIcon} size="xsm" />
                        ) : undefined
                      }
                      onClick={() => setRecentSortOrder('recent')}
                    />
                    <DropdownMenuItem
                      label="名称 A → Z"
                      endContent={
                        recentSortOrder === 'name-asc' ? (
                          <Icon icon={CheckIcon} size="xsm" />
                        ) : undefined
                      }
                      onClick={() => setRecentSortOrder('name-asc')}
                    />
                    <DropdownMenuItem
                      label="名称 Z → A"
                      endContent={
                        recentSortOrder === 'name-desc' ? (
                          <Icon icon={CheckIcon} size="xsm" />
                        ) : undefined
                      }
                      onClick={() => setRecentSortOrder('name-desc')}
                    />
                  </DropdownMenu>
                  <IconButton
                    label="清空最近文档"
                    tooltip="清空最近记录"
                    variant="ghost"
                    size="sm"
                    isDisabled={recentFiles.length === 0}
                    icon={<Icon icon={TrashIcon} size="xsm" />}
                    onClick={() => {
                      clearRecentFiles();
                      showToast({
                        body: '已清空最近打开记录',
                        uniqueID: 'clear-recent',
                      });
                    }}
                  />
                </>
              }>
              {sortedRecentFiles.length === 0 ? (
                <VStack padding={2}>
                  <Text type="supporting" color="secondary">
                    暂无最近打开的文档
                  </Text>
                </VStack>
              ) : (
                <VStack gap={0.5} style={{ paddingTop: 'var(--spacing-1)' }}>
                  {sortedRecentFiles.map((item) => (
                    <SideNavItem
                      key={item.path}
                      label={item.name}
                      icon={DocumentTextIcon}
                      size="sm"
                      isSelected={activeFilePath === item.path}
                      onClick={() => void handleOpenPath(item.path)}
                    />
                  ))}
                </VStack>
              )}
            </SideNavItem>
          </SideNavSection>

          <SideNavSection title="工作空间" isHeaderHidden>
            <SideNavItem
              label="工作空间"
              className="mdkit-nav-group-toggle"
              collapsible={{ defaultIsCollapsed: false }}
              actions={
                <>
                  <IconButton
                    label="显示其他文件"
                    tooltip={showOtherFiles ? '隐藏其他文件' : '显示其他文件'}
                    aria-pressed={showOtherFiles}
                    variant="ghost"
                    size="sm"
                    icon={<Icon icon={showOtherFiles ? EyeIcon : EyeSlashIcon} size="xsm" />}
                    onClick={() => updateSettings({ showOtherFiles: !showOtherFiles })}
                  />
                  <DropdownMenu
                    alignment="end"
                    menuWidth={180}
                    renderTrigger={(triggerProps) => (
                      <IconButton
                        {...triggerProps}
                        label="排序工作空间"
                        tooltip="排序"
                        variant="ghost"
                        size="sm"
                        icon={<Icon icon={ArrowsUpDownIcon} size="xsm" />}
                      />
                    )}>
                    <DropdownMenuItem
                      label="按添加顺序"
                      endContent={
                        workspaceSortOrder === 'added' ? (
                          <Icon icon={CheckIcon} size="xsm" />
                        ) : undefined
                      }
                      onClick={() => setWorkspaceSortOrder('added')}
                    />
                    <DropdownMenuItem
                      label="名称 A → Z"
                      endContent={
                        workspaceSortOrder === 'name-asc' ? (
                          <Icon icon={CheckIcon} size="xsm" />
                        ) : undefined
                      }
                      onClick={() => setWorkspaceSortOrder('name-asc')}
                    />
                    <DropdownMenuItem
                      label="名称 Z → A"
                      endContent={
                        workspaceSortOrder === 'name-desc' ? (
                          <Icon icon={CheckIcon} size="xsm" />
                        ) : undefined
                      }
                      onClick={() => setWorkspaceSortOrder('name-desc')}
                    />
                  </DropdownMenu>
                  <IconButton
                    label="添加工作空间目录"
                    tooltip="新增工作空间"
                    variant="ghost"
                    size="sm"
                    icon={<Icon icon={PlusIcon} size="xsm" />}
                    onClick={() => void handleOpenFolderDialog()}
                  />
                </>
              }>
              {workspaces.length === 0 ? (
                <VStack gap={2} padding={2}>
                  <Text type="supporting" color="secondary">
                    尚未添加工作空间目录
                  </Text>
                  <Button
                    label="添加文件夹"
                    variant="secondary"
                    size="sm"
                    icon={<Icon icon={FolderOpenIcon} size="xsm" />}
                    onClick={() => void handleOpenFolderDialog()}
                  />
                </VStack>
              ) : (
                <VStack style={{ paddingTop: 'var(--spacing-1)' }}>
                  <TreeList
                    items={workspaceTreeItems}
                    density="compact"
                    variant={showTreeGuides ? 'lineGuides' : 'noGuides'}
                  />
                </VStack>
              )}
            </SideNavItem>
          </SideNavSection>
        </SideNav>
      </Activity>
    </>
  );
});
