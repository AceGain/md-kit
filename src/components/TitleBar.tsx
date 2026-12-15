import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Divider } from '@astryxdesign/core/Divider';
import { Button } from '@astryxdesign/core/Button';
import { Kbd } from '@astryxdesign/core/Kbd';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Stack';
import {
  MagnifyingGlassIcon,
  Bars3Icon,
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
import { withShortcut } from '../lib/shortcuts';
import { shouldCompactSearch } from '../lib/tabOverflow';
import type { FloatingTriggerProps } from '../lib/useFloatingSidebar';
import { EditorTabs } from './EditorTabs';
import { ViewModeSwitch } from './ViewModeSwitch';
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

function SidebarToggleIcon({ isOpen }: { isOpen: boolean }) {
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
    </svg>
  );
}

const themeModes = {
  system: { icon: ComputerDesktopIcon, label: '跟随系统', next: 'light' },
  light: { icon: SunIcon, label: '浅色', next: 'dark' },
  dark: { icon: MoonIcon, label: '深色', next: 'system' },
} as const;

interface TitleBarProps {
  sidebarStyle?: CSSProperties;
  outlineButton: ReactNode;
  sidebarTrigger: FloatingTriggerProps;
}

export const TitleBar = memo(function TitleBar({
  sidebarStyle, outlineButton, sidebarTrigger,
}: TitleBarProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  const [isWindowFocused, setIsWindowFocused] = useState(true);

  const settings = useEditorStore((s) => s.settings);
  const setCommandPaletteOpen = useEditorStore((s) => s.setCommandPaletteOpen);
  const inEditor = useEditorStore((s) => s.activeView === 'editor');
  const isSidebarCollapsed = useEditorStore((s) => s.isSidebarCollapsed);
  const updateReady = useUpdateStore((s) => s.phase === 'ready');
  const setSidebarCollapsed = useEditorStore((s) => s.setSidebarCollapsed);
  const updateSettings = useEditorStore((s) => s.updateSettings);

  const inTauri = isTauriRuntime();
  const { integratedTitleBar } = settings;
  const hasTitleTabs = inEditor && integratedTitleBar;
  const reserveSidebar = Boolean(sidebarStyle);
  const [tabsWidth, setTabsWidth] = useState(0);
  const [compactSearch, setCompactSearch] = useState(false);
  const startRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLButtonElement>(null);
  const actionsRef = useRef<HTMLElement>(null);
  const fullSearchWidth = useRef(0);

  useLayoutEffect(() => {
    if (!hasTitleTabs) {
      setCompactSearch(false);
      return;
    }
    const start = startRef.current!;
    const search = searchRef.current!;
    const actions = actionsRef.current!;
    const bar = start.parentElement!;
    const measure = () => {
      const button = search.getBoundingClientRect();
      // Compare against the expanded size so switching to the icon cannot cause a resize loop.
      if (!compactSearch) fullSearchWidth.current = button.width;
      const gap = parseFloat(getComputedStyle(bar).columnGap);
      const available = actions.getBoundingClientRect().left - button.left - 2 * gap - tabsWidth;
      const reserved = reserveSidebar ? start.getBoundingClientRect().right - button.left : null;
      setCompactSearch(shouldCompactSearch(fullSearchWidth.current, available, reserved));
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of [bar, start, search, actions]) observer.observe(element);
    return () => observer.disconnect();
  }, [hasTitleTabs, compactSearch, tabsWidth, reserveSidebar]);

  const theme = themeModes[settings.colorMode] ?? themeModes.system;
  const nextTheme = themeModes[theme.next].label;
  const themeButton = (
    <IconButton
      label={`主题模式：${theme.label}，点击切换${nextTheme}`}
      tooltip={`主题：${theme.label}（点击切换${nextTheme}）`}
      variant="ghost"
      size="sm"
      icon={<Icon icon={theme.icon} size="sm" />}
      onClick={() => updateSettings({ colorMode: theme.next })}
    />
  );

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
    if (!target || !e.currentTarget.contains(target) || target.closest(NON_DRAG_SELECTOR)) return;

    e.preventDefault();
    if (e.detail === 2) {
      void windowToggleMaximize().then(setIsMaximized).catch(() => {});
      return;
    }
    void windowStartDragging().catch(() => {});
  };

  return (
    <HStack
      role="group"
      aria-label="MD Kit 顶部标题栏"
      gap={2}
      paddingInline={2}
      vAlign="center"
      className="mdkit-titlebar"
      data-window-focused={isWindowFocused ? 'true' : 'false'}
      onMouseDown={handleTitleBarMouseDown}>
      <HStack ref={startRef} gap={2} vAlign="center" className="mdkit-title-start"
        style={{ ...sidebarStyle, flexShrink: 0 }}>
        <img
          src="/icon.svg"
          alt="MD Kit"
          className="mdkit-titlebar-icon"
          draggable={false}
        />
        <HStack gap={1} vAlign="center" style={{ flexShrink: 0 }}>
          {themeButton}
          <IconButton
            id="mdkit-sidebar-toggle"
            size="sm"
            variant="ghost"
            label={isSidebarCollapsed ? '显示左侧菜单栏' : '隐藏左侧菜单栏'}
            tooltip={isSidebarCollapsed ? '显示左侧菜单栏' : '隐藏左侧菜单栏'}
            aria-expanded={!isSidebarCollapsed}
            aria-controls="mdkit-sidebar"
            icon={<SidebarToggleIcon isOpen={!isSidebarCollapsed} />}
            onClick={() => setSidebarCollapsed(!isSidebarCollapsed)}
          />
          {isSidebarCollapsed && (
            <IconButton
              {...sidebarTrigger}
              size="sm"
              variant="ghost"
              label={updateReady ? '打开侧栏菜单，更新已就绪' : '打开侧栏菜单'}
              tooltip={updateReady ? '更新已就绪' : '打开侧栏菜单'}
              aria-controls="mdkit-sidebar"
              icon={updateReady ? (
                <svg width="1em" height="1em" viewBox="0 0 24 24" aria-hidden="true">
                  <Bars3Icon width="24" height="24" />
                  <circle cx="20" cy="4" r="4" fill="var(--color-accent)" stroke="var(--color-background-body)" strokeWidth="2" />
                </svg>
              ) : <Icon icon={Bars3Icon} size="sm" />}
            />
          )}
          <Button
            ref={searchRef}
            label="命令 / 搜索"
            isIconOnly={compactSearch}
            className={compactSearch ? undefined : 'mdkit-titlebar-search'}
            endContent={!compactSearch && settings.shortcuts.palette
              ? <Kbd keys={settings.shortcuts.palette} /> : undefined}
            tooltip={withShortcut('命令 / 搜索', settings.shortcuts.palette)}
            variant="ghost"
            size="sm"
            icon={<Icon icon={MagnifyingGlassIcon} size="sm" />}
            onClick={() => setCommandPaletteOpen(true)}
          />
        </HStack>
      </HStack>
      {hasTitleTabs && <EditorTabs onNaturalWidth={reserveSidebar ? undefined : setTabsWidth} />}
      <HStack ref={actionsRef} gap={1.5} vAlign="center" className="mdkit-title-actions">
        {outlineButton && <ViewModeSwitch compact={integratedTitleBar} />}
        {outlineButton}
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
    </HStack>
  );
});
