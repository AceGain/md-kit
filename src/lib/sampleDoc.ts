export const WELCOME_MARKDOWN = `---
title: 欢迎使用 md-kit
author: AceGain
date: 2026-12-11
tags:
  - Markdown
  - Milkdown
  - Tauri
  - Astryx
status: draft
---

# 欢迎使用 md-kit

**md-kit** 是一款基于 **Tauri v2 + React + Meta Astryx + Milkdown** 构建的现代化桌面端 Markdown 查看与编辑工具。支持所见即所得与源码双模式无缝切换，开箱支持 GFM、LaTeX 公式、Mermaid 图表、YAML Frontmatter、代码块高亮与本地图片管理。

## 核心功能一览

- [x] **YAML Frontmatter**：文档顶部属性可视化编辑，保存时自动同步标准 YAML 头部
- [x] **GFM 表格与任务列表**：支持直接增删行列与勾选任务状态
- [x] **LaTeX 数学公式**：支持行内公式 $E = mc^2$ 与独立公式块
- [x] **Mermaid 图表**：代码块指定 \`mermaid\` 即刻实时渲染架构图与流程图
- [x] **本地图片解析**：自动解析相对路径图片，粘贴或上传图片时自动保存到 \`./assets/\`
- [ ] **打开工作区文件夹**：点击左侧「文件夹」浏览本地文档目录并支持全文搜索

## GFM 表格示例

| 模块 | 技术选型 | 核心职责 |
| :--- | :--- | :--- |
| 桌面容器 | Tauri v2 (Rust) | 文件系统读写、全文检索、本地资源协议 |
| 界面组件 | Meta Astryx | Neutral 主题、AppShell、导航栏、大纲与设置 |
| 编辑器内核 | Milkdown Crepe | 所见即所得 Markdown 编辑、GFM、公式、图表 |
| 源码模式 | CodeMirror 6 | 轻量高性能纯文本 Markdown 源码高亮编辑 |

## LaTeX 数学公式

爱因斯坦质能方程 $E = mc^2$ 与欧拉恒等式 $e^{i\\pi} + 1 = 0$ 可直接行内排版，复杂公式支持块级渲染：

$$
\\int_{-\\infty}^{\\infty} e^{-x^2} \\, dx = \\sqrt{\\pi}
$$

## Mermaid 架构图

\`\`\`mermaid
flowchart LR
  A["本地 .md 文件"] --> B["Frontmatter 解析"]
  B --> C["YAML 属性栏"]
  B --> D["Milkdown WYSIWYG"]
  D <--> E["CodeMirror 源码模式"]
  D --> F["右侧大纲 TOC"]
\`\`\`

## 代码块高亮

\`\`\`typescript
import { parseFrontmatter, serializeFrontmatter } from './lib/frontmatter';

export function updateDocumentTag(raw: string, tag: string): string {
  const { data, body } = parseFrontmatter(raw);
  const tags = Array.isArray(data.tags) ? data.tags : [];
  return serializeFrontmatter({ ...data, tags: [...tags, tag] }, body);
}
\`\`\`

## 快捷操作指南

1. 使用 \`Ctrl + K\` 打开命令面板，快速搜索命令或切换文档。
2. 使用 \`Ctrl + S\` 保存当前文档，\`Ctrl + N\` 新建文档，\`Ctrl + O\` 打开本地文件。
3. 点击顶部工具栏的 **源码 / 预览** 按钮，随时在所见即所得与纯文本源码之间切换。
4. 在空白行输入 \`/\` 唤出斜杠命令菜单，快速插入标题、表格、代码块、公式或图片。
`;
