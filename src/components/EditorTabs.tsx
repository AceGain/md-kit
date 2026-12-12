import { LayoutHeader } from '@astryxdesign/core/Layout';
import { TabList, Tab } from '@astryxdesign/core/TabList';
import { HStack, StackItem } from '@astryxdesign/core/Stack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import {
  DocumentTextIcon,
  PlusIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { useEditorStore } from '../store/useEditorStore';

export function EditorTabs() {
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const selectTab = useEditorStore((s) => s.selectTab);
  const closeTab = useEditorStore((s) => s.closeTab);
  const createNewTab = useEditorStore((s) => s.createNewTab);

  if (tabs.length === 0) {
    return (
      <LayoutHeader hasDivider padding={2}>
        <HStack hAlign="between" vAlign="center">
          <Text type="supporting" color="secondary">
            暂无打开的标签页
          </Text>
          <IconButton
            label="新建文档"
            tooltip="新建文档 (Ctrl+N)"
            variant="ghost"
            size="sm"
            icon={<Icon icon={PlusIcon} size="xsm" />}
            onClick={createNewTab}
          />
        </HStack>
      </LayoutHeader>
    );
  }

  return (
    <LayoutHeader hasDivider padding={1.5}>
      <HStack gap={2} vAlign="center">
        <StackItem size="fill" style={{ minWidth: 0 }}>
          <TabList
            aria-label="已打开的 Markdown 文档标签"
            value={activeTabId ?? tabs[0].id}
            onChange={selectTab}
            size="sm"
            overflow="auto">
            {tabs.map((tab) => {
              const isDirty = tab.content !== tab.savedContent;
              return (
                <Tab
                  key={tab.id}
                  value={tab.id}
                  label={tab.title}
                  icon={<Icon icon={DocumentTextIcon} size="xsm" />}
                  endContent={
                    <HStack gap={1} vAlign="center">
                      {isDirty && <StatusDot variant="accent" label="未保存" />}
                      <span
                        role="button"
                        tabIndex={0}
                        aria-label={`关闭 ${tab.title}`}
                        className="mdkit-tab-close"
                        onClick={(e) => {
                          e.stopPropagation();
                          closeTab(tab.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            closeTab(tab.id);
                          }
                        }}>
                        <Icon icon={XMarkIcon} size="xsm" />
                      </span>
                    </HStack>
                  }
                />
              );
            })}
          </TabList>
        </StackItem>
        <IconButton
          label="新建标签页"
          tooltip="新建文档 (Ctrl+N)"
          variant="ghost"
          size="sm"
          icon={<Icon icon={PlusIcon} size="xsm" />}
          onClick={createNewTab}
        />
      </HStack>
    </LayoutHeader>
  );
}
