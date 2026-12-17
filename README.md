<div align="center">

# MD Kit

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
- **文档属性**支持通过表单或源码编辑 YAML Frontmatter，可从预览区、工具栏或命令面板进入。
- **外部修改**通过系统文件事件同步到所有已打开的文档，包括后台标签页。切换标签或窗口重新获得焦点时会复查当前文件。监听不可用的目录会临时改用低频检查，并自动尝试恢复监听。
- **文件冲突**发生时，MD Kit 会保留本地编辑并暂停该文档的自动保存。选择「另存为」可保留两个版本，选择「重新载入」并确认后会放弃本地编辑。同目录内重命名且能确认文件身份时，标签和最近记录会跟随新路径。原文件被删除或无法确认去向时，当前内容仍可另存为。
- **工作区与多标签页**：目录树默认显示文件夹和文档（`.md` / `.markdown` / `.mdx` / `.mdown` / `.mkd` / `.txt`）。支持多标签页切换、最近打开记录、全局命令面板（`Ctrl+K`）与工作区文档全文搜索（`Ctrl+Shift+F`）。已打开的工作区文档按当前编辑内容检索，最多显示 100 条结果。目录树和磁盘搜索最多进入 32 层子目录，目录树扫描不完整时会提示。删除文件或目录前，请先保存或关闭其中有修改的文档。
- **工作区附件**：悬停在「工作空间」标题上，点击眼睛图标，或在「设置 → 文件与工作区」中开启「显示其他文件」。所有工作空间共用此偏好。单击选中附件，双击常见图片、PDF、办公文档或音视频会调用系统默认应用，其他类型仅在文件管理器中定位。通过文件的「更多操作」可复制路径，或将常见附件作为图片或链接插入已保存的文档。
- **最近文档**默认显示在侧边栏，悬停可查看完整路径。在「设置 → 文件与工作区」中关闭「在侧边栏显示『最近』」后，命令面板仍可查找最近文档。选择「从最近移除」只移除一条记录，保留磁盘文件和已打开的标签页。
- **右键菜单**支持最近文档、工作空间文件、目录和文档标签页。文件和目录也可通过「更多操作」管理。右键标签页可保存指定文档，或按打开顺序批量关闭左侧、右侧、其他或全部标签页。遇到未保存的更改时，可统一保存、放弃或取消关闭。
- **命令与搜索**点击标题栏「命令 / 搜索」或按 `Ctrl+K` 查找命令、已打开的标签和最近文档。点击「全文搜索」可沿用输入的关键词搜索工作区正文，未打开工作区时搜索已打开的文档。`Ctrl+Shift+F` 可直接打开全文搜索。
- **标题栏布局**默认在工具栏上方单独显示文档标签。打开「设置 → 外观与主题 → 使用一体式标题栏」后，标签移到标题栏，与编辑区左侧对齐。搜索框随侧栏宽度调整，最大宽度为 14rem。隐藏侧栏后，搜索框收起为图标。
- **壁纸晕染**在支持的 Windows 11 设备上使用系统的 Mica Alt 或 Mica 材质，让标题栏和面板间隙随桌面壁纸与应用主题变化。正文、侧栏和大纲保持实色。系统关闭透明效果时可能显示纯色，原生材质不可用时保留主题渐变。
- **视图切换**在两种布局下都位于工具栏右侧，大纲按钮紧跟其后。空间不足时，预览、分屏和源码按钮只显示图标。隐藏工具栏时，视图切换和大纲按钮一起移到标题栏。
- **文档标签**按打开顺序排列。空间不足时，标签先缩短，再依次收起最久未使用的文档，当前标签始终可见。点击「＋」左侧的「所有标签页」，可按文件名或路径搜索已打开的文档。
- **编辑工具栏**在三种视图中均靠左对齐。放不下的操作收进「更多编辑操作」，扩宽后自动展开。分屏时操作作用于最近聚焦的编辑区。右侧提供保存、另存为和收起工具栏。收起后可在「设置 → 编辑器」或命令面板中恢复显示。源码模式下，跨行选区请用代码块保留换行。
- **自动收展**默认开启。编辑文档时，先利用正文两侧的留白、缩小自动宽度的左栏，再依次收起左栏和大纲。空间恢复且窗口宽度稳定后，优先展开大纲。设置页和空工作区优先显示左栏。可在「设置 → 外观与主题」中分别关闭两项自动收展，手动隐藏的面板保持隐藏。
- **浮出侧栏**收起后，点击标题栏的「打开侧栏菜单」可临时查看，悬停仅显示提示。点击外部或按 `Esc` 关闭。使用旁边的「显示左侧菜单栏」按钮可恢复常驻。
- **文档大纲**根据标题层级生成，随滚动高亮当前章节。自动收展时，切到没有标题的文档会让出大纲空间。编辑中新增或删除标题不会改变布局，可点击大纲按钮主动显示。空间不足时，悬停在大纲按钮上可临时查看，点击可保持展开。选择标题后，编辑器跳转到对应位置并收起浮层。
- **分屏比例**可拖动分隔条调整，也可右键打开调整菜单，或聚焦分隔条后按左右方向键。双击分隔条或按 `Enter` 恢复均分。窗口变窄时会限制比例，扩宽后恢复原来的选择。
- **文档画布宽度**可在「设置 → 外观与主题」中选择 720、860、1080 像素或铺满画布。固定宽度包含页内留白和行号，大纲单独占用空间。预览和源码视图共用画布宽度，分屏时两栏按分隔条位置分配空间。
- **本地图片资源管理**：自动解析相对路径本地图片；粘贴或上传图片时默认保存至文档同级资源目录，支持在偏好设置中自定义目录名。
- **可定制的桌面界面**：采用 Meta Astryx Neutral 主题与无边框自定义标题栏，支持跟随系统 / 浅色 / 深色配色、自适应或手动拖拽调节侧边栏宽度、画布行宽 / 字号 / 行高配置、自动保存（1.5 秒防抖）及字符统计（按 Unicode 码点计数）及光标行列显示。

