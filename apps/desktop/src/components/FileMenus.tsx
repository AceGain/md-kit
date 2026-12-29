import { useTranslation } from 'react-i18next';
import { t } from '../i18n/index.ts';
import type { ContextMenuOption } from '@astryxdesign/core/ContextMenu';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import type { useToast } from '@astryxdesign/core/Toast';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import {
  ArrowPathIcon,
  ArrowRightStartOnRectangleIcon,
  ArrowTopRightOnSquareIcon,
  ClipboardIcon,
  DocumentDuplicateIcon,
  DocumentPlusIcon,
  DocumentTextIcon,
  FolderArrowDownIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  LinkIcon,
  PencilIcon,
  PhotoIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import { EllipsisVerticalIcon } from '@heroicons/react/24/solid';
import { getEditorActionTarget } from '../lib/editorActions';
import { documentAttachmentUrl, getFileNameFromPath, openWorkspaceAttachment } from '../lib/tauri';
import { isAttachment, relativeFilePath } from '../lib/workspaceFiles';
import { useEditorStore } from '../store/useEditorStore';
import type { FileNode } from '../types/editor';

type Toast = ReturnType<typeof useToast>;
const store = useEditorStore.getState;
const divider = { type: 'divider' } as const;

export function FileMenuButton({ name, items }: { name: string; items: ContextMenuOption[] }) {
  const { t } = useTranslation();
  return (
    <DropdownMenu
      alignment="end"
      menuWidth="14rem"
      items={items}
      renderTrigger={props => (
        <IconButton
          {...props}
          label={t($ => $.workspace.moreNamed, { name })}
          tooltip={t($ => $.workspace.more)}
          variant="ghost"
          size="sm"
          icon={<Icon icon={EllipsisVerticalIcon} size="sm" />}
        />
      )}
    />
  );
}

export function locationItems(path: string, root: string | null, toast: Toast): ContextMenuOption[] {
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ body: t($ => $.workspace.copiedPath), uniqueID: 'ws-copy-path' });
    } catch {
      toast({ body: t($ => $.workspace.clipboardFailed), type: 'error' });
    }
  };
  const items: ContextMenuOption[] = [
    {
      label: t($ => $.workspace.reveal),
      icon: FolderOpenIcon,
      onClick: () => void revealItemInDir(path).catch(err =>
        toast({ body: t($ => $.workspace.revealFailed, { error: String(err) }), type: 'error' })),
    },
    { label: t($ => $.workspace.absolute), icon: ClipboardIcon, onClick: () => void copy(path) },
  ];
  const relative = root && relativeFilePath(root, path);
  if (relative) {
    items.push({ label: t($ => $.workspace.relative), icon: LinkIcon, onClick: () => void copy(relative) });
  }
  return items;
}

export async function openAttachment(node: FileNode, root: string, toast: Toast) {
  try {
    if (isAttachment(node.kind)) await openWorkspaceAttachment(root, node.path);
    else await revealItemInDir(node.path);
  } catch (err) {
    toast({ body: t($ => $.workspace.openFailed, { name: node.name, error: String(err) }), type: 'error' });
  }
}

async function insertAttachment(node: FileNode, toast: Toast) {
  const { activeTabId, viewMode, tabs } = store();
  const tab = tabs.find(tab => tab.id === activeTabId);
  const document = tab?.filePath;
  if (!document) {
    toast({ body: t($ => $.workspace.saveFirst) });
    return;
  }
  const target = getEditorActionTarget(activeTabId, viewMode);
  const action = node.kind === 'image' ? 'image' : 'link';
  try {
    const link = documentAttachmentUrl(document, node.path);
    const url = link instanceof Promise ? await link : link;
    if (store().activeTabId !== activeTabId || store().viewMode !== viewMode ||
        store().tabs.find(t => t.id === activeTabId) !== tab || target !== getEditorActionTarget(activeTabId, viewMode)) return;
    if (!url) {
      toast({ body: t($ => $.workspace.otherDrive) });
      return;
    }
    if (target?.run(action, { url, text: target.selectedText() || node.name })) return;
  } catch (err) {
    toast({ body: t($ => $.editor.insertFailed, { error: String(err) }), type: 'error' });
    return;
  }
  toast({ body: t($ => $.workspace.cannotInsert), type: 'error' });
}

