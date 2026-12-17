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
import { ShortcutSettings } from './ShortcutSettings';
import { UpdateSettings } from './UpdateSettings';
import { useToast } from '@astryxdesign/core/Toast';
import {
  SIDEBAR_FIXED_DEFAULT_WIDTH,
  useEditorStore,
} from '../store/useEditorStore';
import type { ColorMode, ContentWidthPreset, MarkdownExtensions } from '../types/editor';

const EXTENSIONS = [
  { key: 'tables', label: 'GFM 表格', description: '将竖线分隔的文本显示为可编辑表格' },
  { key: 'taskLists', label: '任务列表', description: '将 [ ] 和 [x] 显示为可勾选的任务框' },
  { key: 'math', label: 'KaTeX 数学公式', description: '在预览中渲染行内和独立成行的 LaTeX 公式' },
  { key: 'mermaid', label: 'Mermaid 实时图表', description: '将 Mermaid 代码块渲染为图表，关闭后显示代码' },
  { key: 'codeHighlight', label: '代码块语法高亮', description: '在源码和预览中使用 CodeMirror 按编程语言为代码着色' },
  { key: 'relativeImages', label: '本地相对路径图片', description: '以文档所在目录为基准加载图片，不影响网络图片' },
  { key: 'frontmatter', label: 'YAML Frontmatter', description: '解析文档属性，并为新文档添加 YAML。关闭后保留已有文件的原文' },
] as const satisfies ReadonlyArray<{
  key: keyof MarkdownExtensions;
  label: string;
  description: string;
}>;

const COLOR_MODE_OPTIONS: { label: string; value: ColorMode }[] = [
  { label: '跟随系统', value: 'system' },
  { label: '浅色 (Neutral Light)', value: 'light' },
  { label: '深色 (Neutral Dark)', value: 'dark' },
];

const WIDTH_OPTIONS: { label: string; value: ContentWidthPreset }[] = [
  { label: '紧凑 (720px)', value: 'compact' },
  { label: '标准 (860px)', value: 'standard' },
  { label: '宽幅 (1080px)', value: 'wide' },
  { label: '铺满画布 (100%)', value: 'full' },
];

const FONT_SIZE_OPTIONS = [
  { label: '14 px', value: '14' },
  { label: '15 px（推荐）', value: '15' },
  { label: '16 px', value: '16' },
  { label: '18 px', value: '18' },
];

const LINE_HEIGHT_OPTIONS = [
  { label: '1.5（紧凑）', value: '1.5' },
  { label: '1.75（舒适）', value: '1.75' },
  { label: '2.0（宽松）', value: '2' },
];

const rowPadding: CSSProperties = {
  paddingBlock: 'var(--spacing-3)',
};