## 界面语言

按 `Ctrl+,` 打开设置，在「外观与主题 → 界面语言」选择跟随系统、简体中文、繁體中文或 English。默认跟随系统，香港、澳门、台湾及繁体中文环境使用繁體中文，其他中文环境使用简体中文，未支持的语言回退到英文。

三种语言均可离线使用，切换后立即生效。已打开的文档、文件名和 YAML 内容保持原样，新建文档与下次打开的欢迎页使用当前语言。按 `Ctrl+K` 后可以用任一支持的语言搜索命令。

## Markdown 扩展

在 **设置 → 编辑器 → Markdown 扩展** 中，可以分别开关 GFM 表格、任务列表、KaTeX 公式、Mermaid 图表、代码块语法高亮、本地相对路径图片和 YAML Frontmatter。七项扩展默认开启，设置自动保存在本机。

关闭代码块高亮后，公式和图表仍可单独渲染。关闭本地相对路径图片后，预览会显示图片路径，网络图片仍可加载。

预览和分屏默认在正文上方展示「文档属性」。点击标题可收起或展开，点击属性行可编辑对应字段。右上角的加号用于添加属性，代码图标用于编辑 YAML 源码。收起属性后，这两个入口仍然可用。

预览和分屏中没有显示属性区时，工具栏会显示 YAML 图标。源码模式可直接编辑文档开头的 YAML，工具栏隐藏该按钮。三种视图都可以使用命令面板或快捷键 `Ctrl+;` 打开属性弹窗。关闭 YAML Frontmatter 扩展后，属性入口隐藏，新建文档不再自动添加 YAML，已有文档的元数据仍保留在源码中。

表单支持文本、数字、布尔值、日期和文本列表。表单仅修改目标属性。嵌套对象、超出安全精度的数字等复杂字段请通过「编辑 YAML 源码」修改，输入时省略分隔线。点击「应用」后可以在当前编辑区撤销或重做。关闭弹窗后保留阅读位置。

## 软件更新

