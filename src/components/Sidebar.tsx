import { memo, useMemo } from 'react';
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
  FolderPlusIcon,
  DocumentTextIcon,
  DocumentPlusIcon,
  Cog6ToothIcon,
  ArrowPathIcon,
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
import { getFileNameFromPath } from '../lib/tauri';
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
      '外观 主题 配色 深色 浅色 画布 宽度 侧边栏 菜单栏 自动调整 文件树 引导线 连接线 大纲 toc frontmatter yaml',
  },
  {
    key: 'editor',
    label: '编辑器体验',
    icon: PencilSquareIcon,
    keywords: '编辑器 字号 行高 行号 源码 同步滚动 分屏 光标 拼写检查 milkdown katex mermaid gfm 代码',
  },
  {
    key: 'workspace',
    label: '文件与工作区',
    icon: FolderIcon,
    keywords: '文件 工作区 目录 文件夹 自动保存 图片 assets 最近记录',
  },
  {
    key: 'shortcuts',
    label: '快捷键一览',
    icon: CommandLineIcon,
    keywords: '快捷键 热键 ctrl 命令面板 搜索 保存 源码',
  },
];

function compareDisplayNames(a: string, b: string): number {
  return a.localeCompare(b, 'zh-CN', { numeric: true, sensitivity: 'base' });
}

export const Sidebar = memo(function Sidebar() {
  const showToast = useToast();

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const activeView = useEditorStore((s) => s.activeView);
  const activeSettingsSection = useEditorStore((s) => s.activeSettingsSection);
  const settingsSearchQuery = useEditorStore((s) => s.settingsSearchQuery);
  const workspaces = useEditorStore((s) => s.workspaces);
  const workspaceSortOrder = useEditorStore((s) => s.workspaceSortOrder);
  const recentFiles = useEditorStore((s) => s.recentFiles);
  const recentSortOrder = useEditorStore((s) => s.recentSortOrder);
  const showTreeGuides = useEditorStore((s) => s.settings.showTreeGuides);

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
  const setActiveSettingsSection = useEditorStore(
    (s) => s.setActiveSettingsSection,
  );
  const setSettingsSearchQuery = useEditorStore(
    (s) => s.setSettingsSearchQuery,
  );
  const resetSettings = useEditorStore((s) => s.resetSettings);

  const activeFilePath = useMemo(
    () => tabs.find((t) => t.id === activeTabId)?.filePath ?? null,
    [tabs, activeTabId],
  );

  const handleOpenPath = async (filePath: string) => {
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
    const sortNodes = (nodes: FileNode[]): FileNode[] => {
      if (workspaceSortOrder === 'added') return nodes;
      return [...nodes].sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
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
          menuWidth={168}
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
          <DropdownMenuItem
            label="重命名"
            icon={PencilIcon}
            onClick={() =>
              requestRenameEntry({
                path: node.path,
                name: node.name,
                isDir: node.isDir,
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
                isDir: node.isDir,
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
      sortNodes(nodes).map((node) => {
        if (node.isDir) {
          return {
            id: node.path,
            label: <Text maxLines={1}>{node.name}</Text>,
            endContent: renderNodeActions(node, workspaceRoot),
            isExpanded: false,
            children: mapNodes(node.children ?? [], workspaceRoot),
          };
        }
        return {
          id: node.path,
          label: <Text maxLines={1}>{node.name}</Text>,
          startContent: <Icon icon={DocumentTextIcon} size="xsm" />,
          endContent: renderNodeActions(node, workspaceRoot),
          isSelected: activeFilePath === node.path,
          onClick: () => void handleOpenPath(node.path),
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
      description: ws.tree.length === 0 ? '暂无 Markdown 文件' : undefined,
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
    refreshWorkspaceTree,
    requestCreateEntry,
    requestRemoveWorkspace,
    requestRenameEntry,
    requestDeleteEntry,
  ]);

  const isSettings = activeView === 'settings';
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
      className="mdkit-sidenav-inner"
      style={{
        width: '100%',
        height: '100%',
        backgroundColor: 'var(--color-background-surface)',
      }}
      header={
        isSettings ? (
          <SideNavItem
            label="返回编辑器"
            icon={ArrowLeftIcon}
            onClick={() => setActiveView('editor')}
          />
        ) : undefined
      }
      topContent={
        isSettings ? (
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
        ) : undefined
      }
      footer={
        isSettings ? (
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
        ) : (
          <SideNavSection title="系统" isHeaderHidden>
            <SideNavItem
              label="设置"
              icon={Cog6ToothIcon}
              isSelected={false}
              onClick={() => setActiveView('settings')}
            />
          </SideNavSection>
        )
      }>
      {isSettings ? (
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
      ) : (
        <>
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
        </>
      )}
    </SideNav>
  );
});
