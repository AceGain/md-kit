import { useTranslation } from 'react-i18next';
import { memo, useMemo, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Toolbar } from '@astryxdesign/core/Toolbar';
import { OverflowList } from '@astryxdesign/core/OverflowList';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Icon } from '@astryxdesign/core/Icon';
import { Kbd } from '@astryxdesign/core/Kbd';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Divider } from '@astryxdesign/core/Divider';
import { DropdownMenu, DropdownMenuDivider, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import {
  Save, FilePenLine, Undo2, Redo2, Bold, Italic, Strikethrough, List, ListOrdered,
  Link, Image, Table2, TextQuote, SquareCode, Code, Sigma, Workflow, Minus,
  Ellipsis, ListChecks, PanelTopClose, createLucideIcon, type LucideIcon,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { ViewModeSwitch } from './ViewModeSwitch';
import { withShortcut } from '../lib/shortcuts';
import { isTauriRuntime } from '../lib/tauri';
import {
  editorActionsVersion, getEditorActionTarget, subscribeEditorActions,
  type EditorAction, type EditorActionTarget,
} from '../lib/editorActions';

const YamlFrontmatter = createLucideIcon('YamlFrontmatter', [
  ['path', { d: 'M3 4h4m3 0h4m3 0h4M3 20h4m3 0h4m3 0h4', key: 'fences' }],
  ['path', { d: 'M1 8.5 3 12l2-3.5M3 12v3.5m3 0 2-7 2 7M7 13h2M12 15.5v-7l2.5 4 2.5-4v7M20 8.5v7h3', strokeWidth: 1.55, key: 'yaml' }],
]);

interface Tool {
  action: EditorAction;
  label: string;
  icon: LucideIcon;
  extension?: 'taskLists' | 'tables' | 'math' | 'mermaid';
}

export const EditorToolbar = memo(function EditorToolbar({
  getCanvasViewport, onProperties, outlineButton,
}: { getCanvasViewport: () => HTMLElement | null; onProperties?: () => void; outlineButton: ReactNode }) {
  const { t } = useTranslation();
  const { headingOptions, groups } = useMemo(() => {
    const headingOptions = ([0, 1, 2, 3, 4, 5, 6] as const).map<{ label: string; action: EditorAction }>(level => ({
      label: level === 0 ? t($ => $.editor.paragraph) : t($ => $.editor.heading, { level }),
      action: level === 0 ? 'paragraph' : `heading${level}`,
    }));

    const groups: { tools: Tool[]; keepTogether?: boolean }[] = [
      { tools: [
        { action: 'bold', label: t($ => $.editor.bold), icon: Bold },
        { action: 'italic', label: t($ => $.editor.italic), icon: Italic },
        { action: 'strikethrough', label: t($ => $.editor.strike), icon: Strikethrough },
      ] },
      { tools: [
        { action: 'hr', label: t($ => $.editor.divider), icon: Minus },
        { action: 'blockquote', label: t($ => $.editor.quote), icon: TextQuote },
      ] },
      { tools: [
        { action: 'bulletList', label: t($ => $.editor.bullets), icon: List },
        { action: 'orderedList', label: t($ => $.editor.ordered), icon: ListOrdered },
        { action: 'taskList', label: t($ => $.editor.tasks), icon: ListChecks, extension: 'taskLists' },
      ] },
      { tools: [
        { action: 'link', label: t($ => $.editor.insertLink), icon: Link },
        { action: 'image', label: t($ => $.editor.insertImage), icon: Image },
        { action: 'table', label: t($ => $.editor.table), icon: Table2, extension: 'tables' },
      ] },
      { keepTogether: true, tools: [
        { action: 'inlineCode', label: t($ => $.editor.inlineCode), icon: Code },
        { action: 'codeBlock', label: t($ => $.editor.codeBlock), icon: SquareCode },
      ] },
      { tools: [
        { action: 'math', label: t($ => $.editor.math), icon: Sigma, extension: 'math' },
        { action: 'mermaid', label: t($ => $.editor.mermaid), icon: Workflow, extension: 'mermaid' },
      ] },
    ];
    return { headingOptions, groups };
  }, [t]);

  const showToast = useToast();
  const activeTabId = useEditorStore((s) => s.activeTabId);
  const viewMode = useEditorStore((s) => s.viewMode);
  const extensions = useEditorStore((s) => s.settings.markdown);
  const shortcuts = useEditorStore((s) => s.settings.shortcuts);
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
      if (action === 'inlineCode' && target?.selectedText().includes('\n')) {
        showToast({ body: t($ => $.editor.singleLine), uniqueID: 'toolbar-format' });
        return;
      }
      if (target && !target.run(action) && action !== 'undo' && action !== 'redo') {
        showToast({ body: t($ => $.editor.invalidFormat), uniqueID: 'toolbar-format' });
      }
    } catch (error) {
      showToast({ type: 'error', body: t($ => $.editor.actionFailed, { error: String(error) }) });
    }
  };
  const save = async (saveAs = false) => {
    try {
      const path = await saveActiveFile(saveAs);
      if (path) showToast({ body: t($ => $.editor.savedTo, { path }), uniqueID: 'save-file' });
      else if (!isTauriRuntime()) showToast({ body: t($ => $.editor.desktopSave), uniqueID: 'save-browser' });
    } catch (error) {
      showToast({ type: 'error', body: t($ => $.common.saveFailed, { error: String(error) }) });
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
          showToast({ body: t($ => $.editor.invalidInsert), uniqueID: 'toolbar-format' });
        }
      } catch (error) {
        showToast({ type: 'error', body: t($ => $.editor.insertFailed, { error: String(error) }) });
      }
    });
  };

  const available = groups.flatMap(({ tools, keepTogether }, groupIndex) => {
    const enabled = tools.filter(({ extension }) => !extension || extensions[extension]);
    if (!enabled.length) return [];
    const slots = keepTogether ? [enabled] : enabled.map(tool => [tool]);
    return slots.map((tools, index) => ({ tools, divider: groupIndex > 0 && index === 0 }));
  });
  const toolbar = useRef<HTMLDivElement>(null);
  const lane = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [menuHeight, setMenuHeight] = useState<number>();
  const [iconsOnly, setIconsOnly] = useState(false);
  const fileButtonStyle = iconsOnly ? undefined : { paddingInline: 'var(--spacing-1-5)' };
  const [endInset, setEndInset] = useState(0);
  useLayoutEffect(() => {
    const row = toolbar.current!;
    const space = lane.current!;
    const canvasViewport = getCanvasViewport();
    if (!canvasViewport) return;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const canvasBounds = canvasViewport.getBoundingClientRect();
      const bounds = space.getBoundingClientRect();
      setMenuHeight(canvasViewport.clientHeight || undefined);
      setIconsOnly(row.getBoundingClientRect().width < 55 * rem);

      // Keep tools at the toolbar's leading edge even when the document is centered.
      const end = Math.max(0, bounds.right - canvasBounds.right);
      setCompact(bounds.width - end < 10 * rem);
      setEndInset(end);
    };
    measure();
    // Collapsing action labels resizes the formatting lane itself.
    // Coalesce lane and canvas notifications before updating it.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    for (const element of [row, space, canvasViewport]) observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [getCanvasViewport]);
  const shortcut = (action: EditorAction) =>
    action === 'bold' || action === 'italic' || action === 'strikethrough' ? shortcuts[action] : '';
  const activate = (action: EditorAction) => {
    if (action === 'link' || action === 'image') openInsertDialog(action);
    else run(action);
  };

  const currentHeading = headingOptions[status?.heading ?? 0] ?? headingOptions[0];
  const headings = headingOptions.map(({ action, label }) => (
    <DropdownMenuItem key={action} label={label} onClick={() => run(action)} />
  ));
  const historyButtons = !compact && (
    <HStack key="history" gap={1} vAlign="center">
      <Divider orientation="vertical" />
      <IconButton label={t($ => $.editor.undo)} tooltip={t($ => $.editor.undoHint)} variant="ghost" isDisabled={!status?.canUndo}
        icon={<Icon icon={Undo2} size="sm" />} onClick={() => run('undo')} />
      <IconButton label={t($ => $.editor.redo)} tooltip={t($ => $.editor.redoHint)} variant="ghost" isDisabled={!status?.canRedo}
        icon={<Icon icon={Redo2} size="sm" />} onClick={() => run('redo')} />
    </HStack>
  );
  // History is the last item to the right of the formatting tools. Include
  // it in the measured overflow trigger so it stays beside the menu on resize.
  const more = (hidden: readonly { index: number }[]) => (
    <HStack gap={1} vAlign="center">
      <DropdownMenu
        alignment="end"
        menuMaxHeight={menuHeight}
        renderTrigger={(props) => (
          <IconButton {...props} label={t($ => $.editor.more)} tooltip={t($ => $.editor.more)}
            variant="ghost" icon={<Icon icon={Ellipsis} size="sm" />} />
        )}>
        {hidden.flatMap(({ index }, position) => {
          if (index === 0) return headings;
          if (index > available.length) return [];
          const { tools, divider } = available[index - 1];
          const items = tools.map(({ action, label, icon }) => (
            <DropdownMenuItem key={action} label={label} icon={icon}
              endContent={shortcut(action) && <Kbd keys={shortcut(action)} />} isDisabled={!target} onClick={() => activate(action)} />
          ));
          if (divider && position > 0) items.unshift(<DropdownMenuDivider key={`divider-${index}`} />);
          return items;
        })}
        {compact && <DropdownMenuDivider />}
        {compact && <DropdownMenuItem label={t($ => $.editor.undo)} isDisabled={!status?.canUndo} onClick={() => run('undo')} />}
        {compact && <DropdownMenuItem label={t($ => $.editor.redo)} isDisabled={!status?.canRedo} onClick={() => run('redo')} />}
      </DropdownMenu>
      {historyButtons}
    </HStack>
  );

  return (
    <>
      <Toolbar
        ref={toolbar}
        label={t($ => $.editor.toolbar)}
        size="sm"
        gap={iconsOnly ? 1.5 : 2}
        className="mdkit-editor-toolbar"
        dividers={['bottom']}
        onMouseDown={(event) => { if (event.currentTarget.contains(event.target as Node)) event.preventDefault(); }}
        startContent={
          <>
            <HStack ref={lane} vAlign="center" style={{ flex: '1 1 0%', minWidth: 0, contain: 'inline-size' }}>
              <HStack gap={1} vAlign="center" style={{ minWidth: 0, marginInlineEnd: endInset }}>
                {onProperties && (
                  <>
                    <IconButton label={t($ => $.properties.title)} aria-haspopup="dialog" onClick={onProperties}
                      tooltip={withShortcut(t($ => $.editor.properties), shortcuts.properties)}
                      variant="ghost" icon={<Icon icon={YamlFrontmatter} size="md" />} />
                    {!compact && <Divider orientation="vertical" />}
                  </>
                )}
                <OverflowList
                  gap={1}
                  style={{ overflow: 'visible' }}
                  overflowRenderer={more}>
                  <DropdownMenu key="heading" button={{
                    label: currentHeading.label,
                    variant: 'ghost',
                    isDisabled: !target,
                    // All labels share one grid cell so OverflowList always measures the widest.
                    children: (
                      <Text type="inherit" color="inherit" aria-hidden="true"
                        style={{ display: 'grid', justifyItems: 'start' }}>
                        {headingOptions.map(option => (
                          <Text key={option.action} type="inherit" color="inherit" textWrap="nowrap"
                            style={{ gridArea: '1 / 1', visibility: option === currentHeading ? undefined : 'hidden' }}>
                            {option.label}
                          </Text>
                        ))}
                      </Text>
                    ),
                  }}>
                    {headings}
                  </DropdownMenu>
                  {available.map(({ tools, divider }) => {
                    const buttons = tools.map(({ action, label, icon }) => (
                      <IconButton key={action} label={label} tooltip={withShortcut(label, shortcut(action))}
                        variant={status?.[action] ? 'secondary' : 'ghost'} aria-pressed={status?.[action]}
                        isDisabled={!target} icon={<Icon icon={icon} size="sm" />}
                        onClick={() => activate(action)} />
                    ));
                    if (!divider && buttons.length === 1) return buttons[0];
                    return (
                      <HStack key={tools[0].action} gap={1} vAlign="center">
                        {divider && <Divider orientation="vertical" />}
                        {buttons}
                      </HStack>
                    );
                  })}
                  {historyButtons}
                </OverflowList>
              </HStack>
            </HStack>
            <HStack role="group" aria-label={t($ => $.editor.view)} gap={iconsOnly ? 1 : 1.5} vAlign="center">
              <ViewModeSwitch compact={iconsOnly} />
              {outlineButton}
            </HStack>
            <Divider orientation="vertical" />
            <HStack role="group" aria-label={t($ => $.editor.fileActions)} gap={1} vAlign="center">
              <Button label={t($ => $.editor.save)} variant="ghost" isIconOnly={iconsOnly} style={fileButtonStyle}
                tooltip={withShortcut(t($ => $.editor.save), shortcuts.save)}
                icon={<Icon icon={Save} size="sm" />} onClick={() => void save()} />
              <Button label={t($ => $.dialogs.saveAs)} variant="ghost" isIconOnly={iconsOnly} style={fileButtonStyle}
                tooltip={withShortcut(t($ => $.dialogs.saveAs), shortcuts.saveAs)}
                icon={<Icon icon={FilePenLine} size="sm" />} onClick={() => void save(true)} />
            </HStack>
            <Divider orientation="vertical" />
            <IconButton label={t($ => $.editor.hideToolbar)} tooltip={t($ => $.editor.hideHint)} variant="ghost"
              icon={<Icon icon={PanelTopClose} size="sm" />} onClick={() => updateSettings({ showEditorToolbar: false })} />
          </>
        }
      />
      <Dialog isOpen={dialog !== null} onOpenChange={(open) => { if (!open) setDialog(null); }} purpose="form">
        <DialogHeader title={dialog === 'image' ? t($ => $.editor.insertImage) : t($ => $.editor.insertLink)} onOpenChange={(open) => { if (!open) setDialog(null); }} />
        <VStack gap={4} padding={4}>
          <TextInput label={dialog === 'image' ? t($ => $.editor.imageUrl) : t($ => $.editor.linkUrl)} value={url} onChange={setUrl}
            description={dialog === 'image' ? t($ => $.editor.imageHint) : undefined}
            hasAutoFocus width="100%" onEnter={submitInsert} />
          <TextInput label={dialog === 'image' ? t($ => $.editor.caption) : t($ => $.editor.linkText)} value={text} onChange={setText}
            width="100%" onEnter={submitInsert} />
          <HStack gap={2} hAlign="end">
            <Button label={t($ => $.dialogs.cancel)} onClick={() => setDialog(null)} />
            <Button label={t($ => $.editor.insert)} variant="primary" isDisabled={!url.trim()} onClick={submitInsert} />
          </HStack>
        </VStack>
      </Dialog>
    </>
  );
});
