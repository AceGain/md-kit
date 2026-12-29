import { useTranslation } from 'react-i18next';
import { t, formatList, locale } from '../i18n/index.ts';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { memo, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Stack';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import {
  CalendarClock, CalendarDays, ChevronDown, ChevronRight, CircleAlert, Code,
  Hash, List, Pencil, Plus, Tags, ToggleLeft, Trash2, Type,
} from 'lucide-react';
import {
  editProperty, parseFrontmatter, propertyKind, propertyValue, yamlHeader,
  type ParsedFrontmatter, type PropertyKind,
} from '../lib/frontmatter';
import { getEditorActionTarget } from '../lib/editorActions';
import { flushEditors, useEditorStore } from '../store/useEditorStore';

const kinds = {
  text: { get label() { return t($ => $.properties.text); }, icon: Type },
  number: { get label() { return t($ => $.properties.number); }, icon: Hash },
  boolean: { get label() { return t($ => $.properties.boolean); }, icon: ToggleLeft },
  date: { get label() { return t($ => $.properties.date); }, icon: CalendarDays },
  list: { get label() { return t($ => $.properties.list); }, icon: List },
};

type Field = { name: string; kind: PropertyKind; input: string; original?: string };
type Edit = { field: Field } | { yaml: string };
export type PropertyRequest = { tabId: string; edit?: Edit; fromPreview?: boolean };
type ListProps = { parsed: ParsedFrontmatter; open: (edit: Edit) => void };

function propertyInfo(parsed: ParsedFrontmatter, name: string, value: unknown) {
  const kind = propertyKind(value);
  if (!kind) return {
    kind, icon: Code, label: t($ => $.properties.editSourceName, { name }),
    display: value == null ? '' : JSON.stringify(value), edit: { yaml: parsed.rawYaml },
  };
  const display = Array.isArray(value) ? formatList(value.map(String)) : parsed.numberLiterals?.get(name) ?? String(value);
  const edit: Edit = { field: {
    name, original: name, kind, input: Array.isArray(value) ? value.join('\n') : display,
  } };
  const label = t($ => $.properties.editName, { name });
  let icon = kinds[kind].icon;
  if (kind === 'list' && name === 'tags') icon = Tags;
  if (kind === 'text' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(display)) icon = CalendarClock;
  return { kind, display, edit, label, icon };
}

