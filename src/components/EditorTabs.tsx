import { memo, useLayoutEffect, useRef, useState } from 'react';
import { TabList, Tab } from '@astryxdesign/core/TabList';
import { HStack, StackItem } from '@astryxdesign/core/Stack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { Text } from '@astryxdesign/core/Text';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import {
  DocumentTextIcon,
  PlusIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { selectTabLabels, useEditorStore } from '../store/useEditorStore';
import { withShortcut } from '../lib/shortcuts';
import { fitTabs } from '../lib/tabOverflow';
import { TabSwitcher } from './TabSwitcher';

export const EditorTabs = memo(function EditorTabs() {
  const tabs = useEditorStore(selectTabLabels);
  const shortcuts = useEditorStore((s) => s.settings.shortcuts);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const selectTab = useEditorStore((s) => s.selectTab);
  const requestCloseTab = useEditorStore((s) => s.requestCloseTab);
  const createNewTab = useEditorStore((s) => s.createNewTab);
  const rowRef = useRef<HTMLElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const recent = useEditorStore((s) => s.recentTabIds);
  const [layout, setLayout] = useState<ReturnType<typeof fitTabs>>({ hidden: new Set(), titleLimit: null });

  useLayoutEffect(() => {
    const row = rowRef.current;
    const add = addRef.current;
    const list = row?.querySelector('.mdkit-editor-tabs');
    if (!row || !add || !list) return;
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
      {tabs.length > 0 && (
        <TabList
          className="mdkit-editor-tabs"
          aria-label="已打开的 Markdown 文档标签"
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
                    {isDirty && <StatusDot variant="accent" label="未保存" />}
                    <Tooltip content={withShortcut('关闭标签页', shortcuts.close)} placement="below">
                      <StackItem
                        role="button"
                        tabIndex={0}
                        aria-label={`关闭 ${label}`}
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
      )}
      {layout.hidden.size > 0 && (
        <TabSwitcher tabs={tabs} hidden={layout.hidden} activeId={activeTabId} onSelect={selectTab} />
      )}
      <IconButton
        ref={addRef}
        label="新建标签页"
        tooltip={withShortcut('新建文档', shortcuts.new)}
        variant="ghost"
        size="sm"
        icon={<Icon icon={PlusIcon} size="xsm" />}
        onClick={createNewTab}
      />
    </HStack>
  );
});
