import { useTranslation } from 'react-i18next';
import { useState, type KeyboardEvent } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { TextInput } from '@astryxdesign/core/TextInput';
import { SettingsGroup } from './SettingsGroup';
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
  const { t } = useTranslation();
  const shortcuts = useEditorStore((s) => s.settings.shortcuts);
  const updateSettings = useEditorStore((s) => s.updateSettings);
  const [editing, setEditing] = useState<ShortcutId | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [query, setQuery] = useState('');
  const groups: { title: string; actions: ShortcutId[] }[] = [
    { title: t($ => $.settings.shortcutApp), actions: ['palette', 'search', 'settings'] },
    { title: t($ => $.settings.shortcutFiles), actions: ['new', 'openFile', 'openFolder', 'save', 'saveAs'] },
    { title: t($ => $.settings.shortcutTabs), actions: ['cycleView', 'recentTab', 'reverseRecentTab', 'close'] },
    { title: t($ => $.settings.shortcutEdit), actions: ['bold', 'italic', 'strikethrough', 'properties'] },
  ];
  const filter = query.trim().toLowerCase().replace(/\s/g, '');
  const visible = groups.map(({ title, actions }) => ({
    title,
    actions: actions.filter(id => [title, SHORTCUT_LABELS[id], shortcuts[id] || t($ => $.settings.unbound)]
      .some(text => text.toLowerCase().replace(/\s/g, '').includes(filter))),
  })).filter(group => group.actions.length);
  const customized = SHORTCUT_IDS.some((id) => shortcuts[id] !== DEFAULT_SHORTCUTS[id]);
  const error = draft === null
    ? t($ => $.settings.shortcutHint)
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
        <Heading level={2}>{t($ => $.settings.shortcuts)}</Heading>
        <Button
          label={t($ => $.settings.resetShortcuts)}
          variant="secondary"
          size="sm"
          isDisabled={!customized}
          onClick={() => setResetOpen(true)}
        />
      </HStack>
      <TextInput label={t($ => $.settings.shortcutSearch)} isLabelHidden
        placeholder={t($ => $.settings.shortcutSearch)} value={query} onChange={setQuery}
        hasClear width="100%" />
      {visible.length === 0 && <Text color="secondary">{t($ => $.settings.noMatch)}</Text>}
      {visible.map(({ title, actions }) => (
        <SettingsGroup key={title} title={title}>
          {actions.map(id => (
            <HStack hAlign="between" vAlign="center" gap={2} key={id}>
              <Text type="body">{SHORTCUT_LABELS[id]}</Text>
              <HStack vAlign="center" gap={2}>
                {shortcuts[id] ? <Kbd keys={shortcuts[id]} /> : <Text color="secondary">{t($ => $.settings.unbound)}</Text>}
                <IconButton
                  label={t($ => $.settings.changeShortcut, { command: SHORTCUT_LABELS[id] })}
                  tooltip={t($ => $.settings.editShortcut)}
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
          ))}
        </SettingsGroup>
      ))}
      <Dialog
        isOpen={editing !== null}
        onOpenChange={(open) => { if (!open) setEditing(null); }}
        onKeyDownCapture={record}>
        <DialogHeader
          title={editing ? t($ => $.settings.changeShortcut, { command: SHORTCUT_LABELS[editing] }) : t($ => $.settings.editShortcut)}
          onOpenChange={(open) => { if (!open) setEditing(null); }}
        />
        <VStack gap={4} padding={4}>
          <VStack gap={3} paddingBlock={2}>
            <HStack hAlign="center" vAlign="center" aria-live="polite">
              {draft ? <Kbd keys={draft} /> : <Text type="supporting">{draft === null ? t($ => $.settings.waiting) : t($ => $.settings.unbound)}</Text>}
            </HStack>
            <HStack hAlign="center" vAlign="center" gap={1.5} role={error ? 'alert' : undefined}>
              {error && (
                <Icon icon={ExclamationCircleIcon} color="error" size="sm" aria-hidden />
              )}
              <Text type="supporting" color={error ? 'primary' : 'secondary'}>
                {error || t($ => $.settings.record)}
              </Text>
            </HStack>
          </VStack>
          <HStack hAlign="between" gap={2}>
            <HStack gap={1}>
              <Button label={t($ => $.settings.clear)} size="sm" variant="ghost" isDisabled={draft === ''} onClick={() => setDraft('')} />
              <Button label={t($ => $.settings.reset)} size="sm" variant="ghost"
                isDisabled={!editing || draft === DEFAULT_SHORTCUTS[editing]}
                onClick={() => editing && setDraft(DEFAULT_SHORTCUTS[editing])} />
            </HStack>
            <HStack gap={2}>
              <Button label={t($ => $.dialogs.cancel)} size="sm" onClick={() => setEditing(null)} />
              <Button label={t($ => $.editor.save)} size="sm" variant="primary" isDisabled={!canSave} onClick={save} />
            </HStack>
          </HStack>
        </VStack>
      </Dialog>
      <AlertDialog
        isOpen={resetOpen}
        onOpenChange={setResetOpen}
        title={t($ => $.settings.resetConfirm)}
        description={t($ => $.settings.resetWarning)}
        cancelLabel={t($ => $.dialogs.cancel)}
        actionLabel={t($ => $.settings.reset)}
        actionVariant="primary"
        onAction={() => {
          updateSettings({ shortcuts: DEFAULT_SHORTCUTS });
          setResetOpen(false);
        }}
      />
    </VStack>
  );
}
