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
import { getFileNameFromPath, openWorkspaceAttachment } from '../lib/tauri';
import { attachmentUrl, isAttachment, relativeFilePath } from '../lib/workspaceFiles';
import { useEditorStore } from '../store/useEditorStore';
import type { FileNode } from '../types/editor';

type Toast = ReturnType<typeof useToast>;
const store = useEditorStore.getState;
const divider = { type: 'divider' } as const;

export function FileMenuButton({ name, items }: { name: string; items: ContextMenuOption[] }) {
  return (
    <DropdownMenu
      alignment="end"
      menuWidth="14rem"
      items={items}
      renderTrigger={props => (
        <IconButton
          {...props}
          label={`${name} 更多操作`}
          tooltip="更多操作"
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
      toast({ body: '已复制路径', uniqueID: 'ws-copy-path' });
    } catch {
      toast({ body: '无法写入剪贴板', type: 'error' });
    }
  };
  const items: ContextMenuOption[] = [
    {
      label: '在文件管理器中显示',
      icon: FolderOpenIcon,
      onClick: () => void revealItemInDir(path).catch(err =>
        toast({ body: `无法显示文件位置：${String(err)}`, type: 'error' })),
    },
    { label: '复制绝对路径', icon: ClipboardIcon, onClick: () => void copy(path) },
  ];
  const relative = root && relativeFilePath(root, path);
  if (relative) {
    items.push({ label: '复制相对路径', icon: LinkIcon, onClick: () => void copy(relative) });
  }
  return items;
}

export async function openAttachment(node: FileNode, root: string, toast: Toast) {
  try {
    if (isAttachment(node.kind)) await openWorkspaceAttachment(root, node.path);
    else await revealItemInDir(node.path);
  } catch (err) {
    toast({ body: `无法打开「${node.name}」：${String(err)}`, type: 'error' });
  }
}

function insertAttachment(node: FileNode, toast: Toast) {
  const { activeTabId, viewMode, tabs } = store();
  const document = tabs.find(tab => tab.id === activeTabId)?.filePath;
  if (!document) {
    toast({ body: '请先保存当前文档，再插入相对路径。' });
    return;
  }
  const url = attachmentUrl(document, node.path);
  if (!url) {
    toast({ body: '文档与附件位于不同磁盘，无法生成相对路径。' });
    return;
  }
  const target = getEditorActionTarget(activeTabId, viewMode);
  const action = node.kind === 'image' ? 'image' : 'link';
  try {
    if (target?.run(action, { url, text: target.selectedText() || node.name })) return;
  } catch (err) {
    toast({ body: `插入失败：${String(err)}`, type: 'error' });
    return;
  }
  toast({ body: '当前位置无法插入附件', type: 'error' });
}

async function transfer(operation: 'duplicate' | 'copy' | 'move', path: string, root: string | null, toast: Toast) {
  const moving = operation === 'move';
  try {
    if (operation === 'duplicate') {
      const copy = await store().duplicateEntryInWorkspace(path, root);
      toast({ body: `已复制为「${getFileNameFromPath(copy)}」`, uniqueID: 'ws-duplicated' });
      return;
    }
    const dest = await (moving ? store().moveEntryToFolder(path) : store().copyEntryToFolder(path));
    if (dest) toast({ body: `${moving ? '已移动到' : '已复制到'} ${dest}`, uniqueID: 'ws-' + operation });
  } catch (err) {
    toast({ body: `${moving ? '移动' : '复制'}失败：${String(err)}`, type: 'error' });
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
    items.push({ label: '打开', icon: DocumentTextIcon, onClick: () => openDocument(path) });
  } else if (kind === 'folder' && root) {
    const create = (kind: 'file' | 'folder') => store().requestCreateEntry({
      kind, parentDir: path, parentName: name, workspaceRoot: root,
    });
    items.push(
      { label: '新建文件', icon: DocumentPlusIcon, onClick: () => create('file') },
      { label: '新建目录', icon: FolderPlusIcon, onClick: () => create('folder') },
      { label: '刷新目录', icon: ArrowPathIcon, onClick: () => void store().refreshWorkspaceTree(root) },
    );
  } else if (root && isAttachment(kind)) {
    items.push(
      { label: '使用系统默认应用打开', icon: ArrowTopRightOnSquareIcon, onClick: () => void openAttachment(node, root, toast) },
      {
        label: kind === 'image' ? '插入图片到当前文档' : '插入链接到当前文档',
        icon: kind === 'image' ? PhotoIcon : LinkIcon,
        onClick: () => insertAttachment(node, toast),
      },
    );
  }
  if (origin === 'recent') {
    items.push({
      label: '从最近移除',
      icon: XMarkIcon,
      onClick: () => {
        store().removeRecentFile(path);
        toast({ body: '已从最近记录移除，本地文件已保留', uniqueID: 'remove-recent' });
      },
    });
  }
  if (items.length) items.push(divider);
  items.push(...locationItems(path, origin === 'root' ? null : root, toast), divider);
  if (origin === 'root') {
    items.push({ label: '从工作空间移除', icon: XMarkIcon, onClick: () => store().requestRemoveWorkspace(path) });
    return items;
  }
  items.push(
    { label: '重命名', icon: PencilIcon, onClick: () => store().requestRenameEntry(target) },
    { label: '创建副本', icon: DocumentDuplicateIcon, onClick: () => void transfer('duplicate', path, root, toast) },
    { label: '复制到…', icon: FolderArrowDownIcon, onClick: () => void transfer('copy', path, root, toast) },
    { label: '移动到…', icon: ArrowRightStartOnRectangleIcon, onClick: () => void transfer('move', path, root, toast) },
    divider,
    {
      label: target.isDir ? '删除目录' : '删除文件',
      icon: TrashIcon,
      variant: 'destructive',
      onClick: () => store().requestDeleteEntry(target),
    },
  );
  return items;
}
