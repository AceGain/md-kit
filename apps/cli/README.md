# MD Kit CLI

命令行帮助和常见错误提示支持简体中文、繁體中文和英文，依次读取 `LC_ALL`、`LC_MESSAGES`、`LANG`，未设置时使用运行环境的区域设置。命令、选项、JSON 字段名和错误码在各语言下保持一致。

`mdkit-cli` 直接操作磁盘上的文档。只有 `mdkit-cli app` 需要桌面端运行。两者不会自动切换，避免把磁盘上的旧版本当作正在编辑的内容。

## 运行

CLI 和 MCP 服务共用一个 Rust 可执行文件 `mdkit-cli`（Windows 为 `mdkit-cli.exe`），运行时无需安装开发工具。桌面安装包和自动更新包默认包含 CLI 与 Skill。

Windows 安装后，可执行文件位于安装目录下的 `cli` 文件夹。NSIS 默认添加到用户 PATH，MSI 默认添加到系统 PATH，安装时可取消勾选。更新沿用安装选项，卸载时清理安装程序添加的路径。安装后重新打开终端和 AI 客户端，再运行 `mdkit-cli capabilities --json`。如果命令不可用，请在「设置 → AI 集成」中复制完整路径。该页检测的是 MD Kit 启动时继承的 PATH，修改 PATH 后请重启 MD Kit。

Windows 全新安装和升级后都只提供 `mdkit-cli.exe`。升级会清理 `mdkit.exe` 和 `mdkit-fs.exe`。请将旧脚本及 MCP 客户端配置中的 `command` 改为 `mdkit-cli.exe` 或其完整路径。`mcp serve` 和 `mcp` 均可启动服务。

在「设置 → AI 集成」下选择要开放的文件夹，复制 MCP 配置并合并到 AI 客户端的配置文件中。默认只读，不开放桌面端会话。也可在此安装 Codex Skill，已有的同名目录不会被覆盖。用户自行安装的 Skill 在卸载桌面应用时保留。

## 从源码构建

单独构建 CLI 和 MCP 服务只需支持 2024 Edition 的 Rust 工具链。在仓库根目录运行 `cargo build --locked --release -p mdkit-cli`，可执行文件位于 `target/release/`。

已安装 pnpm 时，可用 `pnpm mdkit` 代替下文的 `mdkit-cli`，例如 `pnpm mdkit read article.md --json`。桌面开发还需要 Node.js、pnpm 和 [Tauri 构建环境](../../docs/development.zh-CN.md)。先运行 `pnpm install` 和 `pnpm build:cli`，再运行 `pnpm tauri dev`，即可在开发版设置中检查 CLI 状态。

| 目的 | 命令 |
| --- | --- |
| 查看命令和参数 | `mdkit-cli --help`、`mdkit-cli section replace --help` |
| 机器可读的完整命令定义 | `mdkit-cli capabilities --json` |
| 查看指定命令的 JSON Schema | `mdkit-cli schema section.replace --json` |
| 构建独立版到 `target/release/` | `pnpm build:cli` |
| 打包桌面端与 CLI | `pnpm tauri build` 或 `pnpm build:updater` |
| 文件核心、CLI、MCP 测试 | `pnpm test:cli` |
| 编辑器与桥接测试 | `pnpm test`，另用 `pnpm --dir apps/desktop exec node tests/browser/appBridge.browser.mjs` 测试真实编辑器撤销（需要 Chrome 或设置 CHROMIUM_PATH） |

## 磁盘操作

```bash
mdkit-cli read article.md --json
mdkit-cli outline article.md --json
mdkit-cli stats article.md --json
mdkit-cli create new.md --title "开发记录"
mdkit-cli section get article.md --heading "安装" --json
mdkit-cli section replace article.md --line 18 --text "新的正文" --dry-run --diff
mdkit-cli props get article.md --json
mdkit-cli props set article.md tags '["AI","Markdown"]' --type list --dry-run --diff
mdkit-cli props set article.md published true --type boolean
mdkit-cli props remove article.md draft
mdkit-cli props validate article.md
mdkit-cli workspace tree ./docs --all --json
mdkit-cli search "安装方法" --root ./docs --json
mdkit-cli assets list article.md --json
mdkit-cli assets add article.md ./screenshot.png --dir images
mdkit-cli links check ./docs --json
```

- 文档支持 UTF-8 的 `.md`、`.markdown`、`.mdx`、`.mdown`、`.mkd` 和 `.txt`。读取时以 LF 表示换行并去除 BOM。哈希基于原始字节，写回时复用桌面端的换行和 BOM 处理逻辑。创建文件要求父目录已存在。
- `--root DIR` 指定工作区，相对路径以此为基准，拒绝越界路径。省略时，直接 CLI 允许显式文件路径，默认从当前目录搜索。工作区限制用于避免误操作，不能替代操作系统隔离。
- 章节通过完整标题或大纲中从 1 开始的行号定位。标题重复时传 `--line`。读取和替换范围为标题之后到下一个同级或更高级标题之前，包含子章节和空行。替换时保留标题。空输入会清空正文。
- `props set` 默认设置文本，也可指定 `--type number|boolean|date|list`。列表用 JSON 字符串数组表示。属性校验使用桌面端的可编辑性规则，无法无损处理的 YAML 会报错。
- `workspace tree` 默认只列文件夹和文档。`search` 只搜索已保存内容，最多 100 条，最多进入 32 层子目录。遇到截断或无法完整扫描时检查 `truncated`。
- `assets add` 复制图片到文档子目录，返回可插入的相对路径，不修改正文。新建文档和复制图片都拒绝覆盖。`assets list` 列出内联 Markdown 图片。`links check` 检查本地 Markdown 链接、图片和引用定义的目标是否存在，跳过网址和纯锚点。查看 `issues` 和 `unreadable`，命令成功只表示检查已执行。
- `--json` 在标准输出返回一个对象。错误包含 `ok: false` 和 `error.code`、`error.message`。退出码 0 表示成功，2 表示参数错误，3 表示文档冲突，其他失败为 1。普通文本模式下，`read`、`section get` 和 `app active` 直接输出正文。

