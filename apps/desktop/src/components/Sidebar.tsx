import { useTranslation } from 'react-i18next';
import { Activity, memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ContextMenu, type ContextMenuOption } from '@astryxdesign/core/ContextMenu';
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
import { Tooltip } from '@astryxdesign/core/Tooltip';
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
  DocumentTextIcon,
  DocumentPlusIcon,
  Cog6ToothIcon,
  ArrowPathIcon,
  InformationCircleIcon,
  ArrowLeftIcon,
  SwatchIcon,
  WindowIcon,
  CodeBracketIcon,
  PencilSquareIcon,
  CommandLineIcon,
  SparklesIcon,
  ArrowsUpDownIcon,
  TrashIcon,
  CheckIcon,
} from '@heroicons/react/24/outline';
import { FileMenuButton, fileMenuItems, openAttachment } from './FileMenus';
import { RowContextMenu } from './RowContextMenu';
import { useEditorStore } from '../store/useEditorStore';
import { SidebarUpdate } from './UpdateSettings';
import { getFileNameFromPath } from '../lib/tauri';
import { normalizeFsPath, workspaceForFile } from '../lib/workspaceFiles';
import type { FileNode, SettingsSection } from '../types/editor';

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
  const { t } = useTranslation();
  const settingsNavItems: {
    key: SettingsSection;
    label: string;
    icon: typeof SwatchIcon;
    keywords: string;
  }[] = [
    {
      key: 'appearance',
      label: t($ => $.settings.appearance),
      icon: SwatchIcon,
      keywords:
        t($ => $.settings.appearanceKeywords),
    },
    {
      key: 'layout',
      label: t($ => $.settings.layout),
      icon: WindowIcon,
      keywords: t($ => $.settings.layoutKeywords),
    },
    {
      key: 'editor',
      label: t($ => $.settings.editor),
      icon: PencilSquareIcon,
      keywords: t($ => $.settings.editorKeywords),
    },
    {
      key: 'markdown',
      label: 'Markdown',
      icon: CodeBracketIcon,
      keywords: t($ => $.settings.markdownKeywords),
    },
    {
      key: 'workspace',
      label: t($ => $.settings.files),
      icon: FolderIcon,
      keywords: t($ => $.settings.fileKeywords),
    },
    {
      key: 'shortcuts',
      label: t($ => $.settings.shortcuts),
      icon: CommandLineIcon,
      keywords: t($ => $.settings.shortcutKeywords),
    },
    {
      key: 'ai',
      label: t($ => $.settings.ai),
      icon: SparklesIcon,
      keywords: t($ => $.settings.aiKeywords),
    },
    {
      key: 'updates',
      label: t($ => $.settings.about),
      icon: InformationCircleIcon,
      keywords: t($ => $.settings.aboutKeywords),
    },
  ];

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
    ? settingsNavItems.filter(
        (item) =>
          item.label.toLowerCase().includes(query) ||
          item.keywords.toLowerCase().includes(query),
      )
    : settingsNavItems;

  return (
    <SideNav
      {...sideNavProps}
      header={
        <SideNavItem
          label={t($ => $.settings.back)}
          icon={ArrowLeftIcon}
          onClick={() => setActiveView('editor')}
        />
      }
      topContent={
        <TextInput
          label={t($ => $.settings.search)}
          isLabelHidden
          size="sm"
          width="100%"
          hasClear
          startIcon={MagnifyingGlassIcon}
          placeholder={t($ => $.settings.searchHint)}
          value={settingsSearchQuery}
          onChange={(val) => {
            setSettingsSearchQuery(val);
            const q = val.trim().toLowerCase();
            if (q) {
              const first = settingsNavItems.find(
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
        <SideNavSection title={t($ => $.settings.actions)} isHeaderHidden>
          <SideNavItem
            label={t($ => $.settings.resetAll)}
            icon={ArrowPathIcon}
            onClick={() => {
              resetSettings();
              showToast({
                body: t($ => $.settings.restored),
                uniqueID: 'reset-settings',
              });
            }}
          />
        </SideNavSection>
      }>
      <SideNavSection
        title={t($ => $.settings.navigation)}
        isHeaderHidden
        style={{ paddingBlock: 'var(--spacing-2)' }}>
        {filteredSettings.length === 0 ? (
          <VStack padding={2}>
            <Text type="supporting" color="secondary">
              {t($ => $.settings.noMatch)}</Text>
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
  const { t, i18n } = useTranslation();
  const compareDisplayNames = useMemo(() => new Intl.Collator(i18n.language, {
    numeric: true, sensitivity: 'base',
  }).compare, [i18n.language]);
  const showToast = useToast();

  const activeFilePath = useEditorStore((s) =>
    s.tabs.find((t) => t.id === s.activeTabId)?.filePath ?? null,
  );
  const activeView = useEditorStore((s) => s.activeView);
  const workspaces = useEditorStore((s) => s.workspaces);
  const workspaceSortOrder = useEditorStore((s) => s.workspaceSortOrder);
  const showRecentFiles = useEditorStore((s) => s.settings.showRecentFiles);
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
  const requestCreateEntry = useEditorStore((s) => s.requestCreateEntry);
  const clearRecentFiles = useEditorStore((s) => s.clearRecentFiles);
  const setRecentSortOrder = useEditorStore((s) => s.setRecentSortOrder);
  const setWorkspaceSortOrder = useEditorStore((s) => s.setWorkspaceSortOrder);
  const setActiveView = useEditorStore((s) => s.setActiveView);
  const handleOpenPath = useCallback(async (filePath: string) => {
    setSelectedOther(null);
    try {
      await openFileByPath(filePath);
    } catch (err) {
      showToast({
        body: t($ => $.workspace.cannotOpen, { error: err instanceof Error ? err.message : String(err) }),
        type: 'error',
      });
    }
  }, [openFileByPath, showToast, t]);

  const handleOpenFileDialog = async () => {
    try {
      await openFileViaDialog();
    } catch (err) {
      showToast({
        body: t($ => $.workspace.failedOpen, { error: err instanceof Error ? err.message : String(err) }),
        type: 'error',
      });
    }
  };

  const handleOpenFolderDialog = async () => {
    try {
      const folder = await openWorkspaceFolder();
      if (folder) {
        showToast({
          body: t($ => $.workspace.loaded, { name: getFileNameFromPath(folder) }),
          uniqueID: 'ws-loaded',
        });
      }
    } catch (err) {
      showToast({
        body: t($ => $.workspace.failedFolder, { error: err instanceof Error ? err.message : String(err) }),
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
  }, [compareDisplayNames, recentFiles, recentSortOrder]);

  const { workspaceTreeItems, menus } = useMemo(() => {
    const menus = new Map<string, ContextMenuOption[]>();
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

    const rowActions = (id: string, node: FileNode, root: string, isRoot = false) => {
      const items = fileMenuItems(node, root, isRoot ? 'root' : 'tree', handleOpenPath, showToast);
      menus.set(id, items);
      return (
        <HStack
          className="mdkit-tree-row-actions"
          gap={0.5}
          vAlign="center"
          onClick={e => e.stopPropagation()}>
          {isRoot && (
            <IconButton
              label={t($ => $.workspace.newIn, { name: node.name })}
              tooltip={t($ => $.workspace.newFile)}
              variant="ghost"
              size="sm"
              icon={<Icon icon={DocumentPlusIcon} size="xsm" />}
              onClick={() => requestCreateEntry({
                kind: 'file', parentDir: root, workspaceRoot: root, parentName: node.name,
              })}
            />
          )}
          <FileMenuButton name={node.name} items={items} />
        </HStack>
      );
    };

    const mapNodes = (
      nodes: FileNode[],
      workspaceRoot: string,
    ): TreeListItemData[] =>
      sortNodes(nodes).map((node): TreeListItemData => {
        // The same path may appear in more than one nested workspace.
        const id = JSON.stringify([workspaceRoot, node.path]);
        const endContent = rowActions(id, node, workspaceRoot);
        if (node.kind === 'folder') {
          return {
            id,
            label: <Text maxLines={1}>{node.name}</Text>,
            endContent,
            isExpanded: false,
            startContent: !node.children?.tree.length ? <Icon icon={FolderIcon} size="xsm" /> : undefined,
            children: mapNodes(node.children?.tree ?? [], workspaceRoot),
          };
        }
        const isDocument = node.kind === 'document';
        return {
          id,
          label: <Text maxLines={1} color={isDocument ? 'inherit' : 'secondary'}>{node.name}</Text>,
          startContent: <Icon icon={fileIcons[node.kind]} size="xsm" />,
          endContent,
          isSelected: !!selectedPath && normalizeFsPath(selectedPath) === normalizeFsPath(node.path),
          onClick: (event) => {
            if (isDocument) return void handleOpenPath(node.path);
            setSelectedOther(node.path);
            // Keyboard activation produces a click with detail 0.
            if (event.detail === 2 || event.detail === 0) void openAttachment(node, workspaceRoot, showToast);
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

    const workspaceTreeItems: TreeListItemData[] = orderedWorkspaces.map(ws => {
      const id = `ws:${ws.path}`;
      return {
        id,
        label: <Text maxLines={1}>{ws.name}</Text>,
        description: ws.readError ? t($ => $.workspace.unreadable) : ws.truncated ? t($ => $.workspace.partial) : undefined,
        startContent: <Icon icon={FolderIcon} size="xsm" />,
        isExpanded: false,
        endContent: rowActions(id, { name: ws.name, path: ws.path, kind: 'folder' }, ws.path, true),
        children: ws.tree.length > 0 ? mapNodes(ws.tree, ws.path) : undefined,
      };
    });
    return { workspaceTreeItems, menus };
  }, [t, compareDisplayNames, workspaces, workspaceSortOrder, activeFilePath, selectedOther, showOtherFiles,
    showToast, handleOpenPath, requestCreateEntry]);

  const isSettings = activeView === 'settings';
  return (
    <>
      {isSettings && <SettingsNavigation />}
      {/* TreeList owns expansion state. Keep its navigation and scroll container mounted. */}
      <Activity mode={isSettings ? 'hidden' : 'visible'}>
        <SideNav
          {...sideNavProps}
          footer={
            <SideNavSection title={t($ => $.commands.system)} isHeaderHidden>
              <SidebarUpdate />
              <SideNavItem
                label={t($ => $.workspace.settings)}
                icon={Cog6ToothIcon}
                isSelected={false}
                onClick={() => setActiveView('settings')}
              />
            </SideNavSection>
          }>
          <SideNavSection title={t($ => $.workspace.quick)} isHeaderHidden>
            <SideNavItem label={t($ => $.workspace.new)} icon={PlusIcon} onClick={createNewTab} />
            <SideNavItem
              label={t($ => $.workspace.open)}
              icon={FolderOpenIcon}
              onClick={() => void handleOpenFileDialog()}
            />
          </SideNavSection>

          <Divider />

          {showRecentFiles && (
            <SideNavSection title={t($ => $.workspace.recent)} isHeaderHidden>
              <SideNavItem
                label={t($ => $.workspace.recent)}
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
                          label={t($ => $.workspace.sortRecent)}
                          tooltip={t($ => $.workspace.sort)}
                          variant="ghost"
                          size="sm"
                          icon={<Icon icon={ArrowsUpDownIcon} size="xsm" />}
                        />
                      )}>
                      <DropdownMenuItem
                        label={t($ => $.workspace.latest)}
                        endContent={
                          recentSortOrder === 'recent' ? (
                            <Icon icon={CheckIcon} size="xsm" />
                          ) : undefined
                        }
                        onClick={() => setRecentSortOrder('recent')}
                      />
                      <DropdownMenuItem
                        label={t($ => $.workspace.ascending)}
                        endContent={
                          recentSortOrder === 'name-asc' ? (
                            <Icon icon={CheckIcon} size="xsm" />
                          ) : undefined
                        }
                        onClick={() => setRecentSortOrder('name-asc')}
                      />
                      <DropdownMenuItem
                        label={t($ => $.workspace.descending)}
                        endContent={
                          recentSortOrder === 'name-desc' ? (
                            <Icon icon={CheckIcon} size="xsm" />
                          ) : undefined
                        }
                        onClick={() => setRecentSortOrder('name-desc')}
                      />
                    </DropdownMenu>
                    <IconButton
                      label={t($ => $.workspace.clearRecent)}
                      tooltip={t($ => $.workspace.clear)}
                      variant="ghost"
                      size="sm"
                      isDisabled={recentFiles.length === 0}
                      icon={<Icon icon={TrashIcon} size="xsm" />}
                      onClick={() => {
                        clearRecentFiles();
                        showToast({
                          body: t($ => $.settings.cleared),
                          uniqueID: 'clear-recent',
                        });
                      }}
                    />
                  </>
                }>
                {sortedRecentFiles.length === 0 ? (
                  <VStack padding={2}>
                    <Text type="supporting" color="secondary">
                      {t($ => $.workspace.emptyRecent)}</Text>
                  </VStack>
                ) : (
                  <VStack gap={0.5} style={{ paddingTop: 'var(--spacing-1)' }}>
                    {sortedRecentFiles.map(item => {
                      const root = workspaceForFile(workspaces, item.path)?.path ?? null;
                      const items = fileMenuItems({ ...item, kind: 'document' }, root, 'recent', handleOpenPath, showToast);
                      return (
                        <ContextMenu
                          key={item.path}
                          label={t($ => $.workspace.recentFile, { name: item.name })}
                          size="sm"
                          menuWidth="14rem"
                          style={{ maxHeight: '80dvh' }}
                          items={items}>
                          <Tooltip content={item.path} placement="end" touchTrigger="none">
                            <SideNavItem
                              className="mdkit-recent-file"
                              label={item.name}
                              icon={DocumentTextIcon}
                              size="sm"
                              isSelected={!!activeFilePath && normalizeFsPath(activeFilePath) === normalizeFsPath(item.path)}
                              onClick={() => void handleOpenPath(item.path)}
                              actions={<FileMenuButton name={item.name} items={items} />}
                            />
                          </Tooltip>
                        </ContextMenu>
                      );
                    })}
                  </VStack>
                )}
              </SideNavItem>
            </SideNavSection>
          )}

          <SideNavSection title={t($ => $.workspace.workspace)} isHeaderHidden>
            <SideNavItem
              label={t($ => $.workspace.workspace)}
              className="mdkit-nav-group-toggle"
              collapsible={{ defaultIsCollapsed: false }}
              actions={
                <>
                  <IconButton
                    label={t($ => $.settings.otherFiles)}
                    tooltip={showOtherFiles ? t($ => $.workspace.hideOthers) : t($ => $.settings.otherFiles)}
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
                        label={t($ => $.workspace.sortWorkspace)}
                        tooltip={t($ => $.workspace.sort)}
                        variant="ghost"
                        size="sm"
                        icon={<Icon icon={ArrowsUpDownIcon} size="xsm" />}
                      />
                    )}>
                    <DropdownMenuItem
                      label={t($ => $.workspace.added)}
                      endContent={
                        workspaceSortOrder === 'added' ? (
                          <Icon icon={CheckIcon} size="xsm" />
                        ) : undefined
                      }
                      onClick={() => setWorkspaceSortOrder('added')}
                    />
                    <DropdownMenuItem
                      label={t($ => $.workspace.ascending)}
                      endContent={
                        workspaceSortOrder === 'name-asc' ? (
                          <Icon icon={CheckIcon} size="xsm" />
                        ) : undefined
                      }
                      onClick={() => setWorkspaceSortOrder('name-asc')}
                    />
                    <DropdownMenuItem
                      label={t($ => $.workspace.descending)}
                      endContent={
                        workspaceSortOrder === 'name-desc' ? (
                          <Icon icon={CheckIcon} size="xsm" />
                        ) : undefined
                      }
                      onClick={() => setWorkspaceSortOrder('name-desc')}
                    />
                  </DropdownMenu>
                  <IconButton
                    label={t($ => $.workspace.addFolder)}
                    tooltip={t($ => $.workspace.addWorkspace)}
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
                    {t($ => $.workspace.emptyWorkspace)}</Text>
                  <Button
                    label={t($ => $.settings.addFolder)}
                    variant="secondary"
                    size="sm"
                    icon={<Icon icon={FolderOpenIcon} size="xsm" />}
                    onClick={() => void handleOpenFolderDialog()}
                  />
                </VStack>
              ) : (
                <VStack style={{ paddingTop: 'var(--spacing-1)' }}>
                  <RowContextMenu scope="tree" itemsFor={id => menus.get(id)}>
                    <TreeList
                      items={workspaceTreeItems}
                      density="compact"
                      variant={showTreeGuides ? 'lineGuides' : 'noGuides'}
                    />
                  </RowContextMenu>
                </VStack>
              )}
            </SideNavItem>
          </SideNavSection>
        </SideNav>
      </Activity>
    </>
  );
});
