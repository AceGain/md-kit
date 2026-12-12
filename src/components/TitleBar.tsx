import { Fragment, useEffect, useState } from 'react';
import { TopNav } from '@astryxdesign/core/TopNav';
import { SideNavCollapseButton } from '@astryxdesign/core/SideNav';
import { DropdownMenu, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Divider } from '@astryxdesign/core/Divider';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Icon } from '@astryxdesign/core/Icon';
import { Text } from '@astryxdesign/core/Text';
import { HStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { useToast } from '@astryxdesign/core/Toast';
import {
  MagnifyingGlassIcon,
  CodeBracketIcon,
  EyeIcon,
  ListBulletIcon,
  SunIcon,
  MoonIcon,
  MinusIcon,
  StopIcon,
  Square2StackIcon,
  XMarkIcon,
  ArrowDownTrayIcon,
} from '@heroicons/react/24/outline';
import { PanelLeft } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import {
  isTauriRuntime,
  subscribeWindowFocus,
  subscribeWindowMaximized,
  windowClose,
  windowMinimize,
  windowStartDragging,
  windowToggleMaximize,
} from '../lib/tauri';

const NON_DRAG_SELECTOR =
  'button, a, input, textarea, select, [role="button"], [role="menuitem"], [role="menu"], [contenteditable="true"], [data-no-drag="true"]';

interface TitleBarProps {
  isDark: boolean;
}

export function TitleBar({ isDark }: TitleBarProps) {
  const showToast = useToast();
  const [isMaximized, setIsMaximized] = useState(false);
  const [isWindowFocused, setIsWindowFocused] = useState(true);

  const tabs = useEditorStore((s) => s.tabs);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const viewMode = useEditorStore((s) => s.viewMode);
  const settings = useEditorStore((s) => s.settings);
  const createNewTab = useEditorStore((s) => s.createNewTab);
  const openFileViaDialog = useEditorStore((s) => s.openFileViaDialog);
  const openWorkspaceFolder = useEditorStore((s) => s.openWorkspaceFolder);
  const saveActiveFile = useEditorStore((s) => s.saveActiveFile);
  const closeTab = useEditorStore((s) => s.closeTab);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const setActiveView = useEditorStore((s) => s.setActiveView);
  const setSearchOpen = useEditorStore((s) => s.setSearchOpen);
  const setCommandPaletteOpen = useEditorStore((s) => s.setCommandPaletteOpen);
  const isSidebarCollapsed = useEditorStore((s) => s.isSidebarCollapsed);
  const setSidebarCollapsed = useEditorStore((s) => s.setSidebarCollapsed);
  const updateSettings = useEditorStore((s) => s.updateSettings);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;
  const isDirty = activeTab ? activeTab.content !== activeTab.savedContent : false;
  const inTauri = isTauriRuntime();

  useEffect(() => {
    if (!inTauri) return;
    const unsubMaximized = subscribeWindowMaximized(setIsMaximized);
    const unsubFocus = subscribeWindowFocus(setIsWindowFocused);
    return () => {
      unsubMaximized();
      unsubFocus();
    };
  }, [inTauri]);

  const handleOpenFile = async () => {
    try {
      const opened = await openFileViaDialog();
      if (opened) {
        showToast({ body: `已打开 ${opened}`, uniqueID: 'open-file' });
      }
    } catch (err) {
      showToast({
        body: `打开文件失败：${err instanceof Error ? err.message : String(err)}`,
        type: 'error',
      });
    }
  };

  const handleOpenFolder = async () => {
    try {
      const folder = await openWorkspaceFolder();
      if (folder) {
        showToast({ body: `已打开文件夹 ${folder}`, uniqueID: 'open-folder' });
      }
    } catch (err) {
      showToast({
        body: `打开文件夹失败：${err instanceof Error ? err.message : String(err)}`,
        type: 'error',
      });
    }
  };

  const handleSave = async (saveAs = false) => {
    try {
      const saved = await saveActiveFile(saveAs);
      if (saved) {
        showToast({ body: `已保存到 ${saved}`, uniqueID: 'save-file' });
      } else if (!inTauri) {
        showToast({
          body: '浏览器预览模式无法写入磁盘，请通过 pnpm tauri dev 启动桌面端',
          uniqueID: 'save-browser',
        });
      }
    } catch (err) {
      showToast({
        body: `保存失败：${err instanceof Error ? err.message : String(err)}`,
        type: 'error',
      });
    }
  };

  const handleToggleTheme = () => {
    updateSettings({ colorMode: isDark ? 'light' : 'dark' });
  };

  const menus: {
    label: string;
    groups: { label: string; shortcut?: string; onClick: () => void }[][];
  }[] = [
    {
      label: '文件',
      groups: [
        [
          { label: '新建文档', shortcut: 'Ctrl+N', onClick: createNewTab },
          { label: '打开文件…', shortcut: 'Ctrl+O', onClick: handleOpenFile },
          { label: '打开文件夹…', shortcut: 'Ctrl+Shift+O', onClick: handleOpenFolder },
        ],
        [
          { label: '保存', shortcut: 'Ctrl+S', onClick: () => void handleSave(false) },
          { label: '另存为…', shortcut: 'Ctrl+Shift+S', onClick: () => void handleSave(true) },
        ],
        [
          {
            label: '关闭当前标签',
            shortcut: 'Ctrl+W',
            onClick: () => {
              if (activeTabId) closeTab(activeTabId);
            },
          },
        ],
      ],
    },
    {
      label: '视图',
      groups: [
        [
          {
            label: viewMode === 'wysiwyg' ? '切换为源码模式' : '切换为所见即所得模式',
            shortcut: 'Ctrl+/',
            onClick: () => setViewMode(viewMode === 'wysiwyg' ? 'source' : 'wysiwyg'),
          },
          {
            label: settings.showOutline ? '隐藏右侧大纲' : '显示右侧大纲',
            onClick: () => updateSettings({ showOutline: !settings.showOutline }),
          },
          {
            label: settings.showFrontmatter ? '隐藏 YAML 属性栏' : '显示 YAML 属性栏',
            onClick: () =>
              updateSettings({ showFrontmatter: !settings.showFrontmatter }),
          },
        ],
        [
          {
            label: '命令面板',
            shortcut: 'Ctrl+K',
            onClick: () => setCommandPaletteOpen(true),
          },
          {
            label: '全文搜索',
            shortcut: 'Ctrl+Shift+F',
            onClick: () => setSearchOpen(true),
          },
        ],
        [
          {
            label: isDark ? '切换为浅色主题' : '切换为深色主题',
            onClick: handleToggleTheme,
          },
        ],
      ],
    },
    {
      label: '设置',
      groups: [
        [
          {
            label: '偏好设置',
            shortcut: 'Ctrl+,',
            onClick: () => setActiveView('settings'),
          },
          {
            label: '返回编辑器',
            onClick: () => setActiveView('editor'),
          },
        ],
      ],
    },
  ];

  const handleTitleBarMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    if (!inTauri || e.button !== 0 || e.buttons !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(NON_DRAG_SELECTOR)) return;

    e.preventDefault();
    if (e.detail === 2) {
      void windowToggleMaximize().then(setIsMaximized).catch(() => {});
      return;
    }
    void windowStartDragging().catch(() => {});
  };

  const handleTitleBarContextMenu = (e: React.MouseEvent<HTMLElement>) => {
    if (!inTauri) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(NON_DRAG_SELECTOR)) return;
    e.preventDefault();
  };

  return (
    <TopNav
      label="md-kit 顶部标题栏"
      className="mdkit-titlebar"
      data-window-focused={isWindowFocused ? 'true' : 'false'}
      onMouseDown={handleTitleBarMouseDown}
      onContextMenu={handleTitleBarContextMenu}
      startContent={
        <HStack gap={2} vAlign="center">
          <img
            src="/icon.svg"
            alt="md-kit"
            className="mdkit-titlebar-icon"
            draggable={false}
          />
          <HStack gap={1} vAlign="center">
            {menus.map((menu) => (
              <DropdownMenu
                key={menu.label}
                button={{ label: menu.label, variant: 'ghost', size: 'sm' }}
                hasChevron={false}
                menuWidth={240}>
                {menu.groups.map((group, gi) => (
                  <Fragment key={gi}>
                    {gi > 0 && <Divider />}
                    {group.map((item) => (
                      <DropdownMenuItem
                        key={item.label}
                        label={item.label}
                        onClick={item.onClick}
                        endContent={
                          item.shortcut ? <Kbd keys={item.shortcut} /> : undefined
                        }
                      />
                    ))}
                  </Fragment>
                ))}
              </DropdownMenu>
            ))}
            <SideNavCollapseButton
              size="sm"
              label={isSidebarCollapsed ? '展开左侧菜单栏' : '收起左侧菜单栏'}
              collapsible={{
                isCollapsed: isSidebarCollapsed,
                onCollapsedChange: setSidebarCollapsed,
              }}>
              <PanelLeft size={16} strokeWidth={1.75} aria-hidden="true" />
            </SideNavCollapseButton>
          </HStack>
        </HStack>
      }
      centerContent={
        activeTab ? (
          <HStack gap={1.5} vAlign="center">
            <Text type="supporting" color="secondary" maxLines={1}>
              {activeTab.title}
            </Text>
            {isDirty && <StatusDot variant="accent" label="未保存" />}
          </HStack>
        ) : undefined
      }
      endContent={
        <HStack gap={1} vAlign="center">
          <Button
            label="命令 / 搜索"
            variant="ghost"
            size="sm"
            icon={<Icon icon={MagnifyingGlassIcon} size="xsm" />}
            endContent={<Kbd keys="Ctrl+K" />}
            onClick={() => setCommandPaletteOpen(true)}
          />
          <Button
            label={viewMode === 'wysiwyg' ? '源码' : '预览'}
            variant="secondary"
            size="sm"
            icon={
              <Icon
                icon={viewMode === 'wysiwyg' ? CodeBracketIcon : EyeIcon}
                size="xsm"
              />
            }
            onClick={() =>
              setViewMode(viewMode === 'wysiwyg' ? 'source' : 'wysiwyg')
            }
          />
          <IconButton
            label="保存当前文档"
            tooltip="保存 (Ctrl+S)"
            variant="ghost"
            size="sm"
            icon={<Icon icon={ArrowDownTrayIcon} size="sm" />}
            onClick={() => void handleSave(false)}
          />
          <IconButton
            label={settings.showOutline ? '隐藏大纲' : '显示大纲'}
            tooltip={settings.showOutline ? '隐藏右侧大纲' : '显示右侧大纲'}
            variant={settings.showOutline ? 'secondary' : 'ghost'}
            size="sm"
            icon={<Icon icon={ListBulletIcon} size="sm" />}
            onClick={() =>
              updateSettings({ showOutline: !settings.showOutline })
            }
          />
          <IconButton
            label={isDark ? '切换浅色模式' : '切换深色模式'}
            tooltip={isDark ? '切换浅色模式' : '切换深色模式'}
            variant="ghost"
            size="sm"
            icon={<Icon icon={isDark ? SunIcon : MoonIcon} size="sm" />}
            onClick={handleToggleTheme}
          />

          {inTauri && (
            <>
              <Divider orientation="vertical" />
              <IconButton
                label="最小化"
                tooltip="最小化"
                variant="ghost"
                size="sm"
                icon={<Icon icon={MinusIcon} size="xsm" />}
                onClick={() => void windowMinimize()}
              />
              <IconButton
                label={isMaximized ? '还原窗口' : '最大化'}
                tooltip={isMaximized ? '还原' : '最大化'}
                variant="ghost"
                size="sm"
                icon={
                  <Icon
                    icon={isMaximized ? Square2StackIcon : StopIcon}
                    size="xsm"
                  />
                }
                onClick={() =>
                  void windowToggleMaximize().then(setIsMaximized).catch(() => {})
                }
              />
              <IconButton
                className="mdkit-window-close"
                label="关闭窗口"
                tooltip="关闭"
                variant="ghost"
                size="sm"
                icon={<Icon icon={XMarkIcon} size="xsm" />}
                onClick={() => void windowClose()}
              />
            </>
          )}
        </HStack>
      }
    />
  );
}
