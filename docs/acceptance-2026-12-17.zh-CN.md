# MD Kit 重构功能验收报告

2026-12-17 · Windows x64 · 1.0.0 · 本地 Release 构建

**结论**　Windows x64 已执行的功能检查通过。16 个磁盘命令与 7 个实时桌面命令均有测试覆盖，CLI 和 MCP 以同一份 Rust 程序交付。原生性能测试已按要求中止，性能由项目维护者另行验收。本报告不作性能结论。

## 范围与基线

使用工作区原有的 1.0.0 生产前端、桌面程序、Bun CLI 和文件助手作为基线。重构前已有的三语 README、AI 集成和安装器改动分别保存在 `f247e2c`、`9530b39`。旧的生产二进制来自本机留存的构建，未重新从该提交编译。本地对照文件归档在 `target/before-refactor-20261217/`，其中 `SHA256SUMS.txt` 记录了旧程序与安装包的校验值。该目录不纳入 Git，清理 Cargo 构建目录时会被一并删除。

| 里程碑 | 实现 |
| --- | --- |
| `5337a15` | 记录生产前端、命令行、MCP 基线 |
| `5acd329` | 按视图拆分编辑器 JS 与 CSS，支持加载失败重试 |
| `ebf54cc` | Cargo 工作区、共享文档核心、桌面通信类型、原生属性编辑及混合换行 |
| `487dd49` | 合并 Rust CLI 与 MCP，移除旧 TypeScript 入口、Bun 构建与文件助手 |
| `bdac9ef` | 修复大块插入导致补丁包含未修改段落的问题 |
| `0b9f457` | 增加属性编辑异步冲突、撤销与混合换行测试 |
| `db47901` | 启动文件提前请求预览资源，模块就绪后挂载 |
| `ce83f5e` | 静态链接 Windows CLI 所需的 Visual C++ 运行库，解决沙箱中缺少运行库导致无法启动的问题 |
| `6f8ab44`、`75d7e47` | 合并首屏文档渲染，提前请求欢迎文档资源 |
| `4e5e71b` | Windows 原地升级保留旧命令路径并覆盖安装后的桌面通信 |
| `ee17d33` | 修复首启预加载样式失败后无法重试，增加真实请求失败的生产回归测试 |
| `d725598` | 用原版客户端逐项比较新旧 MCP 元数据与读取结果 |
| `0dafb75` | 增加浏览器、命令行和 WebView2 交替测量脚本 |
| `0d3e9f9` | 在已安装的 WebView2 桌面上验证真实选区替换、版本冲突和撤销 |

### 运行边界

- `mdkit-core` 提供磁盘文档、原子保存、工作区搜索、资源与链接、章节、属性、哈希、换行和补丁逻辑。桌面端和 CLI 直接调用库，磁盘命令不再启动文件助手。
- `mdkit-protocol` 共享桌面会话描述、方法、请求和帧大小。桌面负责实时标签页、选区、版本和撤销。CLI 连接失败时不会用磁盘内容冒充实时文档。
- `mdkit-cli` 用 clap 和 rmcp 实现命令行与 stdio 服务。保留 `mcp serve`，同时接受 `mcp`。命令定义、权限、参数校验和执行入口在 Rust 中共用。
- React 保留编辑器实时解析、动作和撤销栈，浏览器预览保留必要的本地逻辑。属性提交仅传 YAML 头部，旧响应不能覆盖新草稿。混合换行原生保存使用 Rust，对每次按键没有新增 IPC。
- Node.js 与 pnpm 仍用于前端和构建测试。TypeScript MCP SDK 仅用于独立客户端测试与测量。CLI 正常依赖树没有 Tauri、WebView 或 JS 运行时。
- 空工作区与设置不请求编辑器。源码模式加载 CodeMirror，预览模式加载 Milkdown 及其代码块依赖，分屏并发加载。已知首屏有文档时，最多等 150 ms 合并初始渲染，下载继续时仍能看到加载或重试界面。

## 功能验收

使用 Windows 11 x64、WebView2 159.0.4402.55 和 Chrome 159.0.8154.59。工具链由 mise 提供，版本为 Node.js 26.15.0、pnpm 12.28.0 和 Rust 1.100.1。

