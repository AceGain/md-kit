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
import { dirtyTabs, finishWrites, useEditorStore } from '../store/useEditorStore';
import { useUpdateStore } from '../store/useUpdateStore';
import { destroyWindow, getFileNameFromPath, guardWindowClose, isTauriRuntime } from '../lib/tauri';

function normalizePath(p: string): string {
  return p.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
}

export function ConfirmDialogs() {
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
  const pendingCloseTab = useEditorStore((s) =>
    s.pendingCloseTabId ? s.tabs.find((t) => t.id === s.pendingCloseTabId) : undefined,
  );
  const workspaces = useEditorStore((s) => s.workspaces);
  const pendingRemoveWorkspacePath = useEditorStore(
    (s) => s.pendingRemoveWorkspacePath,
  );
  const pendingCreateEntry = useEditorStore((s) => s.pendingCreateEntry);
  const pendingRenameEntry = useEditorStore((s) => s.pendingRenameEntry);
  const pendingDeleteEntry = useEditorStore((s) => s.pendingDeleteEntry);

  const deletionTabs = useEditorStore(s => pendingDeleteEntry ? s.tabs : null);
  const unsavedNames = pendingDeleteEntry && deletionTabs ? deletionTabs
    .filter(t => t.filePath && t.content !== t.savedContent && isSameOrInsidePath(t.filePath, pendingDeleteEntry.path))
    .map(t => t.title) : [];

  const closeTab = useEditorStore((s) => s.closeTab);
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

  const exitTabs = useEditorStore((s) => exiting ? s.tabs : null);
  const unsaved = exitTabs?.filter((tab) => tab.content !== tab.savedContent) ?? [];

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
  }, [exiting, unsaved.length, isSaving, showToast, exitTabs]);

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
  if (!exiting && !pendingCloseTab && !pendingWorkspace && !pendingCreateEntry &&
      !pendingRenameEntry && !pendingDeleteEntry) return null;

  const handleSaveAndClose = async () => {
    if ((!exiting && !pendingCloseTab) || isSaving) return;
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
      if (!pendingCloseTab) return;
      const saved = await saveTabById(pendingCloseTab.id, false);
      if (saved) {
        showToast({ body: `已保存到 ${saved}`, uniqueID: 'save-and-close' });
        useEditorStore.getState().requestCloseTab(pendingCloseTab.id);
      } else if (!isTauriRuntime()) {
        showToast({
          body: '浏览器预览模式无法写入磁盘，请通过桌面端保存或选择「不保存」关闭',
          uniqueID: 'save-browser-close',
        });
      }
    } catch (err) {
      setExiting(false);
      showToast({
        body: `保存失败：${err instanceof Error ? err.message : String(err)}`,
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
        pendingCreateEntry.kind === 'file' ? '请输入文件名' : '请输入目录名',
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
            ? `已新建文件「${createdName}」`
            : `已新建目录「${createdName}」`,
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
      setRenameError('名称不能为空');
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
        body: `已重命名为「${getFileNameFromPath(nextPath)}」`,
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
      );
      showToast({
        body: `已删除「${targetName}」`,
        uniqueID: 'ws-deleted',
      });
    } catch (err) {
      showToast({
        body: `删除失败：${err instanceof Error ? err.message : String(err)}`,
        type: 'error',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <Dialog
        isOpen={exiting ? unsaved.length > 0 : Boolean(pendingCloseTab)}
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
              title={exiting ? '退出前保存所有更改？' : '是否保存对文档的更改？'}
              onOpenChange={(open) => {
                if (!open && !isSaving) {
                  cancel();
                }
              }}
            />
          }
          content={
            <LayoutContent>
              <Text type="body">
                文档「{exiting ? unsaved.map((tab) => tab.title).join('、') : pendingCloseTab?.title}」
                有尚未保存的更改。如果直接关闭，这些更改将会丢失。
              </Text>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} hAlign="between" vAlign="center">
                <Button
                  label="不保存"
                  variant="destructive"
                  isDisabled={isSaving}
                  onClick={() => {
                    if (exiting) {
                      setExiting(false);
                      void destroyWindow().catch((err) => showToast({ type: 'error', body: String(err) }));
                    } else if (pendingCloseTab) {
                      closeTab(pendingCloseTab.id);
                    }
                  }}
                />
                <HStack gap={2} vAlign="center">
                  <Button
                    label="取消"
                    variant="secondary"
                    isDisabled={isSaving}
                    onClick={cancel}
                  />
                  <Button
                    label={exiting ? '全部保存并退出' : '保存并关闭'}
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
        title="从工作空间移除目录？"
        description={
          pendingWorkspace
            ? `确定要将「${pendingWorkspace.name}」（${pendingWorkspace.path}）从工作空间移除吗？此操作仅从列表移除，不会删除本地文件。`
            : ''
        }
        cancelLabel="取消"
        actionLabel="移除"
        actionVariant="destructive"
        onAction={() => {
          if (!pendingWorkspace) return;
          const removedName = pendingWorkspace.name;
          removeWorkspaceFolder(pendingWorkspace.path);
          showToast({
            body: `已从工作空间移除「${removedName}」`,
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
                  ? '新建 Markdown 文件'
                  : '新建目录'
              }
              subtitle={
                pendingCreateEntry
                  ? `位置：${pendingCreateEntry.parentName}`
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
                    pendingCreateEntry?.kind === 'file' ? '文件名称' : '目录名称'
                  }
                  placeholder={
                    pendingCreateEntry?.kind === 'file'
                      ? '例如：notes.md（未填写后缀将自动补全 .md）'
                      : '例如：docs'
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
                  label="取消"
                  variant="secondary"
                  isDisabled={isCreating}
                  onClick={cancelCreateEntry}
                />
                <Button
                  label="创建"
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
              title={pendingRenameEntry?.isDir ? '重命名目录' : '重命名文件'}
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
                  label="新名称"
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
                  label="取消"
                  variant="secondary"
                  isDisabled={isRenaming}
                  onClick={cancelRenameEntry}
                />
                <Button
                  label="确定"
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
        title={unsavedNames.length ? '有未保存的文档' : pendingDeleteEntry?.isDir ? '删除目录？' : '删除文件？'}
        description={
          unsavedNames.length
            ? `请先保存或关闭「${unsavedNames.join('」、「')}」后再删除。文件和当前修改均已保留。`
            : pendingDeleteEntry
            ? `确定要永久删除「${pendingDeleteEntry.name}」（${pendingDeleteEntry.path}）吗？${pendingDeleteEntry.isDir ? '目录下的所有文件和子目录都会被删除，包括文件树中未显示的内容。' : ''}此操作无法撤销。`
            : ''
        }
        cancelLabel="取消"
        actionLabel={unsavedNames.length ? '返回编辑' : '删除'}
        actionVariant={unsavedNames.length ? undefined : 'destructive'}
        isActionLoading={isDeleting}
        onAction={unsavedNames.length ? cancelDeleteEntry : () => void handleDeleteEntry()}
      />
    </>
  );
}
