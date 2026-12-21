import { families, isFamily } from '../themes/preferences';
import { languages } from '../i18n/languages';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { formatList } from '../i18n/index.ts';
import { memo, useEffect, useMemo, useRef } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Section } from '@astryxdesign/core/Section';
import { TextInput } from '@astryxdesign/core/TextInput';
import { List, ListItem } from '@astryxdesign/core/List';
import { VStack, HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Badge } from '@astryxdesign/core/Badge';
import { Icon } from '@astryxdesign/core/Icon';
import { Divider } from '@astryxdesign/core/Divider';
import { CommandPalette, CommandPaletteFooter, CommandPaletteInput } from '@astryxdesign/core/CommandPalette';
import { createStaticSource } from '@astryxdesign/core/Typeahead';
import { useToast } from '@astryxdesign/core/Toast';
import {
  MagnifyingGlassIcon,
  DocumentTextIcon,
} from '@heroicons/react/24/outline';
import { flushEditors, selectTabLabels, useEditorStore } from '../store/useEditorStore';
import { normalizeFsPath } from '../lib/workspaceFiles';
import { readShortcut, withShortcut } from '../lib/shortcuts';

interface SearchDialogProps {
  isDark: boolean;
  onProperties: () => void;
  outlineOpen: boolean;
  onToggleOutline: () => void;
}