| 检查项 | 结果及覆盖 |
| --- | --- |
| 应用测试 | 旧版 170/170，新版 170/170。涵盖编辑、保存、工作区、外部修改、更新会话、语言和主题 |
| Rust 工作区 | 54/54。桌面 26，CLI 7，核心 17，文件安全集成 3，协议 1 |
| 命令行与 MCP | 原版 8/8，新版调试及发布各 11/11。三语帮助、JSON、退出码、UTF-8 输入、路径限制、IPC 鉴权、工具发现和调用 |
| 旧程序差异测试 | 69/69，16 个磁盘命令。对比 JSON、标准错误、退出码与工作区文件字节。含 BOM、混合换行、中文、YAML、重复标题、长补丁、过期哈希与只预览不写盘 |
| 旧客户端兼容 | 通过 TypeScript SDK 1.32.2（协议 2025-11-25）连接新旧程序，逐项比较四种权限下的工具名称、顺序、描述、输入结构、注解和读取结果。另测 2026-07-28 的直接发现及调用 |
| 桌面桥与编辑器 | 真正的 CodeMirror、Milkdown 实例和撤销栈。模拟桌面传输验证非空选区替换、版本校验、YAML 头部更新、迟到响应、保存顺序及混合换行 |
| 生产分包 | 空白与设置、预览、源码、分屏、脚本及样式请求阻断、重试、关闭时取消挂载、草稿保留及复用 |
| 界面回归 | 启动故障恢复、AI 设置与 MCP 配置、Skill、面板布局、导航、Mermaid 竞态、892 项对比度检查及三语浏览器测试通过 |
| 静态检查 | Cargo fmt、Clippy 全工作区全部目标并拒绝警告、前端类型检查、国际化检查、Git 空白检查通过。Astryx 构建检查 15 通过、0 警告、0 失败 |
| Windows PATH | Windows PowerShell 5.1 和 PowerShell 7.7 验证长 PATH、原有路径、重复安装、取消勾选逻辑、注册表类型和清理。主机测试使用临时注册表键 |

### 命令和权限

| 入口 | 已验证的命令 |
| --- | --- |
| 只读磁盘 | `read`、`outline`、`stats`、`section.get`、`props.get`、`props.validate`、`workspace.tree`、`search`、`assets.list`、`links.check` |
| 写入磁盘 | `create`、`write`、`section.replace`、`props.set`、`props.remove`、`assets.add` |
| 只读桌面 | `app.tabs`、`app.active`、`app.selection` |
| 操作桌面 | `app.replace-selection`、`app.save`、`app.open`、`app.view` |

MCP 默认提供 10 个工具，仅 `--allow-write` 为 16 个，仅 `--allow-app` 为 13 个，同时启用为 23 个。工作区由宿主固定。MCP 的 `write`、`section.replace`、`props.set`、`props.remove` 需要 `ifMatch`，测试覆盖缺失和过期值。

### Windows 安装、升级和卸载（原重构版本）

> 后续版本已移除旧命令别名。全新安装和升级均仅提供 `mdkit-cli.exe`。本次补充验证了英文 MSI 从双文件名版本升级及卸载，已确认旧命令、文件助手和旧注册表标记均被清理。新版 MSI 全新安装和 NSIS 安装流程未完成复测。下表及文末校验值对应移除别名前的构建。

所有安装步骤在断网的 Windows Sandbox 内完成。沙箱已自带 WebView2，测试先在沙箱内补登记已有运行库版本，避免安装器尝试联网下载。旧版与新版的显示版本均为 1.0.0，测试的是本地静默覆盖安装。

| 检查 | 实测结果 |
| --- | --- |
| 独立命令行 | 单独复制 `mdkit-cli.exe` 后，可在没有开发环境的沙箱执行版本查询和 23 个命令的发现 |
| NSIS | 最终包从旧版 `/S /UPDATE` 升级、卸载、全新静默安装、再卸载通过。用户 PATH 不重复，卸载后移除添加的记录 |
| 英文 MSI | 静默安装旧版、覆盖升级、卸载、全新安装、再卸载通过。系统 PATH 不重复，卸载后移除添加的记录。安装流程使用最后两次首屏资源调整前的包，安装逻辑和 CLI 与最终版相同 |
| 最终 MSI | 对英文、简体中文、繁体中文三份安装包读取 Windows Installer 数据库，核对语言 ID、文件表、兼容操作与 PATH 项。三份均只含 `md-kit.exe` 和 `mdkit-cli.exe` 两个可执行文件 |
| 两类安装器 | 升级后通过 `fsutil hardlink list` 验证旧 `mdkit.exe` 和新命令共用同一份文件，旧命令可调用。全新安装没有旧别名。均无 `mdkit-fs.exe`，Skill 脚本存在，能力列表为 23 项 |
| 桌面联调 | 已安装的最终 NSIS 版本通过 7 项桌面命令联调，覆盖按行打开、切换视图、空选区拒绝、非空选区预演与替换、过期版本拒绝、撤销及保存。用 Windows UI Automation 在 CodeMirror 中选中文本并调用撤销，保存后核对文件时间和全部字节。Milkdown 的非空替换和撤销通过浏览器中的真实编辑器验证 |

