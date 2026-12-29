# MD Kit 开发指南

[返回项目首页](./README.zh-CN.md) · [使用指南](./guide.zh-CN.md) · [命令行与 MCP](../apps/cli/README.md)

## 快速开始

### 环境要求

单独构建 CLI 和 MCP 服务只需支持 2024 Edition 的 Rust 工具链。桌面端还需要前端工具和平台依赖。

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

仅调试前端界面时可运行 `pnpm dev`。浏览器模式不提供原生文件系统能力。

### CLI 与 MCP

在仓库根目录构建和测试。CLI 和 MCP 服务共用一个可执行文件，Windows 默认输出为 `target/release/mdkit-cli.exe`。

```bash
# 仅使用 Rust 构建
cargo build --locked --release -p mdkit-cli

# 通过仓库脚本运行、构建和测试
pnpm mdkit capabilities --json
pnpm build:cli
pnpm test:cli
```

在桌面开发版中检查「设置 → AI 集成」前，请先构建 CLI。使用 `mdkit-cli mcp` 启动 MCP 服务，工作区和权限配置见 [CLI 与 MCP 指南](../apps/cli/README.md)。

### 生产构建

```bash
# 构建当前平台的桌面端安装包，包含 CLI 和 Skill
pnpm tauri build

# 仅执行 TypeScript 类型检查与前端构建
pnpm build
```

## 技术栈

