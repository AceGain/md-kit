import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/Stack';
import { useToast } from '@astryxdesign/core/Toast';
import { reloadFromDisk } from '../store/documentSync';
import type { DocumentTab } from '../types/editor';

export function DocumentChangeBanner({ tab, onSaveAs }: { tab: DocumentTab; onSaveAs: () => void }) {
  const { t } = useTranslation();
  const messages = {
    modified: t($ => $.dialogs.externalChange),
    missing: t($ => $.dialogs.missingFile),
    unreadable: t($ => $.dialogs.unreadable),
  };

  const [snapshot, setSnapshot] = useState<DocumentTab>();
  const showToast = useToast();
  if (!tab.diskChange) return null;
  return (
    <>
      <Banner status="warning" container="section" title={messages[tab.diskChange]}
        endContent={
          <HStack gap={2}>
            {tab.diskChange === 'modified' && (
              <Button size="sm" label={t($ => $.dialogs.reload)} onClick={() => setSnapshot(tab)} />
            )}
            <Button size="sm" label={t($ => $.dialogs.saveAs)} onClick={onSaveAs} />
          </HStack>
        } />
      <AlertDialog isOpen={!!snapshot} onOpenChange={open => { if (!open) setSnapshot(undefined); }}
        title={t($ => $.dialogs.reloadConfirm)}
        description={t($ => $.dialogs.reloadWarning, { title: tab.title })}
        actionLabel={t($ => $.dialogs.reload)} cancelLabel={t($ => $.dialogs.cancel)}
        onAction={() => {
          if (snapshot) void reloadFromDisk(snapshot).catch(error => {
            showToast({ body: t($ => $.dialogs.reloadFailed, { error: String(error) }), type: 'error' });
          });
          setSnapshot(undefined);
        }} />
    </>
  );
}