旧脚本和 MCP 客户端配置中使用的 `mdkit.exe` 需要改为 `mdkit-cli.exe` 或其完整路径。详见 [CLI 与 MCP 指南](../apps/cli/README.md)。

## 已知边界

- 已验证 Windows x64。没有验证 macOS、Linux、ARM64、公开发布、应用签名、真实在线升级或下载 WebView2。构建保留 1.0.0，未在宿主机安装，也未推送。
- Rust 与前端分别使用各自的 YAML、Markdown 解析库。现有样例通过不能证明任意文档的解析结果均相同。超过 2,048 个编辑步骤时采用有界回退算法，包含大量重复、重排段落的补丁可能与旧版的分块不同。
- rmcp 的 stdio 输入默认上限为 16 MiB，桌面 IPC 帧上限为 8 MiB。未验证超限负载的旧版兼容性。旧服务显式返回的可选 `execution.taskSupport = "forbidden"` 现由 SDK 省略。两版均不提供异步任务。
- Vite 仍报告有最小化后超过 500 kB 的分块。按需加载没有消除首次打开对应文档时解析编辑器的成本。Astryx 检查对象为生产产物，其信息项未包含完整源代码审查。

## 复测

以下复现命令已按当前仓库结构更新路径，使用 mise 提供的工具在仓库根目录运行。`$old` 指向保留的旧版生产文件，包含 `dist/` 与 `cli/`。旧命令行与文件助手必须位于同一目录。

```powershell
$old = (Resolve-Path target/before-refactor-20261217).Path
pnpm test
pnpm test:cli
pnpm i18n:check
cargo test --workspace --locked
cargo fmt --all -- --check
cargo clippy --workspace --locked --all-targets -- -D warnings
pnpm tauri build --ci
pnpm check:build
pnpm --dir apps/desktop exec node tests/browser/lazyEditors.browser.mjs
pnpm --dir apps/desktop exec node tests/browser/nativeEdits.browser.mjs
pnpm --dir apps/desktop exec node tests/browser/appBridge.browser.mjs
pnpm --dir apps/desktop exec node tests/browser/aiIntegration.browser.mjs
pnpm --dir apps/desktop exec node tests/browser/startup.browser.mjs
pnpm --dir apps/desktop exec node tests/browser/panelLayout.browser.mjs
pnpm --dir apps/desktop exec node tests/browser/i18n.browser.mjs
pnpm --dir apps/desktop exec node tests/browser/contrast.browser.mjs
./apps/desktop/tests/windows/cli-path.windows.ps1
$env:MDKIT_TEST_BIN = (Resolve-Path apps/cli/dist/mdkit-cli.exe).Path
node --test apps/cli/tests/*.test.mjs
node apps/cli/tests/parity.mjs "$old/cli/mdkit.exe" $env:MDKIT_TEST_BIN
```

在独立的 Windows Sandbox 中安装新版 NSIS，将 `tests/integration/appBridge.windows.ps1` 映射到 `C:\input`，将可写结果目录映射到 `C:\output`。在没有其他 MD Kit 实例时运行以下命令。

```powershell
C:\input\appBridge.windows.ps1 -Dir "$env:LOCALAPPDATA\MD Kit" -ExerciseEdits
```

## 最终构建校验

以下为本次未签名构建的 SHA-256。CLI 文件来自 `cli/dist/`，桌面程序和安装包来自 `target/release/`。

```text
3b57789606fa6cf184e2259a5f971f42d47cc0a2630326abacc0699cf510eb9c  mdkit-cli.exe
fcd1fb090ed19415eeddb3b008b710e000d0da0c5af7f2e8c15e0ab6bef8f548  md-kit.exe
81d3ad99560653adc2b04d0db6fc42880881e68daf79755a42c94a63ceaaaeb6  MD Kit_1.0.0_x64-setup.exe
349f1de61d3f243a0cfee4b8c33718cf560fa3fa905fd9a2f380cf9de065a69b  MD Kit_1.0.0_x64_en-US.msi
8bf56bc89e4eb2a3bd43a531f58ce1c71ad1f9e20fc8ba6082926560a08e730b  MD Kit_1.0.0_x64_zh-CN.msi
bffedff7f8dbb9a4886a90b7d84fba0ff3e744774ba373c6e5f7f695cae42b71  MD Kit_1.0.0_x64_zh-TW.msi
```
