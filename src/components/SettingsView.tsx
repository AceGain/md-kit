import type { CSSProperties } from 'react';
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
import { Card } from '@astryxdesign/core/Card';
import { Switch } from '@astryxdesign/core/Switch';
import { Divider } from '@astryxdesign/core/Divider';
import { Badge } from '@astryxdesign/core/Badge';
import { Kbd } from '@astryxdesign/core/Kbd';
import { useToast } from '@astryxdesign/core/Toast';
import {
  SIDEBAR_FIXED_DEFAULT_WIDTH,
  useEditorStore,
} from '../store/useEditorStore';
import type { ColorMode, ContentWidthPreset } from '../types/editor';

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

const SHORTCUTS: { action: string; keys: string }[] = [
  { action: '命令面板', keys: 'Ctrl+K' },
  { action: '新建 Markdown 文档', keys: 'Ctrl+N' },
  { action: '打开本地文件', keys: 'Ctrl+O' },
  { action: '打开工作区文件夹', keys: 'Ctrl+Shift+O' },
  { action: '保存当前文档', keys: 'Ctrl+S' },
  { action: '另存为', keys: 'Ctrl+Shift+S' },
  { action: '关闭当前标签页', keys: 'Ctrl+W' },
  { action: '所见即所得 / 源码切换', keys: 'Ctrl+/' },
  { action: '工作区全文搜索', keys: 'Ctrl+Shift+F' },
  { action: '打开偏好设置', keys: 'Ctrl+,' },
];

const rowPadding: CSSProperties = {
  paddingBlock: 'var(--spacing-3)',
};

export function SettingsView() {
  const showToast = useToast();

  const activeNav = useEditorStore((s) => s.activeSettingsSection);
  const settings = useEditorStore((s) => s.settings);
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
                      控制阅读与写作区域的最大行宽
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
                    label="自动调整侧边栏宽度"
                    description={
                      settings.autoResizeSidebar
                        ? sidebarManualWidth === null
                          ? '根据窗口宽度自动伸缩左侧菜单栏，窄屏时自动让位以保障编辑区空间'
                          : `当前已手动设为 ${sidebarManualWidth}px（窄屏自动让位，双击分割条可恢复完全自动）`
                        : `已固定为 ${sidebarManualWidth ?? SIDEBAR_FIXED_DEFAULT_WIDTH}px，窗口缩放时保持宽度不变`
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
                    description="根据文档标题自动生成可滚动定位的目录大纲"
                    value={settings.showOutline}
                    onChange={(val) => updateSettings({ showOutline: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />

                <VStack style={rowPadding}>
                  <Switch
                    label="显示 YAML Frontmatter 属性栏"
                    description="在文档顶部以结构化表单形式展示和编辑 YAML 元数据"
                    value={settings.showFrontmatter}
                    onChange={(val) => updateSettings({ showFrontmatter: val })}
                    labelPosition="start"
                    labelSpacing="spread"
                  />
                </VStack>
                <Divider />
              </VStack>
            </VStack>
          )}

          {activeNav === 'editor' && (
            <VStack gap={6}>
              <Heading level={2}>编辑器体验</Heading>
              <VStack gap={0}>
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
                    description="在分屏模式下按块级源码行映射自动对齐左右视图（也可在底部状态栏随时开关）"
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

              <Card variant="muted" padding={4}>
                <VStack gap={2}>
                  <HStack gap={2} vAlign="center">
                    <Text type="body" weight="semibold">
                      已启用的 Markdown 扩展能力
                    </Text>
                    <Badge label="Milkdown Crepe" variant="info" />
                  </HStack>
                  <Text type="supporting" color="secondary">
                    GFM 表格 · 任务列表 · KaTeX LaTeX 数学公式 · Mermaid 实时图表 · CodeMirror 6 代码高亮 · 本地相对路径图片 · YAML Frontmatter
                  </Text>
                </VStack>
              </Card>
            </VStack>
          )}

          {activeNav === 'workspace' && (
            <VStack gap={6}>
              <Heading level={2}>文件与工作区</Heading>
              <VStack gap={0}>
                <VStack style={rowPadding}>
                  <Switch
                    label="自动保存已关联本地路径的文档"
                    description="停止输入 1.5 秒后自动写回磁盘（未命名草稿仍需手动 Ctrl+S 指定路径）"
                    value={settings.autoSave}
                    onChange={(val) => updateSettings({ autoSave: val })}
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

          {activeNav === 'shortcuts' && (
            <VStack gap={6}>
              <Heading level={2}>快捷键一览</Heading>
              <VStack gap={0}>
                {SHORTCUTS.map((item) => (
                  <VStack key={item.action} gap={0}>
                    <HStack hAlign="between" vAlign="center" style={rowPadding}>
                      <Text type="body">{item.action}</Text>
                      <Kbd keys={item.keys} />
                    </HStack>
                    <Divider />
                  </VStack>
                ))}
              </VStack>
            </VStack>
          )}
        </LayoutContent>
      }
    />
  );
}
