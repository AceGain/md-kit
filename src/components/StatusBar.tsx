import { useTranslation } from 'react-i18next';
import { t } from '../i18n/index.ts';
import { characterCount } from '../lib/textCount';
import { workspaceForFile } from '../lib/workspaceFiles';
import { memo, useMemo } from 'react';
import { HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Divider } from '@astryxdesign/core/Divider';
import { Icon } from '@astryxdesign/core/Icon';
import { FolderIcon } from '@heroicons/react/24/outline';
import { needsSave, useEditorStore } from '../store/useEditorStore';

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
  if (name.endsWith('.txt')) return t($ => $.editor.plain);
  if (name.endsWith('.mdx')) return 'MDX';
  return 'Markdown';
}

export const StatusBar = memo(function StatusBar() {
  const { t } = useTranslation();
  const tabs = useEditorStore((s) => s.tabs);
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const openingFile = useEditorStore((s) => s.openingFile);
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
      totalChars: characterCount(activeTab.content),
      indentSize: detectIndentSize(activeTab.content),
      language: detectLanguage(activeTab.title, activeTab.filePath),
      eolLabel: activeTab.mixedEol ? t($ => $.editor.mixed) : activeTab.eol === '\r' ? 'CR' : activeTab.eol === '\r\n' ? 'CRLF' : 'LF',
    };
  }, [t, activeTab?.content, activeTab?.title, activeTab?.filePath, activeTab?.eol, activeTab?.mixedEol]);

  const activeWorkspace = useMemo(() => {
    if (!activeTab || workspaces.length === 0) return null;
    return activeTab.filePath ? workspaceForFile(workspaces, activeTab.filePath) : workspaces[0];
  }, [workspaces, activeTab?.filePath]);

  if (!activeTab) {
    return openingFile && (
      <footer className="mdkit-statusbar" aria-label={t($ => $.editor.status)}>
        <Text type="supporting" color="secondary" maxLines={1}>{openingFile.path}</Text>
      </footer>
    );
  }

  const isDirty = needsSave(activeTab);

  return (
    <footer className="mdkit-statusbar" aria-label={t($ => $.editor.status)}>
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
            label={isDirty ? t($ => $.editor.dirty) : activeTab.filePath ? t($ => $.editor.saved) : t($ => $.editor.noChanges)}
          />
          <Text type="supporting" color="secondary" maxLines={1}>
            {activeTab.filePath ?? t($ => $.editor.untitled, { title: activeTab.title })}
          </Text>
        </HStack>
      </HStack>

      <HStack gap={2} vAlign="center" style={{ flexShrink: 0 }}>
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {t($ => $.editor.cursor, { line: cursorInfo.line, column: cursorInfo.column })}
        </Text>
        <Divider orientation="vertical" />
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {cursorInfo.selectedChars > 0 && t($ => $.editor.selection, { selectedChars: cursorInfo.selectedChars })}
          {t($ => $.editor.characters, { count: docMeta.totalChars })}
        </Text>
        <Divider orientation="vertical" />
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {t($ => $.editor.indent)} {docMeta.indentSize}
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
