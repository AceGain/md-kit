import { useMemo } from 'react';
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
import { TextInput } from '@astryxdesign/core/TextInput';
import { Text } from '@astryxdesign/core/Text';
import { Badge } from '@astryxdesign/core/Badge';
import { VStack } from '@astryxdesign/core/Stack';
import { useToast } from '@astryxdesign/core/Toast';
import {
  PlusIcon,
  FolderOpenIcon,
  MagnifyingGlassIcon,
  ClockIcon,
  FolderIcon,
  DocumentTextIcon,
  Cog6ToothIcon,
  ArrowPathIcon,
  ArrowLeftIcon,
  SwatchIcon,
  PencilSquareIcon,
  CommandLineIcon,
} from '@heroicons/react/24/outline';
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
    keywords: '外观 主题 配色 深色 浅色 画布 宽度 大纲 toc frontmatter yaml',
  },
  {
    key: 'editor',
    label: '编辑器体验',
    icon: PencilSquareIcon,
    keywords: '编辑器 字号 行高 拼写检查 milkdown katex mermaid gfm 代码',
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

export function Sidebar() {
  const showToast = useToast();

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const activeView = useEditorStore((s) => s.activeView);
  const activeSettingsSection = useEditorStore((s) => s.activeSettingsSection);
  const settingsSearchQuery = useEditorStore((s) => s.settingsSearchQuery);
  const workspaceRoot = useEditorStore((s) => s.workspaceRoot);
  const fileTree = useEditorStore((s) => s.fileTree);
  const recentFiles = useEditorStore((s) => s.recentFiles);
  const isSidebarCollapsed = useEditorStore((s) => s.isSidebarCollapsed);
  const sidebarWidth = useEditorStore((s) => s.sidebarWidth);

  const createNewTab = useEditorStore((s) => s.createNewTab);
  const openFileViaDialog = useEditorStore((s) => s.openFileViaDialog);
  const openFileByPath = useEditorStore((s) => s.openFileByPath);
  const openWorkspaceFolder = useEditorStore((s) => s.openWorkspaceFolder);
  const refreshWorkspaceTree = useEditorStore((s) => s.refreshWorkspaceTree);
  const setSearchOpen = useEditorStore((s) => s.setSearchOpen);
  const setActiveView = useEditorStore((s) => s.setActiveView);
  const setActiveSettingsSection = useEditorStore(
    (s) => s.setActiveSettingsSection,
  );
  const setSettingsSearchQuery = useEditorStore(
    (s) => s.setSettingsSearchQuery,
  );
  const resetSettings = useEditorStore((s) => s.resetSettings);
  const setSidebarCollapsed = useEditorStore((s) => s.setSidebarCollapsed);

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

  const treeItems: TreeListItemData[] = useMemo(() => {
    const mapNodes = (nodes: FileNode[]): TreeListItemData[] =>
      nodes.map((node) => {
        if (node.isDir) {
          return {
            id: node.path,
            label: <Text maxLines={1}>{node.name}</Text>,
            startContent: <Icon icon={FolderIcon} size="xsm" />,
            isExpanded: false,
            children: mapNodes(node.children ?? []),
          };
        }
        return {
          id: node.path,
          label: <Text maxLines={1}>{node.name}</Text>,
          startContent: <Icon icon={DocumentTextIcon} size="xsm" />,
          isSelected: activeFilePath === node.path,
          onClick: () => void handleOpenPath(node.path),
        };
      });
    return mapNodes(fileTree);
  }, [fileTree, activeFilePath]);

  const workspaceLabel = workspaceRoot
    ? getFileNameFromPath(workspaceRoot)
    : '文件夹';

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
        width: isSidebarCollapsed ? 48 : sidebarWidth,
        height: '100%',
        backgroundColor: 'transparent',
      }}
      collapsible={{
        isCollapsed: isSidebarCollapsed,
        onCollapsedChange: setSidebarCollapsed,
        hasButton: false,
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
          isSidebarCollapsed ? (
            <SideNavItem
              label="搜索设置"
              icon={MagnifyingGlassIcon}
              onClick={() => setSidebarCollapsed(false)}
            />
          ) : (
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
          )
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
            !isSidebarCollapsed && (
              <VStack padding={2}>
                <Text type="supporting" color="secondary">
                  未找到匹配的设置项
                </Text>
              </VStack>
            )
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

          <SideNavSection title="工作区导航" isHeaderHidden>
            <SideNavItem
              label="最近"
              icon={ClockIcon}
              endContent={
                recentFiles.length > 0 ? (
                  <Badge label={String(recentFiles.length)} variant="neutral" />
                ) : undefined
              }
              collapsible={{ defaultIsCollapsed: false }}>
              {recentFiles.length === 0 ? (
                <VStack padding={2}>
                  <Text type="supporting" color="secondary">
                    暂无最近打开的文档
                  </Text>
                </VStack>
              ) : (
                <VStack gap={0.5}>
                  {recentFiles.map((item) => (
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

            <SideNavItem
              label={workspaceLabel}
              icon={FolderIcon}
              collapsible={{ defaultIsCollapsed: false }}
              actions={
                <>
                  {workspaceRoot && (
                    <IconButton
                      label="刷新文件夹"
                      tooltip="刷新文件夹"
                      variant="ghost"
                      size="sm"
                      icon={<Icon icon={ArrowPathIcon} size="xsm" />}
                      onClick={() => void refreshWorkspaceTree()}
                    />
                  )}
                  <IconButton
                    label="打开文件夹"
                    tooltip="打开本地文件夹"
                    variant="ghost"
                    size="sm"
                    icon={<Icon icon={FolderOpenIcon} size="xsm" />}
                    onClick={() => void handleOpenFolderDialog()}
                  />
                </>
              }>
              {!workspaceRoot ? (
                <VStack gap={2} padding={2}>
                  <Text type="supporting" color="secondary">
                    尚未打开本地文档文件夹
                  </Text>
                  <Button
                    label="打开文件夹"
                    variant="secondary"
                    size="sm"
                    icon={<Icon icon={FolderOpenIcon} size="xsm" />}
                    onClick={() => void handleOpenFolderDialog()}
                  />
                </VStack>
              ) : treeItems.length === 0 ? (
                <VStack padding={2}>
                  <Text type="supporting" color="secondary">
                    当前目录暂无 Markdown 文件
                  </Text>
                </VStack>
              ) : (
                <TreeList items={treeItems} density="compact" />
              )}
            </SideNavItem>
          </SideNavSection>
        </>
      )}
    </SideNav>
  );
}