- **共享核心** 由 Rust 实现文档和工作区操作，供 Tauri 桌面端、CLI 和 MCP 服务复用。
- **桌面容器与后端**：[Tauri 2](https://tauri.app/) + Rust (Edition 2024)
- **前端框架**：[React 19](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/) + [Vite](https://vite.dev/)
- **界面与主题**：[Meta Astryx](https://github.com/meta/astryx) （Neutral、GitHub、Solarized） + [Heroicons](https://heroicons.com/) / [Lucide](https://lucide.dev/)
- **编辑器引擎**：[Milkdown Crepe](https://milkdown.dev/)（所见即所得）+ [CodeMirror 6](https://codemirror.net/)（源码模式与代码高亮）
- **扩展渲染**：[KaTeX](https://katex.org/)（数学公式）+ [Mermaid](https://mermaid.js.org/)（图表）+ [yaml](https://github.com/eemeli/yaml)（Frontmatter 解析）
- **状态管理**：[Zustand](https://zustand.docs.pmnd.rs/)

## 测试

### 核对桌面文档行为

在仓库根目录依次运行以下检查。

```powershell
pnpm test
pnpm test:cli
cargo test --locked -p md-kit
pnpm --dir apps/desktop exec node tests/browser/nativeEdits.browser.mjs
pnpm --dir apps/desktop exec node tests/browser/appBridge.browser.mjs
pnpm --dir apps/desktop exec node tests/native/desktop.mjs
```

前两个浏览器脚本模拟 Tauri 通信，检查编辑器选区、撤销、草稿、属性编辑和应用桥接。最后一个脚本用 Cargo 构建独立的 `native_desktop` 示例程序，在本机 WebView 里运行桌面状态管理和真实 Tauri 命令。它需要图形桌面和空闲的本地端口 `14378`。脚本创建临时工作区，检查文件字节、附件、搜索、外部修改、并发保存、移动和删除。最后输出 6 万行样例的耗时和可用的 JS 堆统计。比较性能时使用同一台设备，单独运行多次。

使用 `pnpm --dir apps/desktop exec node tests/native/desktop.mjs --compare-io` 可追加 9 轮读写对照。在同一个 WebView 中交替运行原始字符串接口和结构化文档接口。两组分别写入独立的临时文件，脚本核对每份文件的字节并打印打开和保存的耗时中位数。开发构建对共享文档核心和摘要依赖开启编译优化，保留调试信息和断言。

桌面端有几处需要保留的行为边界。

- Rust 读取文档时返回规范化正文、路径比较键和磁盘格式。文件变更检查使用正文摘要筛选通知，保存仍会核对原文件的完整字节。写入、目录操作和图片落盘共用桌面进程内的队列。前端保留保存时的文本快照、对话框和过期响应检查。
- 搜索优先使用打开的草稿。范围内的正文总长超过 131072 个 UTF-16 码元，或原生扫描期间标签发生变化时，由前端合并编辑器内容和 Rust 磁盘结果。这能避免大文件查询反复传输全文。
- [大纲共用样例](../tests/fixtures/markdown-structure.json) 同时由 `pnpm test` 和 `pnpm test:cli` 运行。修改解析器时核对标题标识、级别、原始行号、块范围和扩展开关。标题中间的 `U+2028` 在前端会阻止标题识别，在 Rust 中会变成空格。`U+FEFF` 在前端折叠为空格，在 Rust 中会保留。编辑器继续使用本地解析缓存，避免每次按键传输全文。

与 `3780e53` 对照时，以下旧行为需单独复查。含 `.\` 的路径可能打开重复标签。保存回执晚于重命名时，最近记录可能出现旧路径。扫描期间关闭文件可能暂时漏掉该文件。打开文档和磁盘搜索在 emoji 附近的摘要截断位置可能不同。未闭合的 YAML 头在编辑器中可作为正文显示，CLI 的属性操作可能报错。调整这些行为时应单独验证用户可见结果。

### 检查启动与恢复

运行 `pnpm --dir apps/desktop exec node tests/browser/startup.browser.mjs` 检查入口加载失败、超时后继续启动和渲染异常后的草稿恢复。测试会主动触发一次渲染异常。

运行 `pnpm test:lazy`。测试使用生产构建验证空工作区不会加载编辑器，检查分屏并行加载、关闭标签时的清理，以及加载失败后重试能否恢复草稿。

### 检查面板布局

运行 `pnpm --dir apps/desktop exec node tests/browser/panelLayout.browser.mjs`，在无头 Chrome 中检查左右面板收展、设置保存、动画过渡和分屏操作。可用 `CHROMIUM_PATH` 指定浏览器可执行文件。

### 检查界面翻译

翻译资源在 [apps/desktop/src/i18n/locales](../apps/desktop/src/i18n/locales)。React 组件使用 `useTranslation()`，普通模块从 `apps/desktop/src/i18n/index.ts` 导入 `t`，例如 `t($ => $.editor.save)`。类型直接从英文资源推导。使用完整句子和具名参数，数量通过 `count` 传入。原生错误码对应 `native.json`，启动和恢复提示共用 `startup.json`。

- `pnpm i18n:extract` 提取新增的翻译键，保留动态键。请补全三种语言的文案。
- `pnpm i18n:check` 核对翻译键、参数、复数规则和语言回退，不改写资源文件。
- `pnpm test:i18n` 额外运行 Chrome 实测，覆盖语言切换、搜索、文档保护、撤销历史和启动恢复。

### 检查主题对比度

调整 `apps/desktop/src/themes/` 下的主题定义或调色板后，运行 `pnpm build:themes` 重新生成 `neutral/mdkit.*`，并将生成文件一起提交。

`pnpm test:themes` 检查主题预览、设置恢复、首帧、分屏、撤销、Mermaid 和独立语法配色。设置 `THEME_SHOTS` 可保存截图。

`pnpm test` 会检查三套主题的浅色和深色令牌。正文对比度的项目目标为 7:1，辅助文字和语法高亮为 4.5:1，必要图标、控件边界和状态标记为 3:1。装饰线和可操作控件使用不同的颜色变量。

修改主题或升级 Astryx、Milkdown、CodeMirror、Mermaid 后，运行 `pnpm test:contrast`。脚本启动独立的本地 Vite 服务和无头 Chrome，检查三套主题在明暗两种模式下的编辑器、设置、搜索和命令面板。可用 `CHROMIUM_PATH` 指定本机 Chrome 或 Edge 可执行文件。

脚本会在 Mermaid 渲染期间模拟连续切换主题、编辑、清空、改语言、删除和切换标签页，检查过期的图表或错误信息是否覆盖新内容。主题往返测试会等字体加载、过渡和布局稳定，核对节点文字、连线和实际配色，再比较恢复原主题后的图像。比对只忽略抗锯齿差异，以及两张图中同一边缘上每个 RGB 通道最多 1 级的取整误差。图片尺寸变化或其他像素差异都会触发失败。

截图检查失败时，终端会打印诊断目录。默认保存在系统临时目录，设置 `CONTRAST_SCREENSHOTS` 后改用指定目录。目录中包含已采集的截图和 `state.json`，有前后两张图时还会生成 `diff.png`。红色标出实际差异，黄色标出抗锯齿和边缘取整差异。

要留图比对，可在 PowerShell 中指定截图目录并运行测试。

```powershell
$env:CONTRAST_SCREENSHOTS = Join-Path $env:TEMP 'mdkit-contrast'
pnpm test:contrast
```

浏览器测试会将无法自动判定的内容列为 `manual review`。复查时重点关注渐变、叠层、图表和细线图标。Windows 桌面端还需在不同壁纸下检查 Mica 标题栏，覆盖窗口获得和失去焦点的状态。

## 构建自动更新包

正式发布请使用 [GitHub Actions 六平台发布指南](./release.zh-CN.md)。以下操作供本地 Windows 构建和验签使用。不要用单一平台的清单覆盖已发布的多平台清单。

项目脚本 `pnpm tauri build` 和 `pnpm build:updater` 默认使用与正式发布一致的安装格式。Windows 生成多语言 EXE，macOS 生成 DMG，Linux 生成 AppImage、DEB 和 RPM。

普通 `pnpm tauri build` 无需更新私钥。发布自动更新时使用 `pnpm build:updater`，它会加载 `apps/desktop/src-tauri/tauri.updater.conf.json`，为安装包生成同名的 `.sig` 文件。更新签名与操作系统的代码签名相互独立。

发布前同步修改 `package.json`、`apps/desktop/src-tauri/tauri.conf.json` 和 `apps/desktop/src-tauri/Cargo.toml` 的版本，运行 `cargo test -p md-kit` 同步锁文件，再运行 `pnpm test` 检查版本一致性。

以 Windows x64 的 NSIS 安装包为例，在项目根目录使用 PowerShell 执行以下命令。私钥路径按本机存放位置设置，如有密码，请通过安全的环境变量提供 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = Join-Path $HOME '.tauri/md-kit/updater.key'
pnpm build:updater --bundles nsis --ci
if ($LASTEXITCODE -ne 0) { throw '更新包构建失败' }
pnpm check:build
if ($LASTEXITCODE -ne 0) { throw '前端构建检查失败' }
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
$env:MD_KIT_UPDATE_NOTES = "MD Kit $version 正式版"
pnpm updater:manifest "windows-x86_64-nsis=target/release/bundle/nsis/MD Kit_${version}_x64-setup.exe"
```

`pnpm updater:manifest` 使用应用内置公钥校验安装包及签名中的版本号，在 `target/release/bundle/` 下生成 `latest.json`，并把安装包和签名复制到同一目录，文件名中的空格替换为连字符。请上传这些副本。多个平台请在同一条命令中传入所有 `平台=文件路径` 参数。可通过 `MD_KIT_UPDATE_NOTES` 设置本次更新说明。

将安装包、对应的 `.sig` 和 `latest.json` 一起上传到标签为 `v<版本号>` 的 GitHub 正式 Release，保留文件名并设为最新版本。客户端从 [最新版本清单](https://github.com/AceGain/md-kit/releases/latest/download/latest.json) 获取更新，仅安装版本更高且签名有效的包。

**请加密备份更新私钥，切勿将私钥提交到仓库或上传为 Release 附件。** 后续更新必须使用与客户端内置公钥配对的私钥签名。

## 项目结构

```text
md-kit/
├── apps/
│   ├── desktop/                # 桌面应用，前端构建输出到 dist/
│   │   ├── src/                # React 界面、编辑器、状态管理、主题和翻译
│   │   ├── src-tauri/          # Tauri 原生端、安装器及更新配置
│   │   ├── public/             # 静态资源
│   │   ├── build/              # Vite 构建插件
│   │   ├── tests/              # unit、browser 和 windows
│   │   └── package.json        # 桌面端依赖和脚本
│   └── cli/                    # Rust CLI、MCP、翻译、测试与打包脚本
├── crates/
│   ├── mdkit-core/             # 文档和工作区共享逻辑
│   └── mdkit-protocol/         # 桌面端与 CLI 的通信协议
├── skills/md-kit/              # 配套 Skill
├── scripts/release/            # 打包、签名、校验与发布
├── tests/                      # 跨应用集成测试与发布流程测试
├── docs/                       # 多语言说明、开发与发布指南
├── Cargo.toml                  # Rust 工作区，统一输出到 target/
├── pnpm-workspace.yaml         # pnpm 工作区
└── package.json                # 应用版本和仓库级命令入口
```

## 参与贡献

提交步骤和各类改动的检查命令见[贡献指南](../.github/CONTRIBUTING.md)。参与讨论和评审时请遵守[社区行为准则](../.github/CODE_OF_CONDUCT.md)。

遇到 Bug 或有新需求，请使用[议题表单](https://github.com/AceGain/md-kit/issues/new/choose)。疑似漏洞请按[安全策略](../.github/SECURITY.md)私下报告。
