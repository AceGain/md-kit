import { useState, type KeyboardEvent } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Kbd } from '@astryxdesign/core/Kbd';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { PencilIcon } from '@heroicons/react/24/outline';
import { ExclamationCircleIcon } from '@heroicons/react/24/solid';
import {
  DEFAULT_SHORTCUTS, SHORTCUT_IDS, SHORTCUT_LABELS, readShortcut, shortcutError,
  type ShortcutId,
} from '../lib/shortcuts';
import { useEditorStore } from '../store/useEditorStore';

export function ShortcutSettings() {
  const shortcuts = useEditorStore((s) => s.settings.shortcuts);
  const updateSettings = useEditorStore((s) => s.updateSettings);
  const [editing, setEditing] = useState<ShortcutId | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const customized = SHORTCUT_IDS.some((id) => shortcuts[id] !== DEFAULT_SHORTCUTS[id]);
  const error = draft === null
    ? '请按 Ctrl、Alt、Cmd 组合键或 F1–F12。'
    : editing && shortcutError(shortcuts, editing, draft);
  const canSave = editing && draft !== null && !error && draft !== shortcuts[editing];

  function save() {
    if (!editing || draft === null || !canSave) return;
    updateSettings({ shortcuts: { ...shortcuts, [editing]: draft } });
    setEditing(null);
  }

  function record(event: KeyboardEvent) {
    if ((event.key === 'Tab' && !event.ctrlKey) || event.key === 'Escape' || event.nativeEvent.isComposing) return;
    const unmodified = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
    if (unmodified && (event.key === 'Enter' || event.key === ' ')) {
      if (event.target instanceof Element && event.target.closest('button')) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        save();
        return;
      }
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || ['Control', 'Meta', 'Shift', 'Alt', 'AltGraph'].includes(event.key)) return;
    setDraft(readShortcut(event.nativeEvent));
  }

  return (
    <VStack gap={4}>
      <HStack hAlign="between" vAlign="center" gap={2}>
        <Heading level={2}>快捷键</Heading>
        <Button
          label="恢复全部默认快捷键"
          variant="secondary"
          size="sm"
          isDisabled={!customized}
          onClick={() => setResetOpen(true)}
        />
      </HStack>
      <VStack gap={0}>
        {SHORTCUT_IDS.map((id) => (
          <VStack key={id} gap={0}>
            <HStack hAlign="between" vAlign="center" gap={2} paddingBlock={2}>
              <Text type="body">{SHORTCUT_LABELS[id]}</Text>
              <HStack vAlign="center" gap={2}>
                {shortcuts[id] ? <Kbd keys={shortcuts[id]} /> : <Text color="secondary">未绑定</Text>}
                <IconButton
                  label={`修改「${SHORTCUT_LABELS[id]}」快捷键`}
                  tooltip="修改快捷键"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={PencilIcon} size="sm" />}
                  onClick={() => {
                    setDraft(shortcuts[id]);
                    setEditing(id);
                  }}
                />
              </HStack>
            </HStack>
            <Divider />
          </VStack>
        ))}
      </VStack>
      <Dialog
        isOpen={editing !== null}
        onOpenChange={(open) => { if (!open) setEditing(null); }}
        onKeyDownCapture={record}>
        <DialogHeader
          title={editing ? `修改「${SHORTCUT_LABELS[editing]}」快捷键` : '修改快捷键'}
          onOpenChange={(open) => { if (!open) setEditing(null); }}
        />
        <VStack gap={4} padding={4}>
          <VStack gap={3} paddingBlock={2}>
            <HStack hAlign="center" vAlign="center" aria-live="polite">
              {draft ? <Kbd keys={draft} /> : <Text type="supporting">{draft === null ? '等待按键' : '未绑定'}</Text>}
            </HStack>
            <HStack hAlign="center" vAlign="center" gap={1.5} role={error ? 'alert' : undefined}>
              {error && (
                <Icon icon={ExclamationCircleIcon} color="error" size="sm" aria-hidden />
              )}
              <Text type="supporting" color={error ? 'primary' : 'secondary'}>
                {error || '按下新的组合键，按 Esc 取消。'}
              </Text>
            </HStack>
          </VStack>
          <HStack hAlign="between" gap={2}>
            <HStack gap={1}>
              <Button label="清除" size="sm" variant="ghost" isDisabled={draft === ''} onClick={() => setDraft('')} />
              <Button label="恢复默认" size="sm" variant="ghost"
                isDisabled={!editing || draft === DEFAULT_SHORTCUTS[editing]}
                onClick={() => editing && setDraft(DEFAULT_SHORTCUTS[editing])} />
            </HStack>
            <HStack gap={2}>
              <Button label="取消" size="sm" onClick={() => setEditing(null)} />
              <Button label="保存" size="sm" variant="primary" isDisabled={!canSave} onClick={save} />
            </HStack>
          </HStack>
        </VStack>
      </Dialog>
      <AlertDialog
        isOpen={resetOpen}
        onOpenChange={setResetOpen}
        title="恢复全部默认快捷键？"
        description="所有自定义快捷键会恢复为默认组合，其他设置保持不变。"
        cancelLabel="取消"
        actionLabel="恢复默认"
        actionVariant="primary"
        onAction={() => {
          updateSettings({ shortcuts: DEFAULT_SHORTCUTS });
          setResetOpen(false);
        }}
      />
    </VStack>
  );
}
