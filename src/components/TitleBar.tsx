import { memo, useEffect, useState } from 'react';
import { TopNav } from '@astryxdesign/core/TopNav';
import { Divider } from '@astryxdesign/core/Divider';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Stack';
import {
  MagnifyingGlassIcon,
  Bars3Icon,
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
import { useUpdateStore } from '../store/useUpdateStore';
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
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: 'block' }}>
      <g transform={side === 'right' ? 'translate(24 0) scale(-1 1)' : undefined}>
        {isOpen && (
          <path
            d="M8.25 3.75H4.5A2.25 2.25 0 0 0 2.25 6v12a2.25 2.25 0 0 0 2.25 2.25h3.75Z"
            fill="currentColor"
            fillOpacity={0.35}
            stroke="none"
          />
        )}
        <rect x="2.25" y="3.75" width="19.5" height="16.5" rx="2.25" />
        <path d="M8.25 3.75v16.5" />
      </g>
    </svg>
  );
}

interface TitleBarProps {
  isSidebarFloating: boolean;
  onSidebarEnter: () => void;
  onSidebarLeave: () => void;
  onSidebarClick: () => void;
}

export const TitleBar = memo(function TitleBar({
  isSidebarFloating, onSidebarEnter, onSidebarLeave, onSidebarClick,
}: TitleBarProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  const [isWindowFocused, setIsWindowFocused] = useState(true);

  const viewMode = useEditorStore((s) => s.viewMode);
  const settings = useEditorStore((s) => s.settings);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const setCommandPaletteOpen = useEditorStore((s) => s.setCommandPaletteOpen);
  const isSidebarCollapsed = useEditorStore((s) => s.isSidebarCollapsed);
  const updateReady = useUpdateStore((s) => s.phase === 'ready');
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

  return (
    <TopNav
      label="MD Kit 顶部标题栏"
      className="mdkit-titlebar"
      data-window-focused={isWindowFocused ? 'true' : 'false'}
      onMouseDown={handleTitleBarMouseDown}
      startContent={
        <HStack gap={2} vAlign="center">
          <img
            src="/icon.svg"
            alt="MD Kit"
            className="mdkit-titlebar-icon"
            draggable={false}
          />
          <HStack gap={1} vAlign="center">
            <IconButton
              id="mdkit-sidebar-toggle"
              size="sm"
              variant="ghost"
              label={isSidebarCollapsed ? '显示左侧菜单栏' : '隐藏左侧菜单栏'}
              tooltip={isSidebarCollapsed ? '显示左侧菜单栏' : '隐藏左侧菜单栏'}
              aria-expanded={!isSidebarCollapsed}
              aria-controls="mdkit-sidebar"
              icon={<PanelToggleIcon side="left" isOpen={!isSidebarCollapsed} />}
              onClick={() => setSidebarCollapsed(!isSidebarCollapsed)}
            />
            {isSidebarCollapsed && (
              <IconButton
                id="mdkit-sidebar-trigger"
                size="sm"
                variant="ghost"
                label={updateReady ? '打开侧栏菜单，更新已就绪' : '打开侧栏菜单'}
                tooltip={updateReady ? '更新已就绪' : '打开侧栏菜单'}
                aria-expanded={isSidebarFloating}
                aria-controls="mdkit-sidebar"
                icon={updateReady ? (
                  <svg width="1em" height="1em" viewBox="0 0 24 24" aria-hidden="true">
                    <Bars3Icon width="24" height="24" />
                    <circle cx="20" cy="4" r="4" fill="var(--color-accent)" stroke="var(--color-background-body)" strokeWidth="2" />
                  </svg>
                ) : <Icon icon={Bars3Icon} size="sm" />}
                onPointerEnter={(event) => { if (event.pointerType === 'mouse') onSidebarEnter(); }}
                onPointerLeave={onSidebarLeave}
                onClick={onSidebarClick}
              />
            )}
            <Button
              className="mdkit-titlebar-search"
              label="命令 / 搜索"
              variant="ghost"
              size="sm"
              icon={<Icon icon={MagnifyingGlassIcon} size="sm" />}
              endContent={settings.shortcuts.palette ? <Kbd keys={settings.shortcuts.palette} /> : undefined}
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
                  icon={<Icon icon={mode.icon} size="sm" />}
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
                icon={<Icon icon={MinusIcon} size="sm" />}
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
                    size="sm"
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
                icon={<Icon icon={XMarkIcon} size="sm" />}
                onClick={() => void windowClose()}
              />
            </>
          )}
        </HStack>
      }
    />
  );
});
