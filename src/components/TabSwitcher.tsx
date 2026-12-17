import { useTranslation } from 'react-i18next';
import { useEffect, useRef, useState } from 'react';
import { DropdownMenu, DropdownMenuGroup, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { CheckIcon, ChevronDownIcon, DocumentTextIcon, MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import type { TabLabel } from '../store/useEditorStore';

interface TabSwitcherProps {
  tabs: TabLabel[];
  hidden: ReadonlySet<string>;
  activeId: string | null;
  onSelect: (id: string) => void;
}

export function TabSwitcher({ tabs, hidden, activeId, onSelect }: TabSwitcherProps) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const matches: [TabLabel[], TabLabel[]] = [[], []];
  const term = query.trim().toLowerCase().replace(/\\/g, '/');
  for (const tab of tabs) {
    const name = tab.title.toLowerCase();
    if (name.includes(term) || tab.filePath?.toLowerCase().replace(/\\/g, '/').includes(term)) {
      matches[hidden.has(tab.id) ? 0 : 1].push(tab);
    }
  }
  const first = matches[0][0] ?? matches[1][0];
  function choose(id: string) {
    setOpen(false);
    setQuery('');
    if (id !== activeId) onSelect(id);
  }

  return (
    <DropdownMenu
      isMenuOpen={open}
      onOpenChange={next => { setOpen(next); if (!next) setQuery(''); }}
      alignment="end"
      menuWidth="20rem"
      menuMaxHeight={window.innerHeight * 0.7}
      renderTrigger={props => (
        <IconButton {...props} label={t($ => $.editor.allTabs)} tooltip={t($ => $.editor.hiddenTabs, { size: hidden.size })}
          variant="ghost" size="sm" icon={<Icon icon={ChevronDownIcon} size="xsm" />} />
      )}
      header={
        <VStack padding={2}>
          <TextInput
            ref={input}
            label={t($ => $.editor.searchTabs)}
            isLabelHidden
            placeholder={t($ => $.editor.tabPlaceholder)}
            startIcon={MagnifyingGlassIcon}
            size="sm"
            hasClear
            value={query}
            onChange={setQuery}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === 'Enter') {
                event.preventDefault();
                event.stopPropagation();
                if (first) choose(first.id);
                return;
              }
              if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
              event.preventDefault();
              const rows = event.currentTarget.closest('[role="dialog"]')?.querySelectorAll<HTMLElement>('[role="menuitem"]');
              if (rows?.length) rows[event.key === 'ArrowDown' ? 0 : rows.length - 1].focus();
            }}
          />
        </VStack>
      }>
      {matches.map((group, index) => group.length > 0 && (
        <DropdownMenuGroup key={index} title={index === 0 ? t($ => $.editor.collapsed) : t($ => $.editor.visible)}>
          {group.map(tab => (
            <DropdownMenuItem
              key={tab.id}
              aria-current={tab.id === activeId || undefined}
              icon={tab.id === activeId ? CheckIcon : DocumentTextIcon}
              label={
                <Text type="inherit" color="inherit" maxLines={1} hasTruncateTooltip="below"
                  className="mdkit-folded-tab-title">{tab.title}</Text>
              }
              description={tab.directory && (
                <Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip="below"
                  className="mdkit-folded-tab-title">{tab.directory}</Text>
              )}
              endContent={tab.dirty && <StatusDot variant="accent" label={t($ => $.editor.unsaved)} />}
              onClick={() => choose(tab.id)}
            />
          ))}
        </DropdownMenuGroup>
      ))}
      {!first && <DropdownMenuItem label={t($ => $.editor.noTabs)} isDisabled />}
    </DropdownMenu>
  );
}
