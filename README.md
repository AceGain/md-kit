<div align="center">

# md-kit

**现代化桌面端 Markdown 阅读与写作工具**

基于 Tauri 2、React、Meta Astryx 与 Milkdown 构建，兼顾轻量原生体验与流畅的富文本 / 源码双模式编辑。

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](./LICENSE)
[![Tauri](https://img.shields.io/badge/Tauri-2.x-24C8DB?logo=tauri&logoColor=white)](https://tauri.app/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

</div>

---

## 核心特性

- **双模式无缝编辑**：支持基于 Milkdown Crepe 的所见即所得（WYSIWYG）编辑与基于 CodeMirror 6 的源码编辑，通过 `Ctrl+/` 一键切换。
- **完整 Markdown 扩展**：内置 GFM 表格、任务列表、KaTeX LaTeX 数学公式、Mermaid 实时图表渲染、多语言代码块高亮、块级拖拽句柄与悬浮工具栏。
- **结构化 YAML Frontmatter**：在所见即所得模式下于文档顶部以表单方式查看与编辑 YAML 元数据，同时保持源码完整性。
- **工作区与多标签页**：支持打开本地文件夹构建目录树（自动识别 `.md` / `.markdown` / `.mdx` / `.mdown` / `.mkd` / `.txt`）、多标签页切换、最近打开记录、全局命令面板（`Ctrl+K`）与工作区全文搜索（`Ctrl+Shift+F`）。
- **编辑工具栏**：点击「保存」下拉按钮可选择保存或另存为。工具栏还提供撤销／重做、标题、加粗、斜体、删除线、列表及链接、图片、表格、代码块等插入操作。支持源码和所见即所得模式，分屏时作用于最近聚焦的编辑区。可在「设置 → 编辑器体验」或命令面板中隐藏、恢复工具栏。
- **浮出侧栏**：标题栏保留独立的隐藏／显示侧栏按钮；收起左侧栏后，品牌图标右侧额外显示菜单按钮，鼠标悬浮临时展开，点击保持展开，点击外部或按 `Esc` 关闭。使用显示侧栏按钮可恢复常驻，浮层不会挤压正文。
- **实时目录大纲（TOC）**：自动提取文档标题层级，支持滚动高亮追踪（Scroll Spy）与点击快速定位，同时兼容所见即所得与源码模式。
- **本地图片资源管理**：自动解析相对路径本地图片；粘贴或上传图片时默认保存至文档同级资源目录，支持在偏好设置中自定义目录名。
- **可定制的桌面界面**：采用 Meta Astryx Neutral 主题与无边框自定义标题栏，支持跟随系统 / 浅色 / 深色配色、自适应或手动拖拽调节侧边栏宽度、画布行宽 / 字号 / 行高配置、自动保存（1.5 秒防抖）及实时字数 / 字符 / 行数统计。

## Markdown 扩展

在 **设置 → 编辑器体验 → Markdown 扩展** 中，可以分别开关 GFM 表格、任务列表、KaTeX 公式、Mermaid 图表、代码块语法高亮、本地相对路径图片和 YAML Frontmatter。七项扩展默认开启，设置自动保存在本机。

关闭代码块高亮后，公式和图表仍可单独渲染。关闭本地相对路径图片后，预览会显示图片路径，网络图片仍可加载。

关闭 YAML Frontmatter 后，新建文档不再自动添加 YAML，已有文档的元数据仍保留在源码中。如果只想隐藏属性栏，可以在 **外观与主题** 中关闭「显示 YAML Frontmatter 属性栏」。

## 快捷键

| 功能 | 快捷键 |
| :--- | :--- |
| 打开命令面板 | `Ctrl+K`（macOS 支持 `Cmd+K`） |
| 新建 Markdown 文档 | `Ctrl+N` |
| 打开本地文件 | `Ctrl+O` |
| 打开工作区文件夹 | `Ctrl+Shift+O` |
| 保存当前文档 | `Ctrl+S` |
| 另存为 | `Ctrl+Shift+S` |
| 关闭当前标签页 | `Ctrl+W` |
| 所见即所得 / 源码切换 | `Ctrl+/` |
| 工作区全文搜索 | `Ctrl+Shift+F` |
| 打开偏好设置 | `Ctrl+,` |

## 技术栈

- **桌面容器与后端**：[Tauri 2](https://tauri.app/) + Rust (Edition 2024)
- **前端框架**：[React 19](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/) + [Vite](https://vite.dev/)
- **界面与主题**：[Meta Astryx](https://github.com/meta/astryx) (`Neutral` 主题) + [Heroicons](https://heroicons.com/) / [Lucide](https://lucide.dev/)
- **编辑器引擎**：[Milkdown Crepe](https://milkdown.dev/)（所见即所得）+ [CodeMirror 6](https://codemirror.net/)（源码模式与代码高亮）
- **扩展渲染**：[KaTeX](https://katex.org/)（数学公式）+ [Mermaid](https://mermaid.js.org/)（图表）+ [js-yaml](https://github.com/nodeca/js-yaml)（Frontmatter 解析）
- **状态管理**：[Zustand](https://zustand.docs.pmnd.rs/)

## 快速开始

### 环境要求

- [Node.js](https://nodejs.org/)（建议 LTS 版本）
- [pnpm](https://pnpm.io/)
- [Rust 工具链](https://www.rust-lang.org/tools/install)（支持 Rust 2024 Edition）
- [Tauri 2 平台构建依赖](https://v2.tauri.app/start/prerequisites/)（如 Windows WebView2 & MSVC、macOS Xcode Command Line Tools、Linux WebKitGTK）

### 本地开发

```bash
# 1. 克隆仓库
git clone https://github.com/AceGain/md-kit.git
cd md-kit

# 2. 安装前端依赖
pnpm install

# 3. 启动 Tauri 桌面端开发模式（同时启动 Vite 前端与 Rust 后端）
pnpm tauri dev
```

如果仅需调试前端界面（无原生文件系统能力），可运行：

```bash
pnpm dev
```

### 生产构建

```bash
# 构建当前平台的桌面端安装包与可执行文件
pnpm tauri build

# 仅执行 TypeScript 类型检查与前端构建
pnpm build
```

## 项目结构

```text
md-kit/
├── public/                     # 静态资源
├── src/
│   ├── components/             # 界面组件（标题栏、侧边栏、标签页、编辑器、大纲、搜索、设置、状态栏等）
│   ├── lib/                    # 工具库（Frontmatter 解析、Mermaid 渲染、Tauri 命令封装等）
│   ├── store/                  # Zustand 状态管理与偏好持久化
│   ├── themes/                 # Meta Astryx Neutral 主题配置
│   ├── types/                  # TypeScript 类型定义
│   ├── App.tsx                 # 应用主布局与快捷键注册
│   └── main.tsx                # 前端入口
├── src-tauri/
│   ├── src/lib.rs              # Rust 端 Tauri 命令（目录树扫描、文件读写、图片资源保存、全文搜索）
│   ├── Cargo.toml              # Rust 依赖与构建配置
│   └── tauri.conf.json         # Tauri 窗口、权限与打包配置
├── LICENSE                     # GNU GPL-3.0 开源协议
└── package.json                # 前端依赖与脚本
```

## 参与贡献

欢迎提交 Issue 报告问题、提出功能建议，或直接发起 Pull Request 参与共建：

1. Fork 本仓库并创建你的特性或修复分支：`git checkout -b feat/your-feature`
2. 遵循 [Conventional Commits](https://www.conventionalcommits.org/) 规范提交变更（如 `feat(...)`、`fix(...)`、`docs(...)`）
3. 确保本地执行 `pnpm build` 及 `pnpm tauri dev` 正常通过
4. 向主分支发起 Pull Request 并清晰说明改动动机与测试方式

如遇到 Bug 或有新需求，请在 [GitHub Issues](https://github.com/AceGain/md-kit/issues) 中反馈。

## 开源协议

本项目基于 [GNU General Public License v3.0 (GPL-3.0)](./LICENSE) 协议开源。

你可以自由地使用、修改和分发本软件；但如果你分发基于本项目的修改版本或衍生作品，必须同样以 **GPL-3.0** 协议开源并保留原始版权声明。详情请查阅 [LICENSE](./LICENSE) 文件。
