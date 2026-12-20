import { useTranslation } from 'react-i18next';
import { memo, useLayoutEffect, useRef, useState } from 'react';
import { TabList, Tab } from '@astryxdesign/core/TabList';
import { HStack, StackItem } from '@astryxdesign/core/Stack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { Text } from '@astryxdesign/core/Text';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import type { ContextMenuOption } from '@astryxdesign/core/ContextMenu';
import { useToast } from '@astryxdesign/core/Toast';
import {
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  DocumentArrowDownIcon,
  DocumentTextIcon,
  PencilIcon,
  PlusIcon,
  Square2StackIcon,
  XCircleIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { selectTabLabels, useEditorStore } from '../store/useEditorStore';
import { withShortcut } from '../lib/shortcuts';
import { getFileNameFromPath } from '../lib/tauri';
import { fitTabs } from '../lib/tabOverflow';
import { workspaceForFile } from '../lib/workspaceFiles';
import { locationItems } from './FileMenus';
import { RowContextMenu } from './RowContextMenu';
import { TabSwitcher } from './TabSwitcher';

export const EditorTabs = memo(function EditorTabs() {
  const { t } = useTranslation();
  const tabs = useEditorStore(selectTabLabels);
  const openingPath = useEditorStore((s) => !s.tabs.length && s.openingFile?.path);
  const showToast = useToast();
  const shortcuts = useEditorStore((s) => s.settings.shortcuts);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const selectTab = useEditorStore((s) => s.selectTab);
  const requestCloseTab = useEditorStore((s) => s.requestCloseTab);
  const createNewTab = useEditorStore((s) => s.createNewTab);
  const rowRef = useRef<HTMLElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const recent = useEditorStore((s) => s.recentTabIds);
  const [layout, setLayout] = useState<ReturnType<typeof fitTabs>>({ hidden: new Set(), titleLimit: null });

  function tabMenu(id: string): ContextMenuOption[] {
    const index = tabs.findIndex(tab => tab.id === id);
    const tab = tabs[index];
    if (!tab) return [];
    const save = async (saveAs: boolean) => {
      try {
        const saved = await useEditorStore.getState().saveTabById(id, saveAs);
        if (saved) showToast({ body: t($ => $.dialogs.savedTo, { saved }), uniqueID: 'save-tab' });
      } catch (err) {
        showToast({ body: t($ => $.common.saveFailed, { error: String(err) }), type: 'error' });
      }
    };
    const close = (targets: typeof tabs) => ({
      isDisabled: targets.length === 0,
      onClick: () => useEditorStore.getState().requestCloseTabs(targets.map(t => t.id)),
    });
    const items: ContextMenuOption[] = [
      { label: t($ => $.editor.closeTab), icon: XMarkIcon, onClick: () => requestCloseTab(id) },
      { label: t($ => $.editor.closeOthers), icon: Square2StackIcon, ...close(tabs.filter(t => t.id !== id)) },
      { label: t($ => $.editor.closeLeft), icon: ArrowLeftIcon, ...close(tabs.slice(0, index)) },
      { label: t($ => $.editor.closeRight), icon: ArrowRightIcon, ...close(tabs.slice(index + 1)) },
      { label: t($ => $.editor.closeAll), icon: XCircleIcon, ...close(tabs) },
      { type: 'divider' },
      { label: t($ => $.editor.save), icon: ArrowDownTrayIcon, onClick: () => void save(false) },
      { label: t($ => $.editor.saveAs), icon: DocumentArrowDownIcon, onClick: () => void save(true) },
    ];
    const path = tab.filePath;
    if (path) {
      const root = workspaceForFile(useEditorStore.getState().workspaces, path)?.path ?? null;
      items.push(
        {
          label: t($ => $.editor.rename), icon: PencilIcon,
          onClick: () => useEditorStore.getState().requestRenameEntry({
            name: tab.title, path, isDir: false, workspaceRoot: root,
          }),
        },
        { type: 'divider' },
        ...locationItems(path, root, showToast),
      );
    }
    return items;
  }

  useLayoutEffect(() => {
    const row = rowRef.current;
    const add = addRef.current;
    const list = row?.querySelector('.mdkit-editor-tabs');
    if (!row || !add || !list || !tabs.length) return;
    const buttons = Array.from(list.querySelectorAll('.mdkit-editor-tab'));
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const slot = add.getBoundingClientRect().width + parseFloat(getComputedStyle(row).columnGap);
      const sizes = buttons.map((button, index) => {
        const title = button.querySelector<HTMLElement>('.mdkit-tab-title')!;
        return {
          id: tabs[index].id,
          chrome: button.getBoundingClientRect().width - title.getBoundingClientRect().width,
          // scrollWidth is rounded to the nearest CSS pixel.
          title: Math.min(title.scrollWidth + 0.5, 13 * rem),
        };
      });
      const gap = parseFloat(getComputedStyle(list).columnGap);
      const next = fitTabs(sizes, recent, row.getBoundingClientRect().width, gap, slot, 3.5 * rem);
      setLayout(prev => prev.titleLimit === next.titleLimit && prev.hidden.size === next.hidden.size &&
        [...next.hidden].every(id => prev.hidden.has(id)) ? prev : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    observer.observe(add);
    buttons.forEach(button => observer.observe(button));
    return () => observer.disconnect();
  }, [tabs, recent]);

  // Folded tabs stay in the DOM for measurement, but aren't visual neighbors.
  let previousInactive = false;
  return (
    <HStack ref={rowRef} gap={1} vAlign="center" className="mdkit-title-tabs">
      {openingPath && (
        <TabList className="mdkit-editor-tabs" aria-label={t($ => $.editor.openTabs)}
          value="opening" onChange={() => {}} size="sm" inert>
          <Tab className="mdkit-editor-tab" value="opening" label={getFileNameFromPath(openingPath)}
            icon={<Icon icon={DocumentTextIcon} size="xsm" />} />
        </TabList>
      )}
      {tabs.length > 0 && (
        <RowContextMenu scope="tabs" itemsFor={tabMenu}>
          <TabList
            className="mdkit-editor-tabs"
            aria-label={t($ => $.editor.openTabs)}
            value={activeTabId ?? tabs[0].id}
            onChange={selectTab}
            size="sm"
            overflow="visible">
            {tabs.map((tab) => {
              const isDirty = tab.dirty;
              const parent = tab.directory?.split(/[\\/]/).filter(Boolean).pop();
              const label = parent ? `${tab.title} · ${parent}` : tab.title;
              const hidden = layout.hidden.has(tab.id) && tab.id !== activeTabId;
              const inactive = tab.id !== activeTabId;
              const divider = !hidden && previousInactive && inactive;
              if (!hidden) previousInactive = inactive;
              return (
                <Tab
                  key={tab.id}
                  data-divider={divider || undefined}
                  aria-hidden={hidden || undefined}
                  aria-disabled={hidden || undefined}
                  className="mdkit-editor-tab"
                  value={tab.id}
                  label={label}
                  isLabelHidden
                  icon={<Icon icon={DocumentTextIcon} size="xsm" />}
                  endContent={
                    <HStack gap={1} vAlign="center">
                      <Text type="inherit" color="inherit" maxLines={1} hasTruncateTooltip="below"
                        style={{ maxWidth: layout.titleLimit ?? '13rem' }}
                        className="mdkit-tab-title">{label}</Text>
                      {isDirty && <StatusDot variant="accent" label={t($ => $.editor.unsaved)} />}
                      <Tooltip content={withShortcut(t($ => $.editor.closeTab), shortcuts.close)} placement="below">
                        <StackItem
                          role="button"
                          tabIndex={0}
                          aria-label={t($ => $.editor.closeNamed, { label })}
                          className="mdkit-tab-close"
                          onClick={(e) => {
                            e.stopPropagation();
                            requestCloseTab(tab.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.stopPropagation();
                              requestCloseTab(tab.id);
                            }
                          }}>
                          <Icon icon={XMarkIcon} size="xsm" />
                        </StackItem>
                      </Tooltip>
                    </HStack>
                  }
                />
              );
            })}
          </TabList>
        </RowContextMenu>
      )}
      {layout.hidden.size > 0 && (
        <TabSwitcher tabs={tabs} hidden={layout.hidden} activeId={activeTabId} onSelect={selectTab} />
      )}
      <IconButton
        ref={addRef}
        label={t($ => $.editor.newTab)}
        tooltip={withShortcut(t($ => $.common.newDocument), shortcuts.new)}
        variant="ghost"
        size="sm"
        icon={<Icon icon={PlusIcon} size="xsm" />}
        onClick={createNewTab}
      />
    </HStack>
  );
});
