import { languages, languagePreference } from '../i18n/languages.ts';
import { useTranslation } from 'react-i18next';
import { Fragment, type CSSProperties } from 'react';
import {
  VStack,
  HStack,
  Layout,
  LayoutContent,
} from '@astryxdesign/core/Layout';
import { Text, Heading } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Switch } from '@astryxdesign/core/Switch';
import { Divider } from '@astryxdesign/core/Divider';
import { ThemeSettings } from './ThemeSettings';
import { ShortcutSettings } from './ShortcutSettings';
import { AiSettings } from './AiSettings';
import { UpdateSettings } from './UpdateSettings';
import { useToast } from '@astryxdesign/core/Toast';
import { SIDEBAR_FIXED_DEFAULT_WIDTH } from '../lib/outlineLayout';
import { useEditorStore } from '../store/useEditorStore';
import type { ColorMode, ContentWidthPreset, MarkdownExtensions } from '../types/editor';

const rowPadding: CSSProperties = {
  paddingBlock: 'var(--spacing-3)',
};

export function SettingsView() {
  const { t } = useTranslation();
  const extensions = [
    { key: 'tables', label: t($ => $.settings.tables), description: t($ => $.settings.tablesHint) },
    { key: 'taskLists', label: t($ => $.editor.tasks), description: t($ => $.settings.tasksHint) },
    { key: 'math', label: t($ => $.settings.math), description: t($ => $.settings.mathHint) },
    { key: 'mermaid', label: t($ => $.settings.mermaid), description: t($ => $.settings.mermaidHint) },
    { key: 'codeHighlight', label: t($ => $.settings.highlight), description: t($ => $.settings.highlightHint) },
    { key: 'relativeImages', label: t($ => $.settings.images), description: t($ => $.settings.imagesHint) },
    { key: 'frontmatter', label: 'YAML Frontmatter', description: t($ => $.settings.frontmatterHint) },
  ] as const satisfies ReadonlyArray<{
    key: keyof MarkdownExtensions;
    label: string;
    description: string;
  }>;

  const colorModeOptions: { label: string; value: ColorMode }[] = [
    { label: t($ => $.settings.system), value: 'system' },
    { label: t($ => $.settings.light), value: 'light' },
    { label: t($ => $.settings.dark), value: 'dark' },
  ];

  const widthOptions: { label: string; value: ContentWidthPreset }[] = [
    { label: t($ => $.settings.compact), value: 'compact' },
    { label: t($ => $.settings.standard), value: 'standard' },
    { label: t($ => $.settings.wide), value: 'wide' },
    { label: t($ => $.settings.full), value: 'full' },
  ];

  const fontSizeOptions = [
    { label: '14 px', value: '14' },
    { label: t($ => $.settings.recommended), value: '15' },
    { label: '16 px', value: '16' },
    { label: '18 px', value: '18' },
  ];

  const lineHeightOptions = [
    { label: t($ => $.settings.tight), value: '1.5' },
    { label: t($ => $.settings.comfortable), value: '1.75' },
    { label: t($ => $.settings.loose), value: '2' },
  ];

  const showToast = useToast();

  const activeNav = useEditorStore((s) => s.activeSettingsSection);
  const settings = useEditorStore((s) => s.settings);
  const enabledCount = extensions.filter(({ key }) => settings.markdown[key]).length;
  const sidebarManualWidth = useEditorStore((s) => s.sidebarManualWidth);
  const workspaces = useEditorStore((s) => s.workspaces);
  const recentFiles = useEditorStore((s) => s.recentFiles);
  const updateSettings = useEditorStore((s) => s.updateSettings);
  const clearRecentFiles = useEditorStore((s) => s.clearRecentFiles);
  const openWorkspaceFolder = useEditorStore((s) => s.openWorkspaceFolder);
  const requestRemoveWorkspace = useEditorStore(
    (s) => s.requestRemoveWorkspace,
  );

  return (
    <Layout
      height="fill"
      contentWidth={840}
      content={
        <LayoutContent role="region" label={t($ => $.settings.preferences)} padding={6} isScrollable>
          {activeNav === 'appearance' && (
            <VStack gap={6}>
              <Heading level={2}>{t($ => $.settings.appearance)}</Heading>
              <VStack gap={0}>
                <HStack hAlign="between" vAlign="center" style={rowPadding} gap={4}>
                  <VStack gap={0.5}>
                    <Text type="body" weight="semibold">{t($ => $.settings.language)}</Text>
                    <Text type="supporting" color="secondary">{t($ => $.settings.languageHint)}</Text>
                  </VStack>
                  <Selector
                    label={t($ => $.settings.language)}
                    isLabelHidden
                    value={settings.language}
                    onChange={value => updateSettings({ language: languagePreference(value) })}
                    options={[{ value: 'system', label: t($ => $.settings.system) }, ...languages]}
                  />
                </HStack>
                <Divider />

                <HStack hAlign="between" vAlign="center" style={rowPadding} gap={4}>
                  <VStack gap={0.5}>
                    <Text type="body" weight="semibold">
                      {t($ => $.settings.colorMode)}
                    </Text>
                    <Text type="supporting" color="secondary">
                      {t($ => $.settings.colorHint)}
                    </Text>
                  </VStack>
                  <Selector
                    label={t($ => $.settings.colorMode)}
                    isLabelHidden
                    value={settings.colorMode}
                    onChange={(val) =>
                      updateSettings({ colorMode: val as ColorMode })
                    }
                    options={colorModeOptions}
                  />
                </HStack>
                <Divider />
                <ThemeSettings />
                <Divider />

                <HStack hAlign="between" vAlign="center" style={rowPadding} gap={4}>
                  <VStack gap={0.5}>
                    <Text type="body" weight="semibold">
                      {t($ => $.settings.width)}
                    </Text>
                    <Text type="supporting" color="secondary">
                      {t($ => $.settings.widthHint)}
                    </Text>
                  </VStack>
                  <Selector
                    label={t($ => $.settings.width)}
                    isLabelHidden
                    value={settings.contentWidth}
                    onChange={(val) =>
                      updateSettings({ contentWidth: val as ContentWidthPreset })
                    }
                    options={widthOptions}
                  />
                </HStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.integrated)}
                    description={t($ => $.settings.integratedHint)}
                    value={settings.integratedTitleBar}
                    onChange={(val) => updateSettings({ integratedTitleBar: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.autoWidth)}
                    description={
                      settings.autoResizeSidebar
                        ? sidebarManualWidth === null
                          ? t($ => $.settings.autoWidthHint)
                          : t($ => $.settings.manualWidth, { sidebarManualWidth })
                        : t($ => $.settings.fixedWidth, { value: sidebarManualWidth ?? SIDEBAR_FIXED_DEFAULT_WIDTH })
                    }
                    value={settings.autoResizeSidebar}
                    onChange={(val) =>
                      updateSettings({ autoResizeSidebar: val })
                    }
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.autoSidebar)}
                    description={t($ => $.settings.autoSidebarHint)}
                    value={settings.autoCollapseSidebar}
                    onChange={(val) => updateSettings({ autoCollapseSidebar: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.guides)}
                    description={t($ => $.settings.guidesHint)}
                    value={settings.showTreeGuides}
                    onChange={(val) => updateSettings({ showTreeGuides: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.outline)}
                    description={t($ => $.settings.outlineHint)}
                    value={settings.showOutline}
                    onChange={(val) => updateSettings({ showOutline: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.autoOutline)}
                    description={t($ => $.settings.autoOutlineHint)}
                    value={settings.autoCollapseOutline}
                    onChange={(val) => updateSettings({ autoCollapseOutline: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
              </VStack>
            </VStack>
          )}

          {activeNav === 'editor' && (
            <VStack gap={6}>
              <Heading level={2}>{t($ => $.settings.editor)}</Heading>
              <VStack gap={0}>
                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.commands.showToolbar)}
                    description={t($ => $.settings.toolbarHint)}
                    value={settings.showEditorToolbar}
                    onChange={(value) => updateSettings({ showEditorToolbar: value })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />
                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.nativePreview)}
                    description={t($ => $.settings.nativePreviewHint)}
                    value={settings.nativePreview}
                    onChange={(value) => updateSettings({ nativePreview: value })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />
                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.showYaml)}
                    description={settings.markdown.frontmatter
                      ? t($ => $.settings.showYamlHint)
                      : t($ => $.settings.requireYaml)}
                    isDisabled={!settings.markdown.frontmatter}
                    value={settings.markdown.frontmatter && settings.showYamlInPreview}
                    onChange={(value) => updateSettings({ showYamlInPreview: value })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />
                <HStack hAlign="between" vAlign="center" style={rowPadding} gap={4}>
                  <VStack gap={0.5}>
                    <Text type="body" weight="semibold">
                      {t($ => $.settings.fontSize)}
                    </Text>
                    <Text type="supporting" color="secondary">
                      {t($ => $.settings.fontHint)}
                    </Text>
                  </VStack>
                  <Selector
                    label={t($ => $.settings.fontSize)}
                    isLabelHidden
                    value={String(settings.fontSize)}
                    onChange={(val) =>
                      updateSettings({ fontSize: Number(val) || 15 })
                    }
                    options={fontSizeOptions}
                  />
                </HStack>
                <Divider />

                <HStack hAlign="between" vAlign="center" style={rowPadding} gap={4}>
                  <VStack gap={0.5}>
                    <Text type="body" weight="semibold">
                      {t($ => $.settings.lineHeight)}
                    </Text>
                    <Text type="supporting" color="secondary">
                      {t($ => $.settings.lineHint)}
                    </Text>
                  </VStack>
                  <Selector
                    label={t($ => $.settings.lineHeight)}
                    isLabelHidden
                    value={String(settings.lineHeight)}
                    onChange={(val) =>
                      updateSettings({ lineHeight: Number(val) || 1.75 })
                    }
                    options={lineHeightOptions}
                  />
                </HStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.lines)}
                    description={t($ => $.settings.linesHint)}
                    value={settings.showSourceLineNumbers}
                    onChange={(val) =>
                      updateSettings({ showSourceLineNumbers: val })
                    }
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.sync)}
                    description={t($ => $.settings.syncHint)}
                    value={settings.splitScrollSync}
                    onChange={(val) =>
                      updateSettings({ splitScrollSync: val })
                    }
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.spelling)}
                    description={t($ => $.settings.spellingHint)}
                    value={settings.spellCheck}
                    onChange={(val) => updateSettings({ spellCheck: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />
              </VStack>

              <VStack gap={0}>
                <HStack hAlign="between" vAlign="center" style={rowPadding}>
                  <Heading level={3}>{t($ => $.settings.extensions)}</Heading>
                  <Text type="supporting" color="secondary">
                    {t($ => $.settings.enabled)} {enabledCount} / {extensions.length}
                  </Text>
                </HStack>
                <Divider />
                {extensions.map(({ key, label, description }) => (
                  <Fragment key={key}>
                    <VStack style={rowPadding}>
                      <Switch
                        label={label}
                        description={description}
                        value={settings.markdown[key]}
                        onChange={(value) => updateSettings({
                          markdown: { ...settings.markdown, [key]: value },
                        })}
                        labelPosition="start"
                        labelSpacing="spread"
                      />
                    </VStack>
                    <Divider />
                  </Fragment>
                ))}
              </VStack>
            </VStack>
          )}

          {activeNav === 'workspace' && (
            <VStack gap={6}>
              <Heading level={2}>{t($ => $.settings.files)}</Heading>
              <VStack gap={0}>
                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.welcome)}
                    description={t($ => $.settings.welcomeHint)}
                    value={settings.showWelcomeOnStartup}
                    onChange={(showWelcomeOnStartup) => updateSettings({ showWelcomeOnStartup })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.autoSave)}
                    description={t($ => $.settings.autoSaveHint)}
                    value={settings.autoSave}
                    onChange={(val) => updateSettings({ autoSave: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.otherFiles)}
                    description={t($ => $.settings.otherHint)}
                    value={settings.showOtherFiles}
                    onChange={(showOtherFiles) => updateSettings({ showOtherFiles })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack gap={2} style={rowPadding}>
                  <HStack hAlign="between" vAlign="center" gap={4}>
                    <VStack gap={0.5}>
                      <Text type="body" weight="semibold">
                        {t($ => $.settings.folders)}
                      </Text>
                      <Text type="supporting" color="secondary">
                        {workspaces.length > 0
                          ? t($ => $.settings.folderCount, { count: workspaces.length })
                          : t($ => $.settings.noFolders)}
                      </Text>
                    </VStack>
                    <Button
                      label={t($ => $.settings.addFolder)}
                      variant="secondary"
                      size="sm"
                      onClick={() => void openWorkspaceFolder()}
                    />
                  </HStack>
                  {workspaces.length > 0 && (
                    <VStack gap={1}>
                      {workspaces.map((ws) => (
                        <HStack
                          key={ws.path}
                          hAlign="between"
                          vAlign="center"
                          gap={2}>
                          <Text type="supporting" color="secondary" maxLines={1}>
                            {ws.path}
                          </Text>
                          <Button
                            label={t($ => $.dialogs.remove)}
                            variant="ghost"
                            size="sm"
                            onClick={() => requestRemoveWorkspace(ws.path)}
                          />
                        </HStack>
                      ))}
                    </VStack>
                  )}
                </VStack>
                <Divider />

                <HStack hAlign="between" vAlign="center" style={rowPadding} gap={4}>
                  <VStack gap={0.5}>
                    <Text type="body" weight="semibold">
                      {t($ => $.settings.assets)}
                    </Text>
                    <Text type="supporting" color="secondary">
                      {t($ => $.settings.assetsHint)}
                    </Text>
                  </VStack>
                  <TextInput
                    label={t($ => $.settings.assets)}
                    isLabelHidden
                    size="sm"
                    value={settings.defaultAssetsDir}
                    onChange={(val) => updateSettings({ defaultAssetsDir: val })}
                  />
                </HStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label={t($ => $.settings.recent)}
                    description={t($ => $.settings.recentHint)}
                    value={settings.showRecentFiles}
                    onChange={(showRecentFiles) => updateSettings({ showRecentFiles })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <HStack hAlign="between" vAlign="center" style={rowPadding} gap={4}>
                  <VStack gap={0.5}>
                    <Text type="body" weight="semibold">
                      {t($ => $.settings.history)}
                    </Text>
                    <Text type="supporting" color="secondary">
                      {t($ => $.settings.recentCount, { count: recentFiles.length })}
                    </Text>
                  </VStack>
                  <Button
                    label={t($ => $.settings.clearHistory)}
                    variant="ghost"
                    size="sm"
                    isDisabled={recentFiles.length === 0}
                    onClick={() => {
                      clearRecentFiles();
                      showToast({ body: t($ => $.settings.cleared), uniqueID: 'clear-recent' });
                    }}
                  />
                </HStack>
                <Divider />
              </VStack>
            </VStack>
          )}

          {activeNav === 'shortcuts' && <ShortcutSettings />}
          {activeNav === 'ai' && <AiSettings />}
          {activeNav === 'updates' && <UpdateSettings />}
        </LayoutContent>
      }
    />
  );
}
