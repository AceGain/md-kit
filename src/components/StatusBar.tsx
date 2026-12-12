import { memo, useMemo } from 'react';
import { HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Divider } from '@astryxdesign/core/Divider';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import {
  FolderIcon,
  LinkIcon,
  LinkSlashIcon,
} from '@heroicons/react/24/outline';
import { useEditorStore } from '../store/useEditorStore';

function detectIndentSize(content: string): number {
  const sample = content.length > 4096 ? content.slice(0, 4096) : content;
  const lines = sample.split(/\r?\n/);
  let hasTwo = false;
  let hasFour = false;
  for (const line of lines) {
    const match = line.match(/^( +)\S/);
    if (!match) continue;
    const len = match[1].length;
    if (len === 2 || len % 4 === 2) {
      hasTwo = true;
      break;
    }
    if (len >= 4 && len % 4 === 0) {
      hasFour = true;
    }
  }
  if (hasTwo) return 2;
  if (hasFour) return 4;
  return 2;
}

function countNormalizedChars(content: string): number {
  let crlfCount = 0;
  let idx = content.indexOf('\r\n');
  while (idx !== -1) {
    crlfCount += 1;
    idx = content.indexOf('\r\n', idx + 2);
  }
  return content.length - crlfCount;
}

function detectLanguage(title: string, filePath: string | null): string {
  const name = (filePath ?? title).toLowerCase();
  if (name.endsWith('.txt')) return '纯文本';
  if (name.endsWith('.mdx')) return 'MDX';
  return 'Markdown';
}

function detectEolLabel(content: string, filePath: string | null): string {
  const sample = content.length > 4096 ? content.slice(0, 4096) : content;
  if (sample.includes('\r\n')) return 'Windows (CRLF)';
  if (!filePath && typeof navigator !== 'undefined') {
    const ua = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`;
    if (/win/i.test(ua)) return 'Windows (CRLF)';
  }
  return 'Unix (LF)';
}

export const StatusBar = memo(function StatusBar() {
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const workspaces = useEditorStore((s) => s.workspaces);
  const cursorInfo = useEditorStore((s) => s.cursorInfo);
  const viewMode = useEditorStore((s) => s.viewMode);
  const splitScrollSync = useEditorStore((s) => s.settings.splitScrollSync);
  const updateSettings = useEditorStore((s) => s.updateSettings);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId],
  );

  const docMeta = useMemo(() => {
    if (!activeTab) {
      return {
        totalChars: 0,
        indentSize: 2,
        language: 'Markdown',
        eolLabel: 'Windows (CRLF)',
      };
    }
    return {
      totalChars: countNormalizedChars(activeTab.content),
      indentSize: detectIndentSize(activeTab.content),
      language: detectLanguage(activeTab.title, activeTab.filePath),
      eolLabel: detectEolLabel(activeTab.content, activeTab.filePath),
    };
  }, [activeTab?.content, activeTab?.title, activeTab?.filePath]);

  const activeWorkspace = useMemo(() => {
    if (!activeTab || workspaces.length === 0) return null;
    if (activeTab.filePath) {
      const normalizedFile = activeTab.filePath.replace(/\\/g, '/').toLowerCase();
      const matched = workspaces.find((ws) =>
        normalizedFile.startsWith(
          ws.path.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase(),
        ),
      );
      if (matched) return matched;
    }
    return workspaces[0];
  }, [workspaces, activeTab?.filePath]);

  if (!activeTab) {
    return null;
  }

  const isDirty = activeTab.content !== activeTab.savedContent;

  return (
    <footer className="mdkit-statusbar" aria-label="底部状态栏">
      <HStack gap={3} vAlign="center" style={{ minWidth: 0 }}>
        {activeWorkspace && (
          <>
            <HStack gap={1} vAlign="center">
              <Icon icon={FolderIcon} size="xsm" color="secondary" />
              <Text type="supporting" color="secondary" maxLines={1}>
                {activeWorkspace.name}
              </Text>
            </HStack>
            <Divider orientation="vertical" />
          </>
        )}

        <HStack gap={1.5} vAlign="center" style={{ minWidth: 0 }}>
          <StatusDot
            variant={isDirty ? 'accent' : 'success'}
            label={isDirty ? '有未保存更改' : '已保存'}
          />
          <Text type="supporting" color="secondary" maxLines={1}>
            {activeTab.filePath ?? `${activeTab.title}（未保存草稿）`}
          </Text>
        </HStack>
      </HStack>

      <HStack gap={2} vAlign="center" style={{ flexShrink: 0 }}>
        {viewMode === 'split' && (
          <>
            <Button
              className={
                splitScrollSync
                  ? 'mdkit-statusbar-toggle is-active'
                  : 'mdkit-statusbar-toggle'
              }
              label={splitScrollSync ? '同步滚动' : '独立滚动'}
              tooltip={
                splitScrollSync
                  ? '当前已开启分屏同步滚动，点击切换为独立滚动'
                  : '当前为双栏独立滚动，点击开启分屏同步滚动'
              }
              variant="ghost"
              size="sm"
              aria-pressed={splitScrollSync}
              icon={
                <Icon
                  icon={splitScrollSync ? LinkIcon : LinkSlashIcon}
                  size="xsm"
                />
              }
              onClick={() =>
                updateSettings({ splitScrollSync: !splitScrollSync })
              }
            />
            <Divider orientation="vertical" />
          </>
        )}
        <Text type="supporting" color="secondary" hasTabularNumbers>
          行 {cursorInfo.line} · 列 {cursorInfo.column}
        </Text>
        <Divider orientation="vertical" />
        <Text type="supporting" color="secondary" hasTabularNumbers>
          已选择 {cursorInfo.selectedChars} 个字符 · 共 {docMeta.totalChars} 个字符
        </Text>
        <Divider orientation="vertical" />
        <Text type="supporting" color="secondary" hasTabularNumbers>
          缩进 {docMeta.indentSize}
        </Text>
        <Divider orientation="vertical" />
        <Text type="supporting" color="secondary">
          {docMeta.language}
        </Text>
        <Divider orientation="vertical" />
        <Text type="supporting" color="secondary">
          {docMeta.eolLabel}
        </Text>
        <Divider orientation="vertical" />
        <Text type="supporting" color="secondary">
          UTF-8
        </Text>
      </HStack>
    </footer>
  );
});