export const SearchDialog = memo(function SearchDialog({
  isDark, onProperties, outlineOpen, onToggleOutline,
}: SearchDialogProps) {
  const { t, i18n } = useTranslation();
  const showToast = useToast();

  const isSearchOpen = useEditorStore((s) => s.isSearchOpen);
  const setSearchOpen = useEditorStore((s) => s.setSearchOpen);
  const searchQuery = useEditorStore((s) => s.searchQuery);
  const setSearchQuery = useEditorStore((s) => s.setSearchQuery);
  const searchHits = useEditorStore((s) => s.searchHits);
  const isSearching = useEditorStore((s) => s.isSearching);
  const workspaces = useEditorStore((s) => s.workspaces);
  const runWorkspaceSearch = useEditorStore((s) => s.runWorkspaceSearch);

  const isCommandPaletteOpen = useEditorStore((s) => s.isCommandPaletteOpen);
  const setCommandPaletteOpen = useEditorStore((s) => s.setCommandPaletteOpen);
  const paletteInput = useRef<HTMLInputElement>(null);

  const tabs = useEditorStore(selectTabLabels);
  const inEditor = useEditorStore(s => s.activeView === 'editor' && !!s.activeTabId);
  const recentFiles = useEditorStore((s) => s.recentFiles);
  const viewMode = useEditorStore((s) => s.viewMode);
  const settings = useEditorStore((s) => s.settings);

  const createNewTab = useEditorStore((s) => s.createNewTab);
  const selectTab = useEditorStore((s) => s.selectTab);
  const openFileViaDialog = useEditorStore((s) => s.openFileViaDialog);
  const openFileByPath = useEditorStore((s) => s.openFileByPath);
  const openWorkspaceFolder = useEditorStore((s) => s.openWorkspaceFolder);
  const saveActiveFile = useEditorStore((s) => s.saveActiveFile);
  const setViewMode = useEditorStore((s) => s.setViewMode);
  const setActiveView = useEditorStore((s) => s.setActiveView);
  const updateSettings = useEditorStore((s) => s.updateSettings);

  useEffect(() => {
    if (!isSearchOpen || !searchQuery.trim()) return;
    const timer = setTimeout(() => {
      void runWorkspaceSearch(searchQuery);
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, isSearchOpen, runWorkspaceSearch]);

  const commandItems = useMemo(() => {
    const { shortcuts } = settings;
    const commands = (t: TFunction) => [
      { id: 'cmd:new', label: withShortcut(t($ => $.commands.new), shortcuts.new), auxiliaryData: { group: t($ => $.commands.group) } },
      { id: 'cmd:open-file', label: withShortcut(t($ => $.commands.openFile), shortcuts.openFile), auxiliaryData: { group: t($ => $.commands.group) } },
      { id: 'cmd:open-folder', label: withShortcut(t($ => $.commands.openFolder), shortcuts.openFolder), auxiliaryData: { group: t($ => $.commands.group) } },
      { id: 'cmd:save', label: withShortcut(t($ => $.commands.save), shortcuts.save), auxiliaryData: { group: t($ => $.commands.group) } },
      { id: 'cmd:save-as', label: withShortcut(t($ => $.editor.saveAs), shortcuts.saveAs), auxiliaryData: { group: t($ => $.commands.group) } },
      {
        id: 'cmd:mode-wysiwyg',
        label: t($ => $.commands.preview),
        auxiliaryData: { group: t($ => $.commands.view) },
      },
      {
        id: 'cmd:mode-split',
        label: t($ => $.commands.split),
        auxiliaryData: { group: t($ => $.commands.view) },
      },
      {
        id: 'cmd:mode-source',
        label: t($ => $.commands.source),
        auxiliaryData: { group: t($ => $.commands.view) },
      },
      ...(inEditor ? [{
        id: 'cmd:toggle-outline',
        label: outlineOpen ? t($ => $.common.hideOutline) : t($ => $.common.showOutline),
        auxiliaryData: { group: t($ => $.commands.view) },
      }] : []),
      ...(settings.markdown.frontmatter && inEditor ? [{
        id: 'cmd:properties',
        label: withShortcut(t($ => $.editor.properties), shortcuts.properties),
        auxiliaryData: { group: t($ => $.commands.view) },
      }] : []),
      {
        id: 'cmd:toggle-line-numbers',
        label: settings.showSourceLineNumbers ? t($ => $.commands.hideLines) : t($ => $.commands.showLines),
        auxiliaryData: { group: t($ => $.commands.view) },
      },
      {
        id: 'cmd:toggle-split-sync',
        label: settings.splitScrollSync ? t($ => $.commands.disableSync) : t($ => $.commands.enableSync),
        auxiliaryData: { group: t($ => $.commands.view) },
      },
      {
        id: 'cmd:toggle-theme',
        label: isDark ? t($ => $.commands.light) : t($ => $.commands.dark),
        auxiliaryData: { group: t($ => $.commands.view) },
      },
      ...Object.entries(families).map(([id, name]) => ({
        id: 'theme:' + id, label: t($ => $.settings.theme) + ' · ' + name,
        auxiliaryData: { group: t($ => $.commands.view) },
      })),
      { id: 'cmd:settings', label: withShortcut(t($ => $.commands.settings), shortcuts.settings), auxiliaryData: { group: t($ => $.commands.system) } },
      { id: 'cmd:toggle-toolbar', label: settings.showEditorToolbar ? t($ => $.editor.hideToolbar) : t($ => $.commands.showToolbar), auxiliaryData: { group: t($ => $.commands.view) } },
    ];

    // Search aliases in every supported language, but show only the current one.
    const aliases = new Map<string, string[]>();
    for (const language of languages) {
      if (language.value === i18n.language) continue;
      for (const item of commands(i18n.getFixedT(language.value))) {
        const labels = aliases.get(item.id) ?? [];
        labels.push(item.label);
        aliases.set(item.id, labels);
      }
    }
    const baseCommands = commands(t).map(item => ({ ...item, aliases: aliases.get(item.id) }));

    const openTabItems = tabs.map((tab) => ({
      id: `tab:${tab.id}`,
      aliases: [tab.directory ?? ''],
      label: t($ => $.commands.switchTab, { title: tab.title, value: tab.directory ? ' · ' + tab.directory : '' }),
      auxiliaryData: { group: t($ => $.commands.tabs) },
    }));

    const recentItems = recentFiles.map((file) => ({
      id: `recent:${file.path}`,
      aliases: [file.path],
      label: t($ => $.commands.openRecent, { name: file.name }),
      auxiliaryData: { group: t($ => $.commands.recent) },
    }));

    return [...baseCommands, ...openTabItems, ...recentItems];
  }, [
    t, i18n, tabs,
    recentFiles,
    viewMode,
    outlineOpen,
    settings.shortcuts,
    settings.showEditorToolbar,
    settings.markdown.frontmatter,
    inEditor,
    settings.showSourceLineNumbers,
    settings.splitScrollSync,
    isDark,
  ]);

  const searchSource = useMemo(
    () => createStaticSource(commandItems, { keywords: item => item.aliases ?? [] }),
    [commandItems],
  );

  const handleCommandSelect = (id: string) => {
    setCommandPaletteOpen(false);
    if (id === 'cmd:new') createNewTab();
    else if (id === 'cmd:open-file') void openFileViaDialog();
    else if (id === 'cmd:open-folder') void openWorkspaceFolder();
    else if (id === 'cmd:save' || id === 'cmd:save-as') {
      void saveActiveFile(id === 'cmd:save-as').catch((err) =>
        showToast({ type: 'error', body: t($ => $.commands.saveFailed, { error: String(err) }) }),
      );
    } else if (id === 'cmd:mode-wysiwyg') setViewMode('wysiwyg');
    else if (id === 'cmd:mode-split') setViewMode('split');
    else if (id === 'cmd:mode-source') setViewMode('source');
    else if (id === 'cmd:toggle-outline') onToggleOutline();
    else if (id === 'cmd:properties') onProperties();
    else if (id === 'cmd:toggle-line-numbers')
      updateSettings({ showSourceLineNumbers: !settings.showSourceLineNumbers });
    else if (id === 'cmd:toggle-split-sync')
      updateSettings({ splitScrollSync: !settings.splitScrollSync });
    else if (id === 'cmd:toggle-theme')
      updateSettings({ colorMode: isDark ? 'light' : 'dark' });
    else if (id.startsWith('theme:')) {
      const family = id.slice(6);
      if (isFamily(family)) updateSettings({ theme: family });
    } else if (id === 'cmd:settings') setActiveView('settings');
    else if (id === 'cmd:toggle-toolbar') updateSettings({ showEditorToolbar: !settings.showEditorToolbar });
    else if (id.startsWith('tab:')) selectTab(id.slice(4));
    else if (id.startsWith('recent:')) {
      void openFileByPath(id.slice(7)).catch((err) =>
        showToast({
          body: t($ => $.commands.openFailed, { error: err instanceof Error ? err.message : String(err) }),
          type: 'error',
        }),
      );
    }
  };

  const openFullTextSearch = () => {
    const query = paletteInput.current?.value.trim() ?? '';
    setCommandPaletteOpen(false);
    setSearchOpen(true);
    setSearchQuery(query);
  };

  const handleHitClick = async (hitPath: string, line: number) => {
    try {
      const existing = tabs.find((t) => t.id === hitPath || t.filePath === hitPath);
      if (existing) selectTab(existing.id);
      else await openFileByPath(hitPath);
      flushEditors(useEditorStore.getState().activeTabId);
      const { activeTabId, viewMode, tabs: currentTabs, searchQuery: currentQuery, isSearchOpen } = useEditorStore.getState();
      if (!activeTabId || !isSearchOpen || currentQuery !== searchQuery) return;
      const active = currentTabs.find(tab => tab.id === activeTabId);
      if (!active || (active.id !== hitPath &&
          (!active.filePath || normalizeFsPath(active.filePath) !== normalizeFsPath(hitPath)))) return;
      const text = active.content.split('\n')[line - 1];
      if (!text?.toLowerCase().includes(searchQuery.trim().toLowerCase())) {
        showToast({ body: t($ => $.commands.changed) });
        await runWorkspaceSearch(searchQuery);
        return;
      }
      // Line numbers refer to raw Markdown, including YAML and fenced code.
      if (viewMode === 'wysiwyg') setViewMode('source');
      useEditorStore.setState({ searchTarget: { tabId: activeTabId, line } });
      setSearchOpen(false);
    } catch (err) {
      showToast({
        body: t($ => $.commands.resultFailed, { error: err instanceof Error ? err.message : String(err) }),
        type: 'error',
      });
    }
  };

  if (!isSearchOpen && !isCommandPaletteOpen) return null;

  return (
    <>
      <Dialog isOpen={isSearchOpen} onOpenChange={setSearchOpen} width={640}>
        <DialogHeader
          title={workspaces.length > 0 ? t($ => $.commands.workspaceSearch) : t($ => $.commands.tabSearch)}
          onOpenChange={setSearchOpen}
        />
        <Section padding={4} variant="transparent">
          <VStack gap={3}>
            <TextInput
              label={t($ => $.commands.query)}
              isLabelHidden
              hasAutoFocus
              hasClear
              width="100%"
              startIcon={MagnifyingGlassIcon}
              placeholder={t($ => $.commands.placeholder)}
              value={searchQuery}
              onChange={setSearchQuery}
            />
            <HStack hAlign="between" vAlign="center">
              <Text type="supporting" color="secondary">
                {workspaces.length > 0
                  ? t($ => $.commands.scope, { value: formatList(workspaces.map(w => w.name)), value2: workspaces.some(w => w.truncated) ? t($ => $.commands.partial) : '' })
                  : t($ => $.commands.hint)}
              </Text>
              {searchQuery.trim() && (
                <Badge
                  label={isSearching ? t($ => $.commands.searching) : t($ => $.commands.results, { count: searchHits.length })}
                  variant="neutral"
                />
              )}
            </HStack>
            <Divider />
            <VStack className="mdkit-scrollable" style={{ maxHeight: 360, overflowY: 'auto' }}>
              {!searchQuery.trim() ? (
                <Text type="supporting" color="secondary">
                  {t($ => $.commands.start)}</Text>
              ) : searchHits.length === 0 && !isSearching ? (
                <Text type="supporting" color="secondary">
                  {t($ => $.commands.empty, { query: searchQuery })}
                </Text>
              ) : (
                <List density="compact">
                  {searchHits.map((hit, i) => (
                    <ListItem
                      key={`${hit.path}-${hit.line}-${i}`}
                      label={hit.name}
                      description={t($ => $.commands.line, { line: hit.line, snippet: hit.snippet })}
                      startContent={<Icon icon={DocumentTextIcon} size="sm" />}
                      onClick={() => void handleHitClick(hit.path, hit.line)}
                    />
                  ))}
                </List>
              )}
            </VStack>
          </VStack>
        </Section>
      </Dialog>

      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        searchSource={searchSource}
        label={t($ => $.commands.palette)}
        input={
          <CommandPaletteInput
            ref={paletteInput}
            label={t($ => $.commands.search)}
            placeholder={t($ => $.commands.searchHint)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              const input = event.currentTarget;
              // Let the palette handle Enter whenever its result list is open.
              const searchOnEnter = event.key === 'Enter' && input.value.trim() &&
                input.getAttribute('aria-expanded') === 'false';
              if (!searchOnEnter && readShortcut(event.nativeEvent) !== settings.shortcuts.search) return;
              event.preventDefault();
              openFullTextSearch();
            }}
            endContent={
              <Button
                label={t($ => $.commands.fullText)}
                variant="ghost"
                size="sm"
                endContent={settings.shortcuts.search ? <Kbd keys={settings.shortcuts.search} /> : undefined}
                onClick={openFullTextSearch}
              />
            }
          />
        }
        footer={
          <CommandPaletteFooter>
            <HStack gap={1} vAlign="center"><Kbd keys="up" /><Kbd keys="down" />{t($ => $.commands.select)}</HStack>
            <HStack gap={1} vAlign="center"><Kbd keys="enter" />{t($ => $.commands.confirm)}</HStack>
            <HStack gap={1} vAlign="center"><Kbd keys="escape" />{t($ => $.dialogs.close)}</HStack>
          </CommandPaletteFooter>
        }
        emptySearchText={t($ => $.commands.noCommands)}
        emptyBootstrapText={t($ => $.commands.queryHint)}
        onValueChange={handleCommandSelect}
      />
    </>
  );
});
