import { useTranslation } from 'react-i18next';
import { formatList } from '../i18n/index.ts';
import { isSameOrInsidePath } from '../lib/workspaceFiles';
import { useEffect, useMemo, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import {
  Layout,
  LayoutContent,
  LayoutFooter,
} from '@astryxdesign/core/Layout';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { dirtyTabs, finishWrites, needsSave, useEditorStore } from '../store/useEditorStore';
import { useUpdateStore } from '../store/useUpdateStore';
import { destroyWindow, getFileNameFromPath, guardWindowClose, isTauriRuntime } from '../lib/tauri';

function normalizePath(p: string): string {
  return p.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
}

export function ConfirmDialogs() {
  const { t } = useTranslation();
  const showToast = useToast();
  const [isSaving, setIsSaving] = useState(false);
  const [entryName, setEntryName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const [exiting, setExiting] = useState(false);
  const closingIds = useEditorStore((s) => s.pendingCloseTabIds);
  const closing = closingIds.length > 0;
  const workspaces = useEditorStore((s) => s.workspaces);
  const pendingRemoveWorkspacePath = useEditorStore(
    (s) => s.pendingRemoveWorkspacePath,
  );
  const pendingCreateEntry = useEditorStore((s) => s.pendingCreateEntry);
  const pendingRenameEntry = useEditorStore((s) => s.pendingRenameEntry);
  const pendingDeleteEntry = useEditorStore((s) => s.pendingDeleteEntry);

  const deletionTabs = useEditorStore(s => pendingDeleteEntry ? s.tabs : null);
  const unsavedNames = pendingDeleteEntry && deletionTabs ? deletionTabs
    .filter(t => t.filePath && needsSave(t) && isSameOrInsidePath(t.filePath, pendingDeleteEntry.path))
    .map(t => t.title) : [];

  const closeTabs = useEditorStore((s) => s.closeTabs);
  const cancelCloseTab = useEditorStore((s) => s.cancelCloseTab);
  const saveTabById = useEditorStore((s) => s.saveTabById);
  const removeWorkspaceFolder = useEditorStore((s) => s.removeWorkspaceFolder);
  const cancelRemoveWorkspace = useEditorStore((s) => s.cancelRemoveWorkspace);
  const cancelCreateEntry = useEditorStore((s) => s.cancelCreateEntry);
  const createEntryInWorkspace = useEditorStore(
    (s) => s.createEntryInWorkspace,
  );
  const cancelRenameEntry = useEditorStore((s) => s.cancelRenameEntry);
  const renameEntryInWorkspace = useEditorStore(
    (s) => s.renameEntryInWorkspace,
  );
  const cancelDeleteEntry = useEditorStore((s) => s.cancelDeleteEntry);
  const deleteEntryInWorkspace = useEditorStore(
    (s) => s.deleteEntryInWorkspace,
  );

  useEffect(() => {
    setEntryName('');
    setCreateError(null);
    setIsCreating(false);
  }, [pendingCreateEntry]);

  useEffect(() => {
    setRenameValue(pendingRenameEntry?.name ?? '');
    setRenameError(null);
    setIsRenaming(false);
  }, [pendingRenameEntry]);

  useEffect(() => {
    setIsDeleting(false);
  }, [pendingDeleteEntry]);

  useEffect(() => guardWindowClose(() => {
    // Includes both the title bar and native close requests (Alt+F4).
    if (['installing', 'confirm'].includes(useUpdateStore.getState().phase)) return;
    dirtyTabs();
    setExiting(true);
  }), []);

  const openTabs = useEditorStore((s) => exiting || closing ? s.tabs : null);
  const unsaved = openTabs?.filter(tab => (exiting || closingIds.includes(tab.id)) && needsSave(tab)) ?? [];
  const names = unsaved.map(tab => tab.filePath && openTabs?.some(other =>
    other.id !== tab.id && other.title === tab.title) ? tab.filePath : tab.title);

  useEffect(() => {
    if (!exiting || unsaved.length || isSaving) return;
    let cancelled = false;
    void finishWrites().then(() => {
      if (!cancelled && !dirtyTabs().length) {
        setExiting(false);
        return destroyWindow();
      }
    }).catch((err) => {
      setExiting(false);
      showToast({ type: 'error', body: String(err) });
    });
    return () => { cancelled = true; };
  }, [exiting, unsaved.length, isSaving, showToast, openTabs]);

  const cancel = () => {
    setExiting(false);
    cancelCloseTab();
  };

  const pendingWorkspace = useMemo(() => {
    if (!pendingRemoveWorkspacePath) return null;
    const norm = normalizePath(pendingRemoveWorkspacePath);
    return workspaces.find((ws) => normalizePath(ws.path) === norm) ?? null;
  }, [workspaces, pendingRemoveWorkspacePath]);

  // Keep the native close listener active, but don't mount hidden dialogs
  // with autofocus fields during startup.
  if (!exiting && !closing && !pendingWorkspace && !pendingCreateEntry &&
      !pendingRenameEntry && !pendingDeleteEntry) return null;

  const handleSaveAndClose = async () => {
    if ((!exiting && !closing) || isSaving) return;
    setIsSaving(true);
    try {
      if (exiting) {
        for (const tab of dirtyTabs()) {
          if (!await saveTabById(tab.id)) {
            setExiting(false);
            return;
          }
        }
        await finishWrites();
        if (dirtyTabs().length) setExiting(false);
        return;
      }
      for (const tab of unsaved) {
        const saved = await saveTabById(tab.id);
        if (!saved) {
          if (!isTauriRuntime()) showToast({
            body: t($ => $.dialogs.desktopSave),
            uniqueID: 'save-browser-close',
          });
          return;
        }
        if (unsaved.length === 1) showToast({ body: t($ => $.dialogs.savedTo, { saved }), uniqueID: 'save-and-close' });
      }
      // Recheck the entire selection after asynchronous saves and file pickers.
      useEditorStore.getState().requestCloseTabs(closingIds);
    } catch (err) {
      setExiting(false);
      showToast({
        body: t($ => $.common.saveFailed, { error: err instanceof Error ? err.message : String(err) }),
        type: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateEntry = async () => {
    if (!pendingCreateEntry || isCreating) return;
    const trimmed = entryName.trim();
    if (!trimmed) {
      setCreateError(
        pendingCreateEntry.kind === 'file' ? t($ => $.dialogs.enterFileName) : t($ => $.dialogs.enterFolderName),
      );
      return;
    }
    setIsCreating(true);
    setCreateError(null);
    try {
      const createdPath = await createEntryInWorkspace(
        pendingCreateEntry.kind,
        pendingCreateEntry.parentDir,
        pendingCreateEntry.workspaceRoot,
        trimmed,
      );
      const createdName = getFileNameFromPath(createdPath);
      showToast({
        body:
          pendingCreateEntry.kind === 'file'
            ? t($ => $.dialogs.createdFile, { createdName })
            : t($ => $.dialogs.createdFolder, { createdName }),
        uniqueID: 'ws-created',
      });
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsCreating(false);
    }
  };

  const handleRenameEntry = async () => {
    if (!pendingRenameEntry || isRenaming) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError(t($ => $.dialogs.emptyName));
      return;
    }
    setIsRenaming(true);
    setRenameError(null);
    try {
      const nextPath = await renameEntryInWorkspace(
        pendingRenameEntry.path,
        pendingRenameEntry.workspaceRoot,
        trimmed,
      );
      showToast({
        body: t($ => $.dialogs.renamed, { name: getFileNameFromPath(nextPath) }),
        uniqueID: 'ws-renamed',
      });
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRenaming(false);
    }
  };

  const handleDeleteEntry = async () => {
    if (!pendingDeleteEntry || isDeleting) return;
    setIsDeleting(true);
    try {
      const targetName = pendingDeleteEntry.name;
      await deleteEntryInWorkspace(
        pendingDeleteEntry.path,
        pendingDeleteEntry.workspaceRoot,
        pendingDeleteEntry.isDir,
      );
      showToast({
        body: t($ => $.dialogs.deleted, { targetName }),
        uniqueID: 'ws-deleted',
      });
    } catch (err) {
      showToast({
        body: t($ => $.dialogs.deleteFailed, { error: err instanceof Error ? err.message : String(err) }),
        type: 'error',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <Dialog
        isOpen={exiting ? unsaved.length > 0 : closing}
        onOpenChange={(open) => {
          if (!open && !isSaving) {
            cancel();
          }
        }}
        width={440}
        purpose="required">
        <Layout
          header={
            <DialogHeader
              title={exiting ? t($ => $.dialogs.saveBeforeExit) : closingIds.length > 1
                ? t($ => $.dialogs.closeTabs, { count: closingIds.length }) : t($ => $.dialogs.saveChanges)}
              onOpenChange={(open) => {
                if (!open && !isSaving) {
                  cancel();
                }
              }}
            />
          }
          content={
            <LayoutContent isScrollable>
              <Text type="body" style={{ overflowWrap: 'anywhere' }}>
                {unsaved.length
                  ? t($ => $.dialogs.unsaved, { value: formatList(names) })
                  : t($ => $.dialogs.saved)}
              </Text>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} hAlign="between" vAlign="center">
                <Button
                  label={unsaved.length > 1 ? t($ => $.dialogs.discardAll) : t($ => $.dialogs.dontSave)}
                  variant="destructive"
                  isDisabled={isSaving || !unsaved.length}
                  onClick={() => {
                    if (exiting) {
                      setExiting(false);
                      void destroyWindow().catch((err) => showToast({ type: 'error', body: String(err) }));
                    } else if (closing) {
                      closeTabs(closingIds);
                    }
                  }}
                />
                <HStack gap={2} vAlign="center">
                  <Button
                    label={t($ => $.dialogs.cancel)}
                    variant="secondary"
                    isDisabled={isSaving}
                    onClick={cancel}
                  />
                  <Button
                    label={exiting ? t($ => $.dialogs.saveAndExit) : unsaved.length > 1
                      ? t($ => $.dialogs.saveAllAndClose) : unsaved.length ? t($ => $.dialogs.saveAndClose) : t($ => $.dialogs.close)}
                    variant="primary"
                    isLoading={isSaving}
                    onClick={() => void handleSaveAndClose()}
                  />
                </HStack>
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <AlertDialog
        isOpen={Boolean(pendingWorkspace)}
        onOpenChange={(open) => {
          if (!open) {
            cancelRemoveWorkspace();
          }
        }}
        title={t($ => $.dialogs.removeFolder)}
        description={
          pendingWorkspace
            ? t($ => $.dialogs.removeConfirm, { name: pendingWorkspace.name, path: pendingWorkspace.path })
            : ''
        }
        cancelLabel={t($ => $.dialogs.cancel)}
        actionLabel={t($ => $.dialogs.remove)}
        actionVariant="destructive"
        onAction={() => {
          if (!pendingWorkspace) return;
          const removedName = pendingWorkspace.name;
          removeWorkspaceFolder(pendingWorkspace.path);
          showToast({
            body: t($ => $.dialogs.removed, { removedName }),
            uniqueID: 'ws-removed',
          });
        }}
      />

      <Dialog
        isOpen={Boolean(pendingCreateEntry)}
        onOpenChange={(open) => {
          if (!open && !isCreating) {
            cancelCreateEntry();
          }
        }}
        width={420}
        purpose="form">
        <Layout
          header={
            <DialogHeader
              title={
                pendingCreateEntry?.kind === 'file'
                  ? t($ => $.dialogs.newMarkdown)
                  : t($ => $.dialogs.newDirectory)
              }
              subtitle={
                pendingCreateEntry
                  ? t($ => $.dialogs.location, { parentName: pendingCreateEntry.parentName })
                  : undefined
              }
              onOpenChange={(open) => {
                if (!open && !isCreating) {
                  cancelCreateEntry();
                }
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={2}>
                <TextInput
                  label={
                    pendingCreateEntry?.kind === 'file' ? t($ => $.dialogs.fileName) : t($ => $.dialogs.folderName)
                  }
                  placeholder={
                    pendingCreateEntry?.kind === 'file'
                      ? t($ => $.dialogs.fileExample)
                      : t($ => $.dialogs.folderExample)
                  }
                  value={entryName}
                  onChange={(val) => {
                    setEntryName(val);
                    if (createError) setCreateError(null);
                  }}
                  onEnter={() => void handleCreateEntry()}
                  hasAutoFocus
                  width="100%"
                  status={
                    createError
                      ? { type: 'error', message: createError }
                      : undefined
                  }
                />
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} hAlign="end" vAlign="center">
                <Button
                  label={t($ => $.dialogs.cancel)}
                  variant="secondary"
                  isDisabled={isCreating}
                  onClick={cancelCreateEntry}
                />
                <Button
                  label={t($ => $.dialogs.create)}
                  variant="primary"
                  isLoading={isCreating}
                  onClick={() => void handleCreateEntry()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <Dialog
        isOpen={Boolean(pendingRenameEntry)}
        onOpenChange={(open) => {
          if (!open && !isRenaming) {
            cancelRenameEntry();
          }
        }}
        width={420}
        purpose="form">
        <Layout
          header={
            <DialogHeader
              title={pendingRenameEntry?.isDir ? t($ => $.dialogs.renameFolder) : t($ => $.dialogs.renameFile)}
              onOpenChange={(open) => {
                if (!open && !isRenaming) {
                  cancelRenameEntry();
                }
              }}
            />
          }
          content={
            <LayoutContent>
              <VStack gap={2}>
                <TextInput
                  label={t($ => $.dialogs.newName)}
                  value={renameValue}
                  onChange={(val) => {
                    setRenameValue(val);
                    if (renameError) setRenameError(null);
                  }}
                  onEnter={() => void handleRenameEntry()}
                  hasAutoFocus
                  width="100%"
                  status={
                    renameError
                      ? { type: 'error', message: renameError }
                      : undefined
                  }
                />
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} hAlign="end" vAlign="center">
                <Button
                  label={t($ => $.dialogs.cancel)}
                  variant="secondary"
                  isDisabled={isRenaming}
                  onClick={cancelRenameEntry}
                />
                <Button
                  label={t($ => $.dialogs.ok)}
                  variant="primary"
                  isLoading={isRenaming}
                  onClick={() => void handleRenameEntry()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>

      <AlertDialog
        isOpen={Boolean(pendingDeleteEntry)}
        onOpenChange={(open) => {
          if (!open && !isDeleting) {
            cancelDeleteEntry();
          }
        }}
        title={unsavedNames.length ? t($ => $.dialogs.unsavedDocuments) : pendingDeleteEntry?.isDir ? t($ => $.dialogs.deleteDirectory) : t($ => $.dialogs.deleteFile)}
        description={
          unsavedNames.length
            ? t($ => $.dialogs.saveFirst, { value: formatList(unsavedNames) })
            : pendingDeleteEntry
            ? t($ => $.dialogs.deleteConfirm, { name: pendingDeleteEntry.name, path: pendingDeleteEntry.path, value: pendingDeleteEntry.isDir ? t($ => $.dialogs.deleteRecursive) : '' })
            : ''
        }
        cancelLabel={t($ => $.dialogs.cancel)}
        actionLabel={unsavedNames.length ? t($ => $.dialogs.backToEditing) : t($ => $.dialogs.delete)}
        actionVariant={unsavedNames.length ? undefined : 'destructive'}
        isActionLoading={isDeleting}
        onAction={unsavedNames.length ? cancelDeleteEntry : () => void handleDeleteEntry()}
      />
    </>
  );
}