桌面正式版默认在启动 3 秒后向 [GitHub Releases](https://github.com/AceGain/md-kit/releases) 检查更新，此后每 6 小时检查一次。只接受更高版本的正式版。进入 **设置 → 软件更新** 可以关闭自动检查或自动下载，也可以手动检查并选择下载。

后台下载时，侧栏「设置」上方显示环形进度和百分比，点击可查看下载大小和更新说明。网络中断后依次等待 30 秒、2 分钟、10 分钟重试，也可以手动重新下载。安装包通过签名和版本校验后，侧栏显示「重启以更新」。收起侧栏时，菜单按钮上的圆点表示更新已就绪。关闭应用后需要重新下载尚未安装的更新包。

点击「重启以更新」后，如有未保存的文档，可以选择「全部保存并重启」或取消。取消另存为、写入失败、签名校验失败都会阻止安装。重启时从磁盘重新打开之前的本地文档，恢复标签顺序、当前文档、编辑模式、光标、滚动位置和侧栏状态。无法重新打开的文件会跳过并提示。重启记录仅保留文件路径和界面状态，不保存正文或撤销历史。

自动检查失败不会打断编辑。若尚未发布带有 `latest.json` 的正式版本，或网络无法访问 GitHub，可在更新页查看提示并重试。浏览器预览不支持桌面更新，开发模式不会自动检查。

## 从 Windows 打开 Markdown 文件

安装 MD Kit 后，在资源管理器中右键点击文档，选择 **打开方式 → MD Kit**。安装程序会注册 `.md`、`.markdown`、`.mdown`、`.mkd` 和 `.mdx`，保留已有默认应用。MD Kit 已运行时，新文档会在原窗口打开，已打开的文档会切换到对应标签页。

## 快捷键

在 **设置 → 快捷键** 中点击操作右侧的铅笔图标，按下新的组合键并保存。可以清除单个绑定、恢复单项默认值，或恢复全部默认快捷键。修改会立即生效并保存在本机。

| 功能 | 默认快捷键 |
| :--- | :--- |
| 打开命令面板 | `Ctrl+K`（macOS 支持 `Cmd+K`） |
| 新建 Markdown 文档 | `Ctrl+N` |
| 打开本地文件 | `Ctrl+O` |
| 打开工作区文件夹 | `Ctrl+Shift+O` |
| 保存当前文档 | `Ctrl+S` |
| 另存为 | `Ctrl+Shift+S` |
| 关闭当前标签页 | `Ctrl+W` |
| 按最近使用顺序切换标签页 | `Ctrl+Tab` |
| 反向切换最近使用的标签页 | `Ctrl+Shift+Tab` |
| 循环切换预览、分屏和源码 | `Ctrl+/` |
| 工作区全文搜索 | `Ctrl+Shift+F` |
| 打开偏好设置 | `Ctrl+,` |
| 文档属性 | `Ctrl+;` |
| 加粗 | `Ctrl+B` |
| 斜体 | `Ctrl+I` |
| 删除线 | `Ctrl+Shift+X` |

## 技术栈

- **桌面容器与后端**：[Tauri 2](https://tauri.app/) + Rust (Edition 2024)
- **前端框架**：[React 19](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/) + [Vite](https://vite.dev/)
- **界面与主题**：[Meta Astryx](https://github.com/meta/astryx) (`Neutral` 主题) + [Heroicons](https://heroicons.com/) / [Lucide](https://lucide.dev/)
- **编辑器引擎**：[Milkdown Crepe](https://milkdown.dev/)（所见即所得）+ [CodeMirror 6](https://codemirror.net/)（源码模式与代码高亮）
- **扩展渲染**：[KaTeX](https://katex.org/)（数学公式）+ [Mermaid](https://mermaid.js.org/)（图表）+ [yaml](https://github.com/eemeli/yaml)（Frontmatter 解析）
- **状态管理**：[Zustand](https://zustand.docs.pmnd.rs/)

## 命令行与 AI 集成

使用 [MD Kit CLI](./cli/README.md) 可以在不开窗口的情况下读取大纲、按章节编辑正文、维护 YAML 属性、搜索工作区和检查本地链接。通过 `mdkit app` 可操作正在运行的桌面端，包括未保存内容和选区。AI 客户端可以直接运行命令、使用 [MD Kit Skill](./skills/md-kit/SKILL.md) 或连接内置的 MCP 标准输入输出服务。

```bash
# 仓库内运行，需先安装依赖。首次使用或修改 Rust 文件核心后编译辅助程序
pnpm cli:native
pnpm mdkit outline README.md --json
pnpm mdkit section get README.md --heading "核心特性" --json
pnpm mdkit props set README.md status draft --dry-run --diff
```

使用 `pnpm build:cli` 生成独立命令行工具，或用 `pnpm build:desktop-cli` 构建同时包含桌面端和 CLI 的安装包。这两个命令额外需要 Bun。原有桌面端开发和构建流程不依赖 Bun。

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

### Windows 启动与故障恢复

主窗口在编辑界面就绪后显示。如果启动超过 800 毫秒且已加载页面，则先显示不透明的启动界面。5 秒后提示仍在加载，10 秒后可继续等待、重新加载、查看日志或关闭窗口。页面没有响应时，Windows 会显示原生恢复对话框。

如果 React 渲染失败，优先选择 **恢复编辑器**。此操作会保留应用内存中的标签页和文档。重新加载整个页面、退出应用或 WebView2 进程崩溃可能导致未保存的内容丢失。

启动日志位于 `%LOCALAPPDATA%\com.acegain.mdkit\logs\startup.log`，记录时间、耗时、阶段和故障类别，不写入文档内容、文档路径或异常原文。达到 128 KiB 后保留一份轮换日志。

运行 `node tests/startup.browser.mjs` 检查入口加载失败、超时后继续启动和渲染异常后的草稿恢复。测试会主动触发一次渲染异常。

### 检查面板布局

运行 `node tests/panelLayout.browser.mjs`，在无头 Chrome 中检查左右面板收展、设置保存、动画过渡和分屏操作。可用 `CHROMIUM_PATH` 指定浏览器可执行文件。

### 检查界面翻译

翻译资源在 [src/i18n/locales](./src/i18n/locales)。React 组件使用 `useTranslation()`，普通模块从 `src/i18n/index.ts` 导入 `t`，例如 `t($ => $.editor.save)`。类型直接从英文资源推导。使用完整句子和具名参数，数量通过 `count` 传入。原生错误码对应 `native.json`，启动和恢复提示共用 `startup.json`。

- `pnpm i18n:extract` 提取新增的翻译键，保留动态键。请补全三种语言的文案。
- `pnpm i18n:check` 核对翻译键、参数、复数规则和语言回退，不改写资源文件。
- `pnpm test:i18n` 额外运行 Chrome 实测，覆盖语言切换、搜索、文档保护、撤销历史和启动恢复。

### 检查主题对比度

`pnpm test` 会同时检查 Neutral 浅色和深色主题。正文对比度的项目目标为 7:1，辅助文字和语法高亮为 4.5:1，必要图标、控件边界和状态标记为 3:1。装饰线和可操作控件使用不同的颜色变量。

修改主题或升级 Astryx、Milkdown、CodeMirror、Mermaid 后，运行 `pnpm test:contrast`。脚本启动独立的本地 Vite 服务和无头 Chrome，检查两种主题下的编辑器、设置、搜索和命令面板。可用 `CHROMIUM_PATH` 指定本机 Chrome 或 Edge 可执行文件。

脚本会在 Mermaid 渲染期间模拟连续切换主题、编辑、清空、改语言、删除和切换标签页，检查过期的图表或错误信息是否覆盖新内容。主题往返测试会等字体加载、过渡和布局稳定，核对节点文字、连线和实际配色，再比较恢复原主题后的图像。比对只忽略抗锯齿差异，以及两张图中同一边缘上每个 RGB 通道最多 1 级的取整误差。图片尺寸变化或其他像素差异都会触发失败。

截图检查失败时，终端会打印诊断目录。默认保存在系统临时目录，设置 `CONTRAST_SCREENSHOTS` 后改用指定目录。目录中包含已采集的截图和 `state.json`，有前后两张图时还会生成 `diff.png`。红色标出实际差异，黄色标出抗锯齿和边缘取整差异。

要留图比对，可在 PowerShell 中指定截图目录并运行测试。

```powershell
$env:CONTRAST_SCREENSHOTS = Join-Path $env:TEMP 'mdkit-contrast'
pnpm test:contrast
```

浏览器测试会将无法自动判定的内容列为 `manual review`。复查时重点关注渐变、叠层、图表和细线图标。Windows 桌面端还需在不同壁纸下检查 Mica 标题栏，覆盖窗口获得和失去焦点的状态。

### 构建自动更新包

普通 `pnpm tauri build` 无需更新私钥。发布自动更新时使用 `pnpm build:updater`，它会加载 `src-tauri/tauri.updater.conf.json`，为安装包生成同名的 `.sig` 文件。更新签名与操作系统的代码签名相互独立。

发布前同步修改 `package.json`、`src-tauri/tauri.conf.json` 和 `src-tauri/Cargo.toml` 的版本，运行 `cargo test --manifest-path src-tauri/Cargo.toml` 同步锁文件，再运行 `pnpm test` 检查版本一致性。

以 Windows x64 的 NSIS 和 MSI 安装包为例，在项目根目录使用 PowerShell 执行以下命令。私钥路径按本机存放位置设置，如有密码，请通过安全的环境变量提供 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = Join-Path $HOME '.tauri/md-kit/updater.key'
pnpm build:updater --bundles nsis msi --ci
if ($LASTEXITCODE -ne 0) { throw '更新包构建失败' }
pnpm exec astryx doctor --built dist
if ($LASTEXITCODE -ne 0) { throw '前端构建检查失败' }
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
$env:MD_KIT_UPDATE_NOTES = "MD Kit $version 正式版"
pnpm updater:manifest "windows-x86_64=src-tauri/target/release/bundle/nsis/MD Kit_${version}_x64-setup.exe" "windows-x86_64-msi=src-tauri/target/release/bundle/msi/MD Kit_${version}_x64_en-US.msi"
```

`pnpm updater:manifest` 使用应用内置公钥校验安装包及签名中的版本号，在 `src-tauri/target/release/bundle/` 下生成 `latest.json`，并把安装包和签名复制到同一目录，文件名中的空格替换为连字符。请上传这些副本。多个平台请在同一条命令中传入所有 `平台=文件路径` 参数。可通过 `MD_KIT_UPDATE_NOTES` 设置本次更新说明。

将安装包、对应的 `.sig` 和 `latest.json` 一起上传到标签为 `v<版本号>` 的 GitHub 正式 Release，保留文件名并设为最新版本。客户端从 [最新版本清单](https://github.com/AceGain/md-kit/releases/latest/download/latest.json) 获取更新，仅安装版本更高且签名有效的包。

**请加密备份更新私钥，切勿将私钥提交到仓库或上传为 Release 附件。** 后续更新必须使用与客户端内置公钥配对的私钥签名。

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
