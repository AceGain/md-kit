import { memo, useRef, useState, useSyncExternalStore } from 'react';
import { Toolbar } from '@astryxdesign/core/Toolbar';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Icon } from '@astryxdesign/core/Icon';
import { Kbd } from '@astryxdesign/core/Kbd';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Divider } from '@astryxdesign/core/Divider';
import { DropdownMenu, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import {
  Save, Undo2, Redo2, Bold, Italic, Strikethrough, List, ListOrdered,
  Link, Image, Plus, PanelTopClose,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { isTauriRuntime } from '../lib/tauri';
import {
  editorActionsVersion, getEditorActionTarget, subscribeEditorActions,
  type EditorAction, type EditorActionTarget,
} from '../lib/editorActions';

export const EditorToolbar = memo(function EditorToolbar() {
  const showToast = useToast();
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const viewMode = useEditorStore((s) => s.viewMode);
  const extensions = useEditorStore((s) => s.settings.markdown);
  const saveActiveFile = useEditorStore((s) => s.saveActiveFile);
  const updateSettings = useEditorStore((s) => s.updateSettings);
  useSyncExternalStore(subscribeEditorActions, editorActionsVersion);
  const target = getEditorActionTarget(activeTabId, viewMode);
  const status = target?.status();
  const [dialog, setDialog] = useState<'link' | 'image' | null>(null);
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const dialogTarget = useRef<{ tabId: string | null; target: EditorActionTarget } | null>(null);

  const run = (action: EditorAction) => {
    try {
      if (target && !target.run(action) && action !== 'undo' && action !== 'redo') {
        showToast({ body: '当前位置无法应用此格式，请先将光标移到正文中', uniqueID: 'toolbar-format' });
      }
    } catch (error) {
      showToast({ type: 'error', body: `操作失败：${String(error)}` });
    }
  };
  const save = async (saveAs = false) => {
    try {
      const path = await saveActiveFile(saveAs);
      if (path) showToast({ body: `已保存到 ${path}`, uniqueID: 'save-file' });
      else if (!isTauriRuntime()) showToast({ body: '浏览器预览模式无法写入磁盘，请在桌面端保存文档', uniqueID: 'save-browser' });
    } catch (error) {
      showToast({ type: 'error', body: `保存失败：${String(error)}` });
    }
  };
  const openInsertDialog = (kind: 'link' | 'image') => {
    if (!target) return;
    dialogTarget.current = { tabId: activeTabId, target };
    setText(target.selectedText());
    setUrl('');
    setDialog(kind);
  };
  const submitInsert = () => {
    const captured = dialogTarget.current;
    if (!dialog || !url.trim() || captured?.tabId !== activeTabId) return;
    const kind = dialog;
    setDialog(null);
    // Let the dialog restore focus before returning it to the editor selection.
    requestAnimationFrame(() => {
      if (useEditorStore.getState().activeTabId !== captured.tabId) return;
      try {
        if (!captured.target.run(kind, { url, text })) {
          showToast({ body: '当前位置无法插入，请先将光标移到正文中', uniqueID: 'toolbar-format' });
        }
      } catch (error) {
        showToast({ type: 'error', body: `插入失败：${String(error)}` });
      }
    });
  };

  return (
    <>
      <Toolbar
        label="编辑工具栏"
        size="sm"
        className="mdkit-editor-toolbar"
        dividers={['bottom']}
        onMouseDown={(event) => { event.preventDefault(); }}
        startContent={
          <HStack gap={1} vAlign="center" className="mdkit-editor-tools" width="100%">
            <DropdownMenu button={{ label: '保存', icon: <Icon icon={Save} size="sm" />, variant: 'ghost' }}>
              <DropdownMenuItem label="保存" endContent={<Kbd keys="Ctrl+S" />} onClick={() => void save()} />
              <DropdownMenuItem label="另存为…" endContent={<Kbd keys="Ctrl+Shift+S" />} onClick={() => void save(true)} />
            </DropdownMenu>
            <Divider orientation="vertical" />
            <IconButton label="撤销" tooltip="撤销 (Ctrl+Z)" variant="ghost" isDisabled={!status?.canUndo}
              icon={<Icon icon={Undo2} size="sm" />} onClick={() => run('undo')} />
            <IconButton label="重做" tooltip="重做 (Ctrl+Shift+Z)" variant="ghost" isDisabled={!status?.canRedo}
              icon={<Icon icon={Redo2} size="sm" />} onClick={() => run('redo')} />
            <Divider orientation="vertical" />
            <DropdownMenu button={{ label: '正文 / 标题', variant: 'ghost', isDisabled: !target }}>
              <DropdownMenuItem label="正文" onClick={() => run('paragraph')} />
              {([1, 2, 3, 4, 5, 6] as const).map((level) => (
                <DropdownMenuItem key={level} label={`标题 ${level}`} onClick={() => run(`heading${level}`)} />
              ))}
            </DropdownMenu>
            <IconButton label="加粗" tooltip="加粗" variant={status?.bold ? 'secondary' : 'ghost'}
              aria-pressed={status?.bold ?? false} isDisabled={!target}
              icon={<Icon icon={Bold} size="sm" />} onClick={() => run('bold')} />
            <IconButton label="斜体" tooltip="斜体" variant={status?.italic ? 'secondary' : 'ghost'}
              aria-pressed={status?.italic ?? false} isDisabled={!target}
              icon={<Icon icon={Italic} size="sm" />} onClick={() => run('italic')} />
            <IconButton label="删除线" tooltip="删除线" variant={status?.strikethrough ? 'secondary' : 'ghost'}
              aria-pressed={status?.strikethrough ?? false} isDisabled={!target}
              icon={<Icon icon={Strikethrough} size="sm" />} onClick={() => run('strikethrough')} />
            <IconButton label="无序列表" tooltip="无序列表" variant="ghost" isDisabled={!target}
              icon={<Icon icon={List} size="sm" />} onClick={() => run('bulletList')} />
            <IconButton label="有序列表" tooltip="有序列表" variant="ghost" isDisabled={!target}
              icon={<Icon icon={ListOrdered} size="sm" />} onClick={() => run('orderedList')} />
            <Divider orientation="vertical" />
            <IconButton label="插入链接" tooltip="插入链接" variant="ghost" isDisabled={!target}
              icon={<Icon icon={Link} size="sm" />} onClick={() => openInsertDialog('link')} />
            <IconButton label="插入图片" tooltip="插入图片" variant="ghost" isDisabled={!target}
              icon={<Icon icon={Image} size="sm" />} onClick={() => openInsertDialog('image')} />
            <DropdownMenu button={{ label: '插入', icon: <Icon icon={Plus} size="sm" />, variant: 'ghost', isDisabled: !target }}>
              {extensions.tables && <DropdownMenuItem label="表格" onClick={() => run('table')} />}
              <DropdownMenuItem label="引用" onClick={() => run('blockquote')} />
              <DropdownMenuItem label="代码块" onClick={() => run('codeBlock')} />
              <DropdownMenuItem label="行内代码" onClick={() => run('inlineCode')} />
              {extensions.math && <DropdownMenuItem label="公式" onClick={() => run('math')} />}
              {extensions.mermaid && <DropdownMenuItem label="Mermaid 图表" onClick={() => run('mermaid')} />}
              <DropdownMenuItem label="分割线" onClick={() => run('hr')} />
            </DropdownMenu>
            <IconButton label="隐藏编辑工具栏" tooltip="隐藏工具栏（可在设置中恢复）" variant="ghost"
              style={{ marginInlineStart: 'auto' }}
              icon={<Icon icon={PanelTopClose} size="sm" />} onClick={() => updateSettings({ showEditorToolbar: false })} />
          </HStack>
        }
      />
      <Dialog isOpen={dialog !== null} onOpenChange={(open) => { if (!open) setDialog(null); }} purpose="form">
        <DialogHeader title={dialog === 'image' ? '插入图片' : '插入链接'} onOpenChange={(open) => { if (!open) setDialog(null); }} />
        <VStack gap={4} padding={4}>
          <TextInput label={dialog === 'image' ? '图片地址或路径' : '链接地址'} value={url} onChange={setUrl}
            description={dialog === 'image' ? '支持网络地址和相对当前文档的本地图片路径' : undefined}
            hasAutoFocus width="100%" onEnter={submitInsert} />
          <TextInput label={dialog === 'image' ? '图片说明' : '链接文字'} value={text} onChange={setText}
            width="100%" onEnter={submitInsert} />
          <HStack gap={2} hAlign="end">
            <Button label="取消" onClick={() => setDialog(null)} />
            <Button label="插入" variant="primary" isDisabled={!url.trim()} onClick={submitInsert} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
});
