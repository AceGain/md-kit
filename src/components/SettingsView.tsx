import { useTranslation } from 'react-i18next';
import { Layout, LayoutContent, VStack, HStack } from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Switch } from '@astryxdesign/core/Switch';
import { useToast } from '@astryxdesign/core/Toast';
import { languages, languagePreference } from '../i18n/languages';
import { SIDEBAR_FIXED_DEFAULT_WIDTH } from '../lib/outlineLayout';
import { useEditorStore } from '../store/useEditorStore';
import type { AppSettings, ColorMode, ContentWidthPreset, MarkdownExtensions } from '../types/editor';
import { SettingRow, SettingsGroup } from './SettingsGroup';
import { ThemeSettings } from './ThemeSettings';
import { ShortcutSettings } from './ShortcutSettings';
import { AiSettings } from './AiSettings';
import { UpdateSettings } from './UpdateSettings';

type ToggleKey = {
  [K in keyof AppSettings]-?: AppSettings[K] extends boolean ? K : never
}[keyof AppSettings];

export function SettingsView() {
  const { t } = useTranslation();
  const showToast = useToast();
  const activeNav = useEditorStore(s => s.activeSettingsSection);
  const settings = useEditorStore(s => s.settings);
  const manual = useEditorStore(s => s.sidebarManualWidth);
  const workspaces = useEditorStore(s => s.workspaces);
  const recentCount = useEditorStore(s => s.recentFiles.length);
  const update = useEditorStore(s => s.updateSettings);
  const clearRecentFiles = useEditorStore(s => s.clearRecentFiles);
  const openWorkspaceFolder = useEditorStore(s => s.openWorkspaceFolder);
  const requestRemoveWorkspace = useEditorStore(s => s.requestRemoveWorkspace);
  const md = settings.markdown;

  function toggle(key: ToggleKey, label: string, description: string, disabled = false) {
    return (
      <Switch key={key} label={label} description={description}
        labelPosition="start" labelSpacing="spread" isDisabled={disabled}
        value={!disabled && settings[key]} onChange={value => update({ [key]: value })} />
    );
  }

  function extension(key: keyof MarkdownExtensions, label: string, description: string) {
    return (
      <Switch key={key} label={label} description={description}
        labelPosition="start" labelSpacing="spread" value={md[key]}
        onChange={value => update({ markdown: { ...md, [key]: value } })} />
    );
  }

  function choice(label: string, hint: string, value: string | number,
    options: { label: string; value: string }[], onChange: (value: string) => void) {
    return (
      <SettingRow label={label} hint={hint}>
        <Selector label={label} isLabelHidden value={String(value)} options={options} onChange={onChange} />
      </SettingRow>
    );
  }

  return (
    <Layout height="fill" contentWidth={840} content={
      <LayoutContent key={activeNav} role="region" label={t($ => $.settings.preferences)} padding={6} isScrollable>
        {activeNav === 'appearance' && (
          <VStack gap={5}>
            <Heading level={2}>{t($ => $.settings.appearance)}</Heading>
            <SettingsGroup title={t($ => $.settings.colors)}>
              {choice(t($ => $.settings.colorMode), t($ => $.settings.colorHint), settings.colorMode, [
                { label: t($ => $.settings.system), value: 'system' },
                { label: t($ => $.settings.light), value: 'light' },
                { label: t($ => $.settings.dark), value: 'dark' },
              ], value => update({ colorMode: value as ColorMode }))}
              <ThemeSettings />
            </SettingsGroup>
            <SettingsGroup title={t($ => $.settings.general)}>
              {choice(t($ => $.settings.language), t($ => $.settings.languageHint), settings.language,
                [{ value: 'system', label: t($ => $.settings.system) }, ...languages],
                value => update({ language: languagePreference(value) }))}
              {toggle('showWelcomeOnStartup', t($ => $.settings.welcome), t($ => $.settings.welcomeHint))}
            </SettingsGroup>
          </VStack>
        )}

        {activeNav === 'layout' && (
          <VStack gap={5}>
            <Heading level={2}>{t($ => $.settings.layout)}</Heading>
            <SettingsGroup title={t($ => $.settings.windowBars)}>
              {toggle('integratedTitleBar', t($ => $.settings.integrated), t($ => $.settings.integratedHint))}
              {toggle('showEditorToolbar', t($ => $.commands.showToolbar), t($ => $.settings.toolbarHint))}
            </SettingsGroup>
            <SettingsGroup title={t($ => $.settings.sidebar)}>
              {toggle('autoResizeSidebar', t($ => $.settings.autoWidth), settings.autoResizeSidebar
                ? manual === null ? t($ => $.settings.autoWidthHint) : t($ => $.settings.manualWidth, { sidebarManualWidth: manual })
                : t($ => $.settings.fixedWidth, { value: manual ?? SIDEBAR_FIXED_DEFAULT_WIDTH }))}
              {toggle('autoCollapseSidebar', t($ => $.settings.autoSidebar), t($ => $.settings.autoSidebarHint))}
            </SettingsGroup>
            <SettingsGroup title={t($ => $.common.outline)}>
              {toggle('showOutline', t($ => $.settings.outline), t($ => $.settings.outlineHint))}
              {toggle('autoCollapseOutline', t($ => $.settings.autoOutline), t($ => $.settings.autoOutlineHint))}
            </SettingsGroup>
          </VStack>
        )}

        {activeNav === 'editor' && (
          <VStack gap={5}>
            <Heading level={2}>{t($ => $.settings.editor)}</Heading>
            <SettingsGroup title={t($ => $.settings.documentLayout)}>
              {choice(t($ => $.settings.fontSize), t($ => $.settings.fontHint), settings.fontSize, [
                { label: '14 px', value: '14' }, { label: t($ => $.settings.recommended), value: '15' },
                { label: '16 px', value: '16' }, { label: '18 px', value: '18' },
              ], value => update({ fontSize: Number(value) }))}
              {choice(t($ => $.settings.lineHeight), t($ => $.settings.lineHint), settings.lineHeight, [
                { label: t($ => $.settings.tight), value: '1.5' },
                { label: t($ => $.settings.comfortable), value: '1.75' },
                { label: t($ => $.settings.loose), value: '2' },
              ], value => update({ lineHeight: Number(value) }))}
              {choice(t($ => $.settings.width), t($ => $.settings.widthHint), settings.contentWidth, [
                { label: t($ => $.settings.compact), value: 'compact' },
                { label: t($ => $.settings.standard), value: 'standard' },
                { label: t($ => $.settings.wide), value: 'wide' },
                { label: t($ => $.settings.full), value: 'full' },
              ], value => update({ contentWidth: value as ContentWidthPreset }))}
            </SettingsGroup>
            <SettingsGroup title={t($ => $.settings.editing)}>
              {toggle('spellCheck', t($ => $.settings.spelling), t($ => $.settings.spellingHint))}
              {toggle('showSourceLineNumbers', t($ => $.settings.lines), t($ => $.settings.linesHint))}
              {toggle('splitScrollSync', t($ => $.settings.sync), t($ => $.settings.syncHint))}
            </SettingsGroup>
          </VStack>
        )}

        {activeNav === 'markdown' && (
          <VStack gap={5}>
            <Heading level={2}>Markdown</Heading>
            <SettingsGroup title={t($ => $.settings.previewStyle)}>
              {toggle('nativePreview', t($ => $.settings.nativePreview), t($ => $.settings.nativePreviewHint))}
              {extension('codeHighlight', t($ => $.settings.highlight), t($ => $.settings.highlightHint))}
              {extension('relativeImages', t($ => $.settings.images), t($ => $.settings.imagesHint))}
            </SettingsGroup>
            <SettingsGroup title={t($ => $.properties.title)}>
              {extension('frontmatter', 'YAML Frontmatter', t($ => $.settings.frontmatterHint))}
              {toggle('showYamlInPreview', t($ => $.settings.showYaml),
                md.frontmatter ? t($ => $.settings.showYamlHint) : t($ => $.settings.requireYaml), !md.frontmatter)}
            </SettingsGroup>
            <SettingsGroup title={t($ => $.settings.extensions)}>
              {extension('tables', t($ => $.settings.tables), t($ => $.settings.tablesHint))}
              {extension('taskLists', t($ => $.editor.tasks), t($ => $.settings.tasksHint))}
              {extension('math', t($ => $.settings.math), t($ => $.settings.mathHint))}
              {extension('mermaid', t($ => $.settings.mermaid), t($ => $.settings.mermaidHint))}
            </SettingsGroup>
          </VStack>
        )}

        {activeNav === 'workspace' && (
          <VStack gap={5}>
            <Heading level={2}>{t($ => $.settings.files)}</Heading>
            <SettingsGroup title={t($ => $.settings.saving)}>
              {toggle('autoSave', t($ => $.settings.autoSave), t($ => $.settings.autoSaveHint))}
              <SettingRow label={t($ => $.settings.assets)} hint={t($ => $.settings.assetsHint)}>
                <TextInput label={t($ => $.settings.assets)} isLabelHidden size="sm"
                  value={settings.defaultAssetsDir} onChange={defaultAssetsDir => update({ defaultAssetsDir })} />
              </SettingRow>
            </SettingsGroup>
            <SettingsGroup title={t($ => $.settings.fileTree)}>
              <VStack gap={2}>
                <SettingRow label={t($ => $.settings.folders)} hint={workspaces.length
                  ? t($ => $.settings.folderCount, { count: workspaces.length }) : t($ => $.settings.noFolders)}>
                  <Button label={t($ => $.settings.addFolder)} size="sm" onClick={() => void openWorkspaceFolder()} />
                </SettingRow>
                {workspaces.map(ws => (
                  <HStack key={ws.path} hAlign="between" vAlign="center" gap={2}>
                    <Text type="supporting" color="secondary" wordBreak="break-all">{ws.path}</Text>
                    <Button label={t($ => $.dialogs.remove)} variant="ghost" size="sm"
                      onClick={() => requestRemoveWorkspace(ws.path)} />
                  </HStack>
                ))}
              </VStack>
              {toggle('showOtherFiles', t($ => $.settings.otherFiles), t($ => $.settings.otherHint))}
              {toggle('showTreeGuides', t($ => $.settings.guides), t($ => $.settings.guidesHint))}
            </SettingsGroup>
            <SettingsGroup title={t($ => $.settings.recentGroup)}>
              {toggle('showRecentFiles', t($ => $.settings.recent), t($ => $.settings.recentHint))}
              <SettingRow label={t($ => $.settings.history)} hint={t($ => $.settings.recentCount, { count: recentCount })}>
                <Button label={t($ => $.settings.clearHistory)} variant="ghost" size="sm"
                  isDisabled={!recentCount} onClick={() => {
                    clearRecentFiles();
                    showToast({ body: t($ => $.settings.cleared), uniqueID: 'clear-recent' });
                  }} />
              </SettingRow>
            </SettingsGroup>
          </VStack>
        )}

        {activeNav === 'shortcuts' && <ShortcutSettings />}
        {activeNav === 'ai' && <AiSettings />}
        {activeNav === 'updates' && <UpdateSettings />}
      </LayoutContent>
    } />
  );
}