export const YamlPreview = memo(function YamlPreview({ parsed, tabId, setRequest }: {
  parsed: ParsedFrontmatter;
  tabId: string;
  setRequest: (request: PropertyRequest) => void;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(true);
  const id = useId();
  const entries = Object.entries(parsed.data);

  function open(edit: Edit) {
    flushEditors(tabId);
    setRequest({ tabId, edit, fromPreview: true });
  }

  return (
    <VStack as="section" aria-label={t($ => $.properties.title)} className="mdkit-metadata" gap={2}>
      <HStack hAlign="between" vAlign="center" gap={1}>
        <Button label={t($ => $.properties.title)} size="sm" variant="ghost" aria-expanded={expanded}
          icon={<Icon icon={expanded ? ChevronDown : ChevronRight} size="sm" />}
          onClick={() => setExpanded(!expanded)} />
        <HStack gap={1}>
          {!parsed.parseError && (
            <IconButton label={t($ => $.properties.add)} tooltip={t($ => $.properties.add)} aria-haspopup="dialog" variant="ghost" size="sm"
              icon={<Icon icon={Plus} size="sm" color="secondary" />}
              onClick={() => open({ field: { name: '', input: '', kind: 'text' } })} />
          )}
          <IconButton label={t($ => $.properties.editYaml)} tooltip={t($ => $.properties.editYaml)} aria-haspopup="dialog"
            variant="ghost" size="sm" icon={<Icon icon={Code} size="sm" color="secondary" />}
            onClick={() => open({ yaml: parsed.rawYaml })} />
        </HStack>
      </HStack>
      {expanded && (
        parsed.parseError ? (
          <HStack paddingInline={2} gap={2} vAlign="center">
            <Icon icon={CircleAlert} color="error" size="sm" />
            <Text color="secondary">{parsed.parseError}</Text>
          </HStack>
        ) : (
          <VStack gap={0}>
            {entries.map(([name, value], index) => {
              const { kind, display, edit, label, icon } = propertyInfo(parsed, name, value);
              return (
                <HStack as="button" key={name} className="mdkit-property-row" gap={3} vAlign="start"
                  paddingInline={2} paddingBlock={1.5} aria-label={label} aria-describedby={id + index}
                  aria-haspopup="dialog" onClick={() => open(edit)}>
                  <HStack className="mdkit-property-name" gap={2} vAlign="center">
                    <Icon icon={icon} size="sm" color="secondary" />
                    <Text color="secondary">{name}</Text>
                  </HStack>
                  <HStack id={id + index} className="mdkit-property-value" gap={1} wrap="wrap">
                    {kind === 'list' && Array.isArray(value) && value.length
                      ? value.map((item, index) => <Token key={index} label={item || '—'} size="sm" />)
                      : <Text>{display || '—'}</Text>}
                  </HStack>
                </HStack>
              );
            })}
          </VStack>
        )
      )}
      <Divider />
    </VStack>
  );
});

function PropertyList({ parsed, open }: ListProps) {
  const { t } = useTranslation();
  const entries = Object.entries(parsed.data);
  const source = () => open({ yaml: parsed.rawYaml });
  if (parsed.parseError) return (
    <VStack gap={2}>
      <HStack gap={2} vAlign="center" role="alert">
        <Icon icon={CircleAlert} color="error" size="sm" />
        <Text type="supporting" wordBreak="break-word">{parsed.parseError}</Text>
      </HStack>
      <Button label={t($ => $.properties.editYaml)} size="sm" onClick={source} />
    </VStack>
  );
  return (
    <VStack gap={1}>
      {!entries.length && <VStack paddingBlock={3}><Text color="secondary">{t($ => $.properties.empty)}</Text></VStack>}
      {entries.map(([name, value]) => {
        const { kind, display, edit, label, icon } = propertyInfo(parsed, name, value);
        return (
          <HStack key={name} gap={2} vAlign="center">
            <Icon icon={icon} color="secondary" size="sm" />
            <VStack width="28%" style={{ minWidth: 0 }}><Text maxLines={1} color="secondary">{name}</Text></VStack>
            <StackItem size="fill" style={{ minWidth: 0 }}>
              <Text maxLines={1} wordBreak="break-word">{kind ? display || '—' : t($ => $.properties.editSource)}</Text>
            </StackItem>
            <IconButton label={label} tooltip={label} size="sm" variant="ghost"
              icon={<Icon icon={kind ? Pencil : Code} size="sm" />} onClick={() => open(edit)} />
          </HStack>
        );
      })}
      {!!entries.length && <Divider />}
      <HStack>
        <Button label={t($ => $.properties.add)} icon={<Icon icon={Plus} size="sm" />} size="sm" variant="ghost"
          onClick={() => open({ field: { name: '', input: '', kind: 'text' } })} />
      </HStack>
    </VStack>
  );
}

function FieldForm({ field, update, submit }: {
  field: Field; update: (field: Field) => void; submit: () => void;
}) {
  const { t } = useTranslation();
  const options = Object.entries(kinds).map(([value, { label }]) => ({ value, label }));
  const { input, kind } = field;
  const change = (input: string) => update({ ...field, input });
  function submitOnEnter(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
    // Closing restores focus to the property button before Chromium dispatches keypress.
    event.preventDefault();
    submit();
  }
  return (
    <VStack gap={3}>
      <HStack gap={2} vAlign="end">
        <StackItem size="fill" style={{ minWidth: 0 }}>
          <TextInput label={t($ => $.properties.name)} width="100%" value={field.name} hasAutoFocus={!field.original}
            onChange={name => update({ ...field, name })} onKeyDown={submitOnEnter} />
        </StackItem>
        <Selector label={t($ => $.properties.type)} value={kind} options={options} isDisabled={field.original !== undefined}
          onChange={kind => update({ ...field, kind: kind as PropertyKind, input: kind === 'boolean' ? 'false' : '' })} />
      </HStack>
      {kind === 'boolean' ? (
        <Switch label={t($ => $.properties.value)} value={input === 'true'} onChange={checked => change(String(checked))} />
      ) : kind === 'list' || input.includes('\n') ? (
        <TextArea width="100%" label={t($ => $.properties.value)} description={kind === 'list' ? t($ => $.properties.onePerLine) : undefined}
          value={input} onChange={change} rows={5} />
      ) : (
        <TextInput label={t($ => $.properties.value)} width="100%" value={input} onChange={change} onKeyDown={submitOnEnter}
          hasAutoFocus={!!field.original} placeholder={kind === 'date' ? 'YYYY-MM-DD' : undefined} />
      )}
    </VStack>
  );
}

interface PanelProps {
  parsed: ParsedFrontmatter;
  tabId: string;
  request: PropertyRequest | null;
  setRequest: (request: PropertyRequest | null) => void;
}

export function DocumentProperties({ parsed, tabId, request, setRequest }: PanelProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Edit>();
  const [error, setError] = useState('');
  const [discard, setDiscard] = useState(false);
  const edit = draft ?? request?.edit;
  const originalYaml = useRef(parsed.rawYaml);
  const attempt = useRef(0);
  // A late reply must never mutate a different draft, tab, or closed dialog.
  useLayoutEffect(() => () => { attempt.current++; }, [request, edit, tabId, discard]);
  useLayoutEffect(() => {
    if (!edit) originalYaml.current = parsed.rawYaml;
  }, [edit, parsed.rawYaml]);
  const field = edit && 'field' in edit ? edit.field : undefined;
  const source = edit && 'yaml' in edit ? edit.yaml : undefined;
  const title = source !== undefined ? t($ => $.properties.yaml) : field ? field.original === undefined ? t($ => $.properties.add) : t($ => $.properties.edit) : t($ => $.properties.title);
  const dirty = draft && JSON.stringify(draft) !== JSON.stringify(request?.edit);

  function show(next: PropertyRequest | null) {
    setError('');
    setDraft(undefined);
    setDiscard(false);
    setRequest(next);
  }
  function toggle(open: boolean) {
    if (discard || open === !!request) return;
    if (!open && dirty) setDiscard(true);
    else show(open ? { tabId } : null);
  }
  const finishEdit = () => show(request?.fromPreview ? null : { tabId });
  async function apply(remove = false) {
    const ticket = ++attempt.current;
    if (!remove && !dirty && field?.original !== undefined) return finishEdit();
    try {
      flushEditors(tabId);
      const store = useEditorStore.getState();
      const tab = store.tabs.find(t => t.id === tabId);
      if (!tab || store.activeTabId !== tabId) return;
      const current = parseFrontmatter(tab.content);
      if (current.rawYaml !== originalYaml.current) throw new Error(t($ => $.properties.changed));
      const before = tab.content.slice(0, tab.content.length - current.body.length);
      let after = before;
      if (field) {
        const name = remove ? field.original! : field.name.trim();
        if (isTauri()) {
          after = await invoke<string>('edit_document_header', {
            edit: { kind: 'form', header: before, key: name, original: field.original,
              fieldType: field.kind, input: remove ? undefined : field.input },
            lang: locale(),
          });
        } else {
          if (!remove && name !== field.original && Object.prototype.hasOwnProperty.call(current.data, name)) throw new Error(t($ => $.properties.duplicate));
          const keepNumber = field.kind === 'number' && field.original !== undefined &&
            current.numberLiterals?.get(field.original) === field.input;
          const value = remove ? undefined : keepNumber ? current.data[field.original!] : propertyValue(field.kind, field.input);
          const replaceNumber = field.kind === 'number' && !keepNumber;
          const next = editProperty(current, name, value, field.original, replaceNumber);
          after = next.slice(0, next.length - current.body.length);
        }
      } else if (source !== undefined) {
        const header = isTauri() ? await invoke<string>('edit_document_header', {
          edit: { kind: 'yaml', source, fenceAtEof: !!current.fenceAtEof }, lang: locale(),
        }) : yamlHeader(source, current.fenceAtEof);
        if (source !== current.rawYaml) after = header;
      }
      if (ticket !== attempt.current) return;
      const latest = useEditorStore.getState();
      if (latest.activeTabId !== tabId || latest.viewMode !== store.viewMode ||
          latest.tabs.find(item => item.id === tabId)?.revision !== tab.revision)
        throw new Error(t($ => $.properties.changed));
      if (after !== before && !getEditorActionTarget(tabId, store.viewMode)?.editHeader(before, after))
        throw new Error(t($ => $.properties.notReady));
      finishEdit();
    } catch (err) {
      if (ticket === attempt.current)
        setError(err instanceof Error ? err.message : typeof err === 'string' ? err : t($ => $.properties.failed));
    }
  }
  const content = (
    <VStack gap={3}>
      {source !== undefined ? (
        <TextArea label={t($ => $.properties.yaml)} isLabelHidden width="100%" value={source} rows={10}
          placeholder={t($ => $.properties.example)} hasAutoFocus onChange={yaml => { setDraft({ yaml }); setError(''); }}
          status={error ? { type: 'error', message: error } : undefined} />
      ) : field ? (
        <FieldForm field={field} update={field => { setDraft({ field }); setError(''); }} submit={() => apply()} />
      ) : (
        <VStack className="mdkit-scrollable" style={{ maxHeight: 'min(56dvh, 32rem)', overflowY: 'auto', overscrollBehavior: 'contain' }}>
          <PropertyList parsed={parsed} open={edit => show({ tabId, edit })} />
        </VStack>
      )}
      {error && field && <HStack gap={2} vAlign="center" role="alert">
        <Icon icon={CircleAlert} color="error" size="sm" /><Text type="supporting">{error}</Text>
      </HStack>}
      {edit && (
        <HStack vAlign="center" gap={2}>
          <StackItem size="fill">
            {field?.original !== undefined && <IconButton label={t($ => $.properties.delete)} tooltip={t($ => $.properties.delete)} variant="ghost"
              icon={<Icon icon={Trash2} size="sm" />} onClick={() => apply(true)} />}
          </StackItem>
          <Button label={t($ => $.dialogs.cancel)} onClick={finishEdit} />
          <Button label={t($ => $.properties.apply)} variant="primary" isDisabled={!!field && !field.name.trim()} onClick={() => apply()} />
        </HStack>
      )}
    </VStack>
  );
  return (
    <>
      <Dialog isOpen={!!request && !discard} onOpenChange={toggle} width="min(32rem, 90vw)">
        <DialogHeader title={title} onOpenChange={toggle} endContent={!edit && !parsed.parseError && (
          <Button label={t($ => $.properties.yaml)} size="sm" variant="ghost" icon={<Icon icon={Code} size="sm" />}
            onClick={() => show({ tabId, edit: { yaml: parsed.rawYaml } })} />
        )} />
        <VStack padding={4}>{content}</VStack>
      </Dialog>
      <AlertDialog isOpen={discard} onOpenChange={setDiscard} title={t($ => $.properties.discardConfirm)}
        description={t($ => $.properties.discardWarning)} cancelLabel={t($ => $.properties.continue)} actionLabel={t($ => $.properties.discard)}
        onAction={() => show(null)} />
    </>
  );
}