async function transfer(operation: 'duplicate' | 'copy' | 'move', path: string, root: string | null, toast: Toast) {
  const moving = operation === 'move';
  try {
    if (operation === 'duplicate') {
      const copy = await store().duplicateEntryInWorkspace(path, root);
      toast({ body: t($ => $.workspace.duplicated, { name: getFileNameFromPath(copy) }), uniqueID: 'ws-duplicated' });
      return;
    }
    const dest = await (moving ? store().moveEntryToFolder(path) : store().copyEntryToFolder(path));
    if (dest) toast({ body: `${moving ? t($ => $.workspace.moved) : t($ => $.workspace.copied)} ${dest}`, uniqueID: 'ws-' + operation });
  } catch (err) {
    toast({ body: t($ => $.workspace.failed, { value: moving ? t($ => $.workspace.move) : t($ => $.workspace.copy), error: String(err) }), type: 'error' });
  }
}

export function fileMenuItems(
  node: FileNode,
  root: string | null,
  origin: 'root' | 'tree' | 'recent',
  openDocument: (path: string) => void,
  toast: Toast,
) {
  const { name, path, kind } = node;
  const target = { name, path, isDir: kind === 'folder', workspaceRoot: root };
  const items: ContextMenuOption[] = [];
  if (kind === 'document') {
    items.push({ label: t($ => $.workspace.open), icon: DocumentTextIcon, onClick: () => openDocument(path) });
  } else if (kind === 'folder' && root) {
    const create = (kind: 'file' | 'folder') => store().requestCreateEntry({
      kind, parentDir: path, parentName: name, workspaceRoot: root,
    });
    items.push(
      { label: t($ => $.workspace.newFile), icon: DocumentPlusIcon, onClick: () => create('file') },
      { label: t($ => $.dialogs.newDirectory), icon: FolderPlusIcon, onClick: () => create('folder') },
      { label: t($ => $.workspace.refresh), icon: ArrowPathIcon, onClick: () => void store().refreshWorkspaceTree(root) },
    );
  } else if (root && isAttachment(kind)) {
    items.push(
      { label: t($ => $.workspace.openWith), icon: ArrowTopRightOnSquareIcon, onClick: () => void openAttachment(node, root, toast) },
      {
        label: kind === 'image' ? t($ => $.workspace.insertImage) : t($ => $.workspace.insertLink),
        icon: kind === 'image' ? PhotoIcon : LinkIcon,
        onClick: () => insertAttachment(node, toast),
      },
    );
  }
  if (origin === 'recent') {
    items.push({
      label: t($ => $.workspace.removeRecent),
      icon: XMarkIcon,
      onClick: () => {
        store().removeRecentFile(path);
        toast({ body: t($ => $.workspace.removedRecent), uniqueID: 'remove-recent' });
      },
    });
  }
  if (items.length) items.push(divider);
  items.push(...locationItems(path, origin === 'root' ? null : root, toast), divider);
  if (origin === 'root') {
    items.push({ label: t($ => $.workspace.removeWorkspace), icon: XMarkIcon, onClick: () => store().requestRemoveWorkspace(path) });
    return items;
  }
  items.push(
    { label: t($ => $.editor.rename), icon: PencilIcon, onClick: () => store().requestRenameEntry(target) },
    { label: t($ => $.workspace.duplicate), icon: DocumentDuplicateIcon, onClick: () => void transfer('duplicate', path, root, toast) },
    { label: t($ => $.workspace.copyTo), icon: FolderArrowDownIcon, onClick: () => void transfer('copy', path, root, toast) },
    { label: t($ => $.workspace.moveTo), icon: ArrowRightStartOnRectangleIcon, onClick: () => void transfer('move', path, root, toast) },
    divider,
    {
      label: target.isDir ? t($ => $.workspace.deleteFolder) : t($ => $.workspace.deleteFile),
      icon: TrashIcon,
      variant: 'destructive',
      onClick: () => store().requestDeleteEntry(target),
    },
  );
  return items;
}