export function SettingsView() {
  const showToast = useToast();

  const activeNav = useEditorStore((s) => s.activeSettingsSection);
  const settings = useEditorStore((s) => s.settings);
  const enabledCount = EXTENSIONS.filter(({ key }) => settings.markdown[key]).length;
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
        <LayoutContent role="region" label="偏好设置" padding={6} isScrollable>
          {activeNav === 'appearance' && (
            <VStack gap={6}>
              <Heading level={2}>外观与主题</Heading>
              <VStack gap={0}>
                <HStack hAlign="between" vAlign="center" style={rowPadding} gap={4}>
                  <VStack gap={0.5}>
                    <Text type="body" weight="semibold">
                      配色模式
                    </Text>
                    <Text type="supporting" color="secondary">
                      基于 Meta Astryx Neutral 主题，同步适配 Milkdown 与 CodeMirror 配色
                    </Text>
                  </VStack>
                  <Selector
                    label="配色模式"
                    isLabelHidden
                    value={settings.colorMode}
                    onChange={(val) =>
                      updateSettings({ colorMode: val as ColorMode })
                    }
                    options={COLOR_MODE_OPTIONS}
                  />
                </HStack>
                <Divider />

                <HStack hAlign="between" vAlign="center" style={rowPadding} gap={4}>
                  <VStack gap={0.5}>
                    <Text type="body" weight="semibold">
                      文档画布宽度
                    </Text>
                    <Text type="supporting" color="secondary">
                      预览和源码视图的画布最大宽度，含页内留白和行号，不含大纲。空间不足时自动缩小。
                    </Text>
                  </VStack>
                  <Selector
                    label="文档画布宽度"
                    isLabelHidden
                    value={settings.contentWidth}
                    onChange={(val) =>
                      updateSettings({ contentWidth: val as ContentWidthPreset })
                    }
                    options={WIDTH_OPTIONS}
                  />
                </HStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label="使用一体式标题栏"
                    description="开启后，文档标签移至标题栏。关闭后，标签在工具栏上方单独显示。"
                    value={settings.integratedTitleBar}
                    onChange={(val) => updateSettings({ integratedTitleBar: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label="自动调整侧边栏宽度"
                    description={
                      settings.autoResizeSidebar
                        ? sidebarManualWidth === null
                          ? '根据窗口宽度自动伸缩左侧菜单栏，窄屏时自动让位以保障编辑区空间'
                          : `当前已手动设为 ${sidebarManualWidth}px（窄屏自动让位，双击分割条可恢复完全自动）`
                        : `已设为 ${sidebarManualWidth ?? SIDEBAR_FIXED_DEFAULT_WIDTH}px，固定大纲时会为编辑区保留空间`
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
                    label="自动收起和展开左侧菜单栏"
                    description="编辑空间不足时收起，空间恢复后展开。手动隐藏后保持隐藏。"
                    value={settings.autoCollapseSidebar}
                    onChange={(val) => updateSettings({ autoCollapseSidebar: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label="显示文件树层级引导线"
                    description="在左侧工作空间目录树中显示父子层级连接竖线"
                    value={settings.showTreeGuides}
                    onChange={(val) => updateSettings({ showTreeGuides: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label="显示右侧大纲（TOC）"
                    description="在编辑区右侧显示当前文档的标题列表。"
                    value={settings.showOutline}
                    onChange={(val) => updateSettings({ showOutline: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label="自动收起和展开大纲"
                    description="空间不足时改用浮动大纲，空间恢复后按显示偏好展开。关闭后由你手动控制。"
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
              <Heading level={2}>编辑器</Heading>
              <VStack gap={0}>
                <VStack style={rowPadding}>
                  <Switch
                    label="显示编辑工具栏"
                    description="在文档上方显示格式、插入、撤销、视图切换、大纲和保存操作。隐藏工具栏时，视图切换和大纲按钮移至标题栏。"
                    value={settings.showEditorToolbar}
                    onChange={(value) => updateSettings({ showEditorToolbar: value })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />
                <VStack style={rowPadding}>
                  <Switch
                    label="在预览中显示 YAML"
                    description={settings.markdown.frontmatter
                      ? '在预览和分屏的正文上方显示可折叠的文档属性。点击属性行即可编辑。'
                      : '请先在下方的 Markdown 扩展中开启 YAML Frontmatter。'}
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
                      正文字号
                    </Text>
                    <Text type="supporting" color="secondary">
                      同时应用于所见即所得和源码编辑器
                    </Text>
                  </VStack>
                  <Selector
                    label="正文字号"
                    isLabelHidden
                    value={String(settings.fontSize)}
                    onChange={(val) =>
                      updateSettings({ fontSize: Number(val) || 15 })
                    }
                    options={FONT_SIZE_OPTIONS}
                  />
                </HStack>
                <Divider />

                <HStack hAlign="between" vAlign="center" style={rowPadding} gap={4}>
                  <VStack gap={0.5}>
                    <Text type="body" weight="semibold">
                      行高
                    </Text>
                    <Text type="supporting" color="secondary">
                      调整段落行距以改善长文阅读体验
                    </Text>
                  </VStack>
                  <Selector
                    label="行高"
                    isLabelHidden
                    value={String(settings.lineHeight)}
                    onChange={(val) =>
                      updateSettings({ lineHeight: Number(val) || 1.75 })
                    }
                    options={LINE_HEIGHT_OPTIONS}
                  />
                </HStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label="源码模式显示行号"
                    description="在源码编辑器与分屏左栏显示行号栏，切换时保留当前撤销栈与光标位置"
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
                    label="分屏同步滚动"
                    description="滚动一侧时，另一侧跟随到对应内容。关闭后，两侧可独立滚动。"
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
                    label="启用拼写检查"
                    description="在所见即所得编辑器中开启浏览器原生拼写提示"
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
                  <Heading level={3}>Markdown 扩展</Heading>
                  <Text type="supporting" color="secondary">
                    已启用 {enabledCount} / {EXTENSIONS.length}
                  </Text>
                </HStack>
                <Divider />
                {EXTENSIONS.map(({ key, label, description }) => (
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
              <Heading level={2}>文件与工作区</Heading>
              <VStack gap={0}>
                <VStack style={rowPadding}>
                  <Switch
                    label="启动应用时显示欢迎页"
                    description="通过文档启动时，直接打开文档，跳过欢迎页。"
                    value={settings.showWelcomeOnStartup}
                    onChange={(showWelcomeOnStartup) => updateSettings({ showWelcomeOnStartup })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label="自动保存已关联本地路径的文档"
                    description="停止输入 1.5 秒后自动写回磁盘，未命名草稿仍需手动保存并指定路径。"
                    value={settings.autoSave}
                    onChange={(val) => updateSettings({ autoSave: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label="显示其他文件"
                    description="工作空间默认只显示 Markdown 和 TXT 文档。开启后也显示图片、PDF 等文件，全文搜索仍只查找文档。"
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
                        工作空间目录
                      </Text>
                      <Text type="supporting" color="secondary">
                        {workspaces.length > 0
                          ? `已添加 ${workspaces.length} 个本地目录`
                          : '尚未添加文件夹'}
                      </Text>
                    </VStack>
                    <Button
                      label="添加文件夹"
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
                            label="移除"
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
                      图片资源保存目录
                    </Text>
                    <Text type="supporting" color="secondary">
                      粘贴或上传图片时相对文档所在目录的存储子目录
                    </Text>
                  </VStack>
                  <TextInput
                    label="图片资源保存目录"
                    isLabelHidden
                    size="sm"
                    value={settings.defaultAssetsDir}
                    onChange={(val) => updateSettings({ defaultAssetsDir: val })}
                  />
                </HStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label="在侧边栏显示「最近」"
                    description="关闭后仍会记录最近打开的文档，可在命令面板中查找。"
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
                      最近打开记录
                    </Text>
                    <Text type="supporting" color="secondary">
                      当前已记录 {recentFiles.length} 个最近访问的本地文档
                    </Text>
                  </VStack>
                  <Button
                    label="清空记录"
                    variant="ghost"
                    size="sm"
                    isDisabled={recentFiles.length === 0}
                    onClick={() => {
                      clearRecentFiles();
                      showToast({ body: '已清空最近打开记录', uniqueID: 'clear-recent' });
                    }}
                  />
                </HStack>
                <Divider />
              </VStack>
            </VStack>
          )}

          {activeNav === 'shortcuts' && <ShortcutSettings />}
          {activeNav === 'updates' && <UpdateSettings />}
        </LayoutContent>
      }
    />
  );
}
