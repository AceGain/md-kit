import { useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/Stack';
import { useToast } from '@astryxdesign/core/Toast';
import { reloadFromDisk } from '../store/documentSync';
import type { DocumentTab } from '../types/editor';

const messages = {
  modified: '文件已在外部修改。已保留本地编辑，暂停自动保存。',
  missing: '原文件已移动或删除。请另存为以保留当前内容。',
  unreadable: '暂时无法读取原文件。已暂停自动保存，稍后将自动重试。',
};

export function DocumentChangeBanner({ tab, onSaveAs }: { tab: DocumentTab; onSaveAs: () => void }) {
  const [snapshot, setSnapshot] = useState<DocumentTab>();
  const showToast = useToast();
  if (!tab.diskChange) return null;
  return (
    <>
      <Banner status="warning" container="section" title={messages[tab.diskChange]}
        endContent={
          <HStack gap={2}>
            {tab.diskChange === 'modified' && (
              <Button size="sm" label="重新载入" onClick={() => setSnapshot(tab)} />
            )}
            <Button size="sm" label="另存为" onClick={onSaveAs} />
          </HStack>
        } />
      <AlertDialog isOpen={!!snapshot} onOpenChange={open => { if (!open) setSnapshot(undefined); }}
        title="重新载入磁盘版本？"
        description={`「${tab.title}」中未保存的编辑将丢失。若要保留，请先另存为。`}
        actionLabel="重新载入" cancelLabel="取消"
        onAction={() => {
          if (snapshot) void reloadFromDisk(snapshot).catch(error => {
            showToast({ body: `重新载入失败，${String(error)}`, type: 'error' });
          });
          setSnapshot(undefined);
        }} />
    </>
  );
}
