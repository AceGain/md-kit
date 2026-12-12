import { Fragment, memo, useEffect, useId, useState } from 'react';
import { TopNav } from '@astryxdesign/core/TopNav';
import { DropdownMenu, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Divider } from '@astryxdesign/core/Divider';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Stack';
import { useToast } from '@astryxdesign/core/Toast';
import {
  MagnifyingGlassIcon,
  CodeBracketIcon,
  EyeIcon,
  ViewColumnsIcon,
  SunIcon,
  MoonIcon,
  ComputerDesktopIcon,
  MinusIcon,
  StopIcon,
  Square2StackIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { useEditorStore } from '../store/useEditorStore';
import type { EditorViewMode } from '../types/editor';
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

function PanelToggleIcon({
  side,
  isOpen,
}: {
  side: 'left' | 'right';
  isOpen: boolean;
}) {
  const clipId = useId();
  const dividerX = side === 'left' ? 5.75 : 10.25;
  const clipX = side === 'left' ? 1.75 : 10.25;
  const clipWidth = 4;

  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      style={{ display: 'block' }}>
      {isOpen && (
        <defs>
          <clipPath id={clipId}>
            <rect x={clipX} y="2.25" width={clipWidth} height="11.5" rx="1.25" />
          </clipPath>
        </defs>
      )}
      {isOpen && (
        <g
          clipPath={`url(#${clipId})`}
          stroke="currentColor"
          strokeWidth="1.15"
          strokeLinecap="round">
          <line x1={clipX - 1} y1="1.5" x2={clipX + clipWidth + 1} y2="4.5" />
          <line x1={clipX - 1} y1="4.5" x2={clipX + clipWidth + 1} y2="7.5" />
          <line x1={clipX - 1} y1="7.5" x2={clipX + clipWidth + 1} y2="10.5" />
          <line x1={clipX - 1} y1="10.5" x2={clipX + clipWidth + 1} y2="13.5" />
        </g>
      )}
      <rect
        x="1.75"
        y="2.25"
        width="12.5"
        height="11.5"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <line
        x1={dividerX}
        y1="2.25"
        x2={dividerX}
        y2="13.75"
        stroke="currentColor"
        strokeWidth="1.25"
      />
    </svg>
  );
}

