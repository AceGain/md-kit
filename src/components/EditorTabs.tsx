import { memo } from 'react';
import { LayoutHeader } from '@astryxdesign/core/Layout';
import { TabList, Tab } from '@astryxdesign/core/TabList';
import { HStack, StackItem } from '@astryxdesign/core/Stack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import {
  DocumentTextIcon,
  PlusIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { selectTabLabels, useEditorStore } from '../store/useEditorStore';
import { withShortcut } from '../lib/shortcuts';

export const EditorTabs = memo(function EditorTabs() {
  const tabs = useEditorStore(selectTabLabels);
  const shortcuts = useEditorStore((s) => s.settings.shortcuts);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const selectTab = useEditorStore((s) => s.selectTab);
  const requestCloseTab = useEditorStore((s) => s.requestCloseTab);
  const createNewTab = useEditorStore((s) => s.createNewTab);

  if (tabs.length === 0) {
    return null;
  }

  return (
    <LayoutHeader hasDivider padding={2}>
      <HStack gap={2} vAlign="center">
        <StackItem size="fill" style={{ minWidth: 0 }}>
          <TabList
            className="mdkit-editor-tabs"
            aria-label="已打开的 Markdown 文档标签"
            value={activeTabId ?? tabs[0].id}
            onChange={selectTab}
            size="sm"
            overflow="auto">
            {tabs.map((tab) => {
              const isDirty = tab.dirty;
              return (
                <Tab
                  key={tab.id}
                  className="mdkit-editor-tab"
                  value={tab.id}
                  label={tab.title}
                  icon={<Icon icon={DocumentTextIcon} size="xsm" />}
                  endContent={
                    <HStack gap={1} vAlign="center">
                      {isDirty && <StatusDot variant="accent" label="未保存" />}
                      <Tooltip content={withShortcut('关闭标签页', shortcuts.close)} placement="below">
                        <StackItem
                          role="button"
                          tabIndex={0}
                          aria-label={`关闭 ${tab.title}`}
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
        </StackItem>
        <IconButton
          label="新建标签页"
          tooltip={withShortcut('新建文档', shortcuts.new)}
          variant="ghost"
          size="sm"
          icon={<Icon icon={PlusIcon} size="xsm" />}
          onClick={createNewTab}
        />
      </HStack>
    </LayoutHeader>
  );
});
