import { useTranslation } from 'react-i18next';
import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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
import { fitTitleSearch } from '../lib/tabOverflow';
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

interface TitleBarProps {
  outlineButton: ReactNode;
  isSidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  sidebarTrigger: FloatingTriggerProps;
}

export const TitleBar = memo(function TitleBar({
  outlineButton, isSidebarCollapsed, onToggleSidebar, sidebarTrigger,
}: TitleBarProps) {
  const { t } = useTranslation();
  const themeModes = {
    system: { icon: ComputerDesktopIcon, label: t($ => $.settings.system), next: 'light' },
    light: { icon: SunIcon, label: t($ => $.common.light), next: 'dark' },
    dark: { icon: MoonIcon, label: t($ => $.common.dark), next: 'system' },
  } as const;

  const [isMaximized, setIsMaximized] = useState(false);
  const [isWindowFocused, setIsWindowFocused] = useState(true);

  const settings = useEditorStore((s) => s.settings);
  const setCommandPaletteOpen = useEditorStore((s) => s.setCommandPaletteOpen);
  const inEditor = useEditorStore((s) => s.activeView === 'editor');
  const updateReady = useUpdateStore((s) => s.phase === 'ready');
  const updateSettings = useEditorStore((s) => s.updateSettings);

  const inTauri = isTauriRuntime();
  const { integratedTitleBar } = settings;
  const hasTitleTabs = inEditor && integratedTitleBar;
  const shortcut = settings.shortcuts.palette;
  const searchLabel = t($ => $.common.commandSearch);
  const [searchFit, setSearchFit] = useState<{
    shortcut: string;
    label: string;
    layout: ReturnType<typeof fitTitleSearch>;
  } | null>(null);
  const searchLayout = searchFit?.shortcut === shortcut && searchFit.label === searchLabel ? searchFit.layout : undefined;
  const startRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLButtonElement>(null);
  const shortcutRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    if (isSidebarCollapsed) {
      setSearchFit(null);
      return;
    }
    // Measure the full button before fitting it within the sidebar and search width cap.
    // Keep these widths while resizing so hiding the keys cannot change the threshold.
    const sidebar = document.getElementById('mdkit-sidebar');
    const start = startRef.current;
    const search = searchRef.current;
    if (!sidebar || !start || !search) return;
    const keys = shortcutRef.current;
    const searchStyle = getComputedStyle(search);
    const gap = parseFloat(searchStyle.columnGap);
    const shortcutWidth = keys ? keys.getBoundingClientRect().width + gap : 0;
    const labelWidth = search.getBoundingClientRect().width - shortcutWidth;
    const measure = () => {
      // The sidebar slides offscreen at full width. Its right edge moves during the transition.
      const left = search.getBoundingClientRect().left - parseFloat(searchStyle.marginInlineStart);
      const available = sidebar.getBoundingClientRect().width - (left - start.getBoundingClientRect().left);
      const layout = fitTitleSearch(Math.min(available, parseFloat(searchStyle.maxWidth)), labelWidth, shortcutWidth);
      setSearchFit(prev => prev?.shortcut === shortcut && prev.label === searchLabel && prev.layout === layout
        ? prev : { shortcut, label: searchLabel, layout });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(sidebar);
    return () => observer.disconnect();
  }, [isSidebarCollapsed, shortcut, searchLabel]);

  useLayoutEffect(() => {
    if (isSidebarCollapsed || !searchLayout) return;
    // Keep the magnifier on the same path when the label and keys unmount.
    const search = searchRef.current;
    const content = search?.firstElementChild;
    const icon = content?.firstElementChild;
    if (!search || !content || !icon) return;
    const offset = (content.getBoundingClientRect().width - icon.getBoundingClientRect().width) / 2;
    search.style.setProperty('--mdkit-search-offset', `${offset}px`);
  }, [isSidebarCollapsed, searchLayout, shortcut, searchLabel]);

  const theme = themeModes[settings.colorMode] ?? themeModes.system;
  const nextTheme = themeModes[theme.next].label;
  const themeButton = (
    <IconButton
      label={t($ => $.common.themeMode, { label: theme.label, nextTheme })}
      tooltip={t($ => $.common.theme, { label: theme.label, nextTheme })}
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
      aria-label={t($ => $.common.titleBar)}
      gap={2}
      paddingInline={2}
      vAlign="center"
      className="mdkit-titlebar"
      data-window-focused={isWindowFocused ? 'true' : 'false'}
      onMouseDown={handleTitleBarMouseDown}>
      <HStack ref={startRef} gap={2} vAlign="center" className="mdkit-title-start">
        <img
          src="/icon.svg"
          alt="MD Kit"
          className="mdkit-titlebar-icon"
          draggable={false}
        />
        <HStack gap={1} vAlign="center" style={{ flex: '1 1 auto', minWidth: 0 }}>
          {themeButton}
          <IconButton
            id="mdkit-sidebar-toggle"
            size="sm"
            variant="ghost"
            label={isSidebarCollapsed ? t($ => $.common.showSidebar) : t($ => $.common.hideSidebar)}
            tooltip={isSidebarCollapsed ? t($ => $.common.showSidebar) : t($ => $.common.hideSidebar)}
            aria-expanded={!isSidebarCollapsed}
            aria-controls="mdkit-sidebar"
            icon={<SidebarToggleIcon isOpen={!isSidebarCollapsed} />}
            onClick={onToggleSidebar}
          />
          {isSidebarCollapsed && (
            <IconButton
              {...sidebarTrigger}
              size="sm"
              variant="ghost"
              label={updateReady ? t($ => $.common.sidebarUpdate) : t($ => $.common.openSidebar)}
              tooltip={updateReady ? t($ => $.common.updateReady) : t($ => $.common.openSidebar)}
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
            label={searchLabel}
            isIconOnly={isSidebarCollapsed}
            className={isSidebarCollapsed ? 'mdkit-titlebar-search-icon' : 'mdkit-titlebar-search'}
            style={!isSidebarCollapsed && !searchLayout ? { flex: 'none', minWidth: 'max-content' } : undefined}
            endContent={!isSidebarCollapsed && (!searchLayout || searchLayout === 'full') && shortcut
              ? <Kbd ref={shortcutRef} keys={shortcut} /> : undefined}
            tooltip={withShortcut(searchLabel, shortcut)}
            variant="ghost"
            size="sm"
            icon={<Icon icon={MagnifyingGlassIcon} size="sm" />}
            onClick={() => setCommandPaletteOpen(true)}
          >
            {searchLayout === 'short' ? t($ => $.common.search) : undefined}
          </Button>
        </HStack>
      </HStack>
      {hasTitleTabs && <EditorTabs />}
      <HStack gap={1.5} vAlign="center" className="mdkit-title-actions">
        {outlineButton && <ViewModeSwitch compact={integratedTitleBar} />}
        {outlineButton}
        {inTauri && (
          <>
            <Divider orientation="vertical" />
            <IconButton
              label={t($ => $.common.minimize)}
              tooltip={t($ => $.common.minimize)}
              variant="ghost"
              size="sm"
              icon={<Icon icon={MinusIcon} size="sm" />}
              onClick={() => void windowMinimize()}
            />
            <IconButton
              label={isMaximized ? t($ => $.common.restoreWindow) : t($ => $.common.maximize)}
              tooltip={isMaximized ? t($ => $.common.restore) : t($ => $.common.maximize)}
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
              label={t($ => $.common.closeWindow)}
              tooltip={t($ => $.dialogs.close)}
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