### 在 AI 读取和写入之间检查版本

以下 PowerShell 示例只预览变更。确认差异后移除 `--dry-run` 即可用同一个哈希提交。`--diff` 单独使用时仍会写入。

```powershell
$doc = mdkit-cli props get article.md --json | ConvertFrom-Json
mdkit-cli props set article.md status published --if-match $doc.hash --dry-run --diff --json
```

`write` 整篇替换必须传 `--if-match`。章节和属性编辑也建议传入。若收到 `DOCUMENT_CONFLICT`，重新读取并核对变化，不能盲目重试。即使没有传哈希，提交时也会复核本次命令读到的文件原文。预览返回当前 `hash` 和预计的 `nextHash`。

`write`、`create`、`section replace` 和 `app replace-selection` 可用 `--stdin` 代替 `--text`，`props set` 可用它代替最后的值。请通过 UTF-8 输入流传入原文，注意部分 Shell 管道会在末尾增加换行。

## 桌面联动

启动支持 CLI 的 MD Kit 桌面版本。命令不会启动新窗口。桌面端通过当前用户的本地命名管道或 Unix 套接字通信，运行时会话信息保存在 `~/.mdkit/desktop.json`。请勿分享此文件。桌面请求和响应各限 8 MiB。

```powershell
mdkit-cli app tabs --json
mdkit-cli app open article.md --line 18
mdkit-cli app view split
mdkit-cli app active --json
$sel = mdkit-cli app selection --json | ConvertFrom-Json
mdkit-cli app replace-selection --tab-id $sel.tabId --revision $sel.revision --selection-id $sel.selectionId --text "替换文本" --dry-run --json
```

- 视图支持 `source`、`preview` 和 `split`。指定行号时，纯预览会切换到源码。分屏操作最近聚焦的编辑器。
- 替换前确认 `replaceable` 为真。源码支持单个非空选区和多行 Markdown。预览只支持同一格式文本片段内的单行纯文本替换。变更可撤销，并遵循桌面端自动保存设置。`--dry-run` 不执行替换。
- 保存时传最新的 `mdkit-cli app save --tab-id ID --revision N`。无路径草稿需先在桌面端另存为。文档、选区变更或请求超时后应重新读取，避免重复执行写操作。

## MCP 与 Skill

`mdkit-cli mcp` 通过标准输入输出连接 AI 客户端。客户端启动进程时指定工作区和权限，工具调用无法覆盖它们。以下示例仅允许读取指定目录中的磁盘文档。

```json
{
  "mcpServers": {
    "mdkit": {
      "command": "C:/Tools/MD Kit/cli/mdkit-cli.exe",
      "args": ["mcp", "--root", "D:/Notes"]
    }
  }
}
```

省略 `--root` 时 MCP 固定为服务启动目录。按需在启动参数中添加权限。

| 参数 | 授权范围 |
| --- | --- |
| `--allow-write` | 开放磁盘修改工具。修改已有文档必须传 `ifMatch`，值取自读取结果的 `hash` |
| `--allow-app` | 开放桌面只读工具。可读取整个当前用户会话中的标签、活动文档和选区，包括未保存及工作区外的内容 |
| 两者同时启用 | 另可打开文档、切换视图、替换选区和保存当前标签。`app.open` 的文件路径受工作区限制，已打开标签的操作以会话为范围 |

工具名采用 `mdkit_section_replace`、`mdkit_app_selection` 等形式。参数用 camelCase，例如 `dryRun` 和 `tabId`。配套的 [MD Kit Skill](../../skills/md-kit/SKILL.md) 提供 AI 操作指南。

### 在 Codex 中使用 Skill

将发行包中的整个 `skills/md-kit` 文件夹复制到 `$CODEX_HOME/skills/md-kit`，未设置 `CODEX_HOME` 时使用 `~/.codex/skills/md-kit`。保留 `agents/openai.yaml` 和 `scripts/Invoke-MdKit.ps1`。Windows 上若没有把 CLI 加入 PATH，可将 `mdkit-cli.exe` 和 `LICENSE` 放到该 Skill 的 `bin` 子目录。更新独立版时同步更新这些文件。

新会话中可以输入 `$md-kit` 调用，也可以直接描述要在 MD Kit 中完成的操作。PowerShell 7 的 UTF-8 预览示例见 [Skill 的 Windows 输入说明](../../skills/md-kit/SKILL.md#windows-输入)。
