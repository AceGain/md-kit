import { useMemo } from 'react';
import { HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Divider } from '@astryxdesign/core/Divider';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import {
  FolderIcon,
  CodeBracketIcon,
  EyeIcon,
  ListBulletIcon,
} from '@heroicons/react/24/outline';
import { useEditorStore } from '../store/useEditorStore';
import { parseFrontmatter } from '../lib/frontmatter';
import { getFileNameFromPath } from '../lib/tauri';

function countWords(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  const latin = (
    text
      .replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ')
      .match(/[a-zA-Z0-9_]+/g) || []
  ).length;
  return cjk + latin;
}

export function StatusBar() {
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const viewMode = useEditorStore((s) => s.viewMode);
  const headings = useEditorStore((s) => s.headings);
  const workspaceRoot = useEditorStore((s) => s.workspaceRoot);
  const settings = useEditorStore((s) => s.settings);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const updateSettings = useEditorStore((s) => s.updateSettings);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );

  const stats = useMemo(() => {
    if (!activeTab) return { words: 0, chars: 0, lines: 0 };
    const { body } = parseFrontmatter(activeTab.content);
    const trimmed = body.trim();
    return {
      words: trimmed ? countWords(trimmed) : 0,
      chars: body.length,
      lines: activeTab.content.split(/\r?\n/).length,
    };
  }, [activeTab?.content]);

  const isDirty = activeTab
    ? activeTab.content !== activeTab.savedContent
    : false;

  return (
    <footer className="mdkit-statusbar" aria-label="底部状态栏">
      <HStack gap={3} vAlign="center" style={{ minWidth: 0 }}>
        {workspaceRoot && (
          <>
            <HStack gap={1} vAlign="center">
              <Icon icon={FolderIcon} size="xsm" color="secondary" />
              <Text type="supporting" color="secondary" maxLines={1}>
                {getFileNameFromPath(workspaceRoot)}
              </Text>
            </HStack>
            <Divider orientation="vertical" />
          </>
        )}

        {activeTab ? (
          <HStack gap={1.5} vAlign="center" style={{ minWidth: 0 }}>
            <StatusDot
              variant={isDirty ? 'accent' : 'success'}
              label={isDirty ? '有未保存更改' : '已保存'}
            />
            <Text type="supporting" color="secondary" maxLines={1}>
              {activeTab.filePath ?? `${activeTab.title}（未保存草稿）`}
            </Text>
          </HStack>
        ) : (
          <Text type="supporting" color="secondary">
            就绪
          </Text>
        )}
      </HStack>

      <HStack gap={2} vAlign="center" style={{ flexShrink: 0 }}>
        {activeTab && (
          <>
            <Text type="supporting" color="secondary">
              {stats.words} 字 · {stats.chars} 字符 · {stats.lines} 行
            </Text>
            <Divider orientation="vertical" />
            <Button
              label={`大纲 ${headings.length}`}
              variant="ghost"
              size="sm"
              icon={<Icon icon={ListBulletIcon} size="xsm" />}
              onClick={() =>
                updateSettings({ showOutline: !settings.showOutline })
              }
            />
            <Divider orientation="vertical" />
            <Button
              label={viewMode === 'wysiwyg' ? '所见即所得' : '源码模式'}
              variant="ghost"
              size="sm"
              icon={
                <Icon
                  icon={viewMode === 'wysiwyg' ? EyeIcon : CodeBracketIcon}
                  size="xsm"
                />
              }
              onClick={() =>
                setViewMode(viewMode === 'wysiwyg' ? 'source' : 'wysiwyg')
              }
            />
            <Divider orientation="vertical" />
          </>
        )}
        <Text type="supporting" color="secondary">
          UTF-8
        </Text>
      </HStack>
    </footer>
  );
}
