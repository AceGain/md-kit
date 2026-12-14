import { memo, useMemo } from 'react';
import { HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Divider } from '@astryxdesign/core/Divider';
import { Icon } from '@astryxdesign/core/Icon';
import { FolderIcon } from '@heroicons/react/24/outline';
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

function detectLanguage(title: string, filePath: string | null): string {
  const name = (filePath ?? title).toLowerCase();
  if (name.endsWith('.txt')) return '纯文本';
  if (name.endsWith('.mdx')) return 'MDX';
  return 'Markdown';
}

export const StatusBar = memo(function StatusBar() {
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const workspaces = useEditorStore((s) => s.workspaces);
  const cursorInfo = useEditorStore((s) => s.cursorInfo);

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
        eolLabel: 'CRLF',
      };
    }
    return {
      totalChars: activeTab.content.length,
      indentSize: detectIndentSize(activeTab.content),
      language: detectLanguage(activeTab.title, activeTab.filePath),
      eolLabel: activeTab.mixedEol ? '混合换行' : activeTab.eol === '\r' ? 'CR' : activeTab.eol === '\r\n' ? 'CRLF' : 'LF',
    };
  }, [activeTab?.content, activeTab?.title, activeTab?.filePath, activeTab?.eol, activeTab?.mixedEol]);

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
            label={isDirty ? '有未保存更改' : activeTab.filePath ? '已保存' : '无更改'}
          />
          <Text type="supporting" color="secondary" maxLines={1}>
            {activeTab.filePath ?? `${activeTab.title}（未关联文件）`}
          </Text>
        </HStack>
      </HStack>

      <HStack gap={2} vAlign="center" style={{ flexShrink: 0 }}>
        <Text type="supporting" color="secondary" hasTabularNumbers>
          行 {cursorInfo.line} · 列 {cursorInfo.column}
        </Text>
        <Divider orientation="vertical" />
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {cursorInfo.selectedChars > 0 && `已选 ${cursorInfo.selectedChars} / `}
          {docMeta.totalChars} 字符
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