export const TitleBar = memo(function TitleBar() {
  const showToast = useToast();
  const [isMaximized, setIsMaximized] = useState(false);
  const [isWindowFocused, setIsWindowFocused] = useState(true);

  const activeTabId = useEditorStore((s) => s.activeTabId);
  const viewMode = useEditorStore((s) => s.viewMode);
  const settings = useEditorStore((s) => s.settings);
  const createNewTab = useEditorStore((s) => s.createNewTab);
  const openFileViaDialog = useEditorStore((s) => s.openFileViaDialog);
  const openWorkspaceFolder = useEditorStore((s) => s.openWorkspaceFolder);
  const saveActiveFile = useEditorStore((s) => s.saveActiveFile);
  const requestCloseTab = useEditorStore((s) => s.requestCloseTab);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const setActiveView = useEditorStore((s) => s.setActiveView);
  const setSearchOpen = useEditorStore((s) => s.setSearchOpen);
  const setCommandPaletteOpen = useEditorStore((s) => s.setCommandPaletteOpen);
  const isSidebarCollapsed = useEditorStore((s) => s.isSidebarCollapsed);
  const setSidebarCollapsed = useEditorStore((s) => s.setSidebarCollapsed);
  const updateSettings = useEditorStore((s) => s.updateSettings);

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
              if (activeTabId) requestCloseTab(activeTabId);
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
            label: '所见即所得预览',
            shortcut: 'Ctrl+/',
            onClick: () => setViewMode('wysiwyg'),
          },
          {
            label: '分屏同时预览',
            onClick: () => setViewMode('split'),
          },
          {
            label: '纯源码模式',
            onClick: () => setViewMode('source'),
          },
        ],
        [
          {
            label: settings.showOutline ? '隐藏右侧大纲' : '显示右侧大纲',
            onClick: () => updateSettings({ showOutline: !settings.showOutline }),
          },
          {
            label: settings.showFrontmatter ? '隐藏 YAML 属性栏' : '显示 YAML 属性栏',
            onClick: () =>
              updateSettings({ showFrontmatter: !settings.showFrontmatter }),
          },
          {
            label: settings.showSourceLineNumbers ? '隐藏源码行号' : '显示源码行号',
            onClick: () =>
              updateSettings({
                showSourceLineNumbers: !settings.showSourceLineNumbers,
              }),
          },
          {
            label: settings.splitScrollSync ? '关闭分屏同步滚动' : '开启分屏同步滚动',
            onClick: () =>
              updateSettings({ splitScrollSync: !settings.splitScrollSync }),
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
            label: '跟随系统主题',
            onClick: () => updateSettings({ colorMode: 'system' }),
          },
          {
            label: '浅色主题',
            onClick: () => updateSettings({ colorMode: 'light' }),
          },
          {
            label: '深色主题',
            onClick: () => updateSettings({ colorMode: 'dark' }),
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
            <HStack gap={1} vAlign="center" className="mdkit-titlebar-menus">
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
            </HStack>
            <IconButton
              size="sm"
              variant="ghost"
              label={isSidebarCollapsed ? '显示左侧菜单栏' : '隐藏左侧菜单栏'}
              tooltip={isSidebarCollapsed ? '显示左侧菜单栏' : '隐藏左侧菜单栏'}
              aria-pressed={!isSidebarCollapsed}
              icon={<PanelToggleIcon side="left" isOpen={!isSidebarCollapsed} />}
              onClick={() => setSidebarCollapsed(!isSidebarCollapsed)}
            />
            <Button
              className="mdkit-titlebar-search"
              label="命令 / 搜索"
              variant="ghost"
              size="sm"
              icon={<Icon icon={MagnifyingGlassIcon} size="xsm" />}
              endContent={<Kbd keys="Ctrl+K" />}
              onClick={() => setCommandPaletteOpen(true)}
            />
          </HStack>
        </HStack>
      }
      endContent={
        <HStack gap={1.5} vAlign="center">
          <HStack
            gap={0}
            vAlign="center"
            role="group"
            aria-label="编辑视图模式"
            className="mdkit-view-mode-group">
            {(
              [
                {
                  value: 'wysiwyg',
                  label: '预览',
                  tooltip: '所见即所得预览',
                  icon: EyeIcon,
                },
                {
                  value: 'split',
                  label: '分屏',
                  tooltip: '分屏同时预览',
                  icon: ViewColumnsIcon,
                },
                {
                  value: 'source',
                  label: '源码',
                  tooltip: '纯源码模式',
                  icon: CodeBracketIcon,
                },
              ] as {
                value: EditorViewMode;
                label: string;
                tooltip: string;
                icon: typeof EyeIcon;
              }[]
            ).map((mode) => {
              const isActive = viewMode === mode.value;
              return (
                <Button
                  key={mode.value}
                  className={
                    isActive
                      ? 'mdkit-view-mode-btn is-active'
                      : 'mdkit-view-mode-btn'
                  }
                  label={mode.label}
                  tooltip={mode.tooltip}
                  variant={isActive ? 'secondary' : 'ghost'}
                  size="sm"
                  aria-pressed={isActive}
                  icon={<Icon icon={mode.icon} size="xsm" />}
                  onClick={() => setViewMode(mode.value)}
                />
              );
            })}
          </HStack>
          <IconButton
            label={settings.showOutline ? '隐藏右侧大纲' : '显示右侧大纲'}
            tooltip={settings.showOutline ? '隐藏右侧大纲' : '显示右侧大纲'}
            variant="ghost"
            size="sm"
            aria-pressed={settings.showOutline}
            icon={<PanelToggleIcon side="right" isOpen={settings.showOutline} />}
            onClick={() =>
              updateSettings({ showOutline: !settings.showOutline })
            }
          />
          <IconButton
            label={
              settings.colorMode === 'system'
                ? '主题模式：跟随系统，点击切换浅色'
                : settings.colorMode === 'light'
                  ? '主题模式：浅色，点击切换深色'
                  : '主题模式：深色，点击跟随系统'
            }
            tooltip={
              settings.colorMode === 'system'
                ? '主题：跟随系统（点击切换浅色）'
                : settings.colorMode === 'light'
                  ? '主题：浅色（点击切换深色）'
                  : '主题：深色（点击跟随系统）'
            }
            variant="ghost"
            size="sm"
            icon={
              <Icon
                icon={
                  settings.colorMode === 'system'
                    ? ComputerDesktopIcon
                    : settings.colorMode === 'light'
                      ? SunIcon
                      : MoonIcon
                }
                size="sm"
              />
            }
            onClick={() => {
              const nextMode =
                settings.colorMode === 'system'
                  ? 'light'
                  : settings.colorMode === 'light'
                    ? 'dark'
                    : 'system';
              updateSettings({ colorMode: nextMode });
            }}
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
});
