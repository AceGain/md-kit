---
name: md-kit
description: 使用 MD Kit CLI 或 MCP 检索工作区、按章节编辑 Markdown、管理 YAML 属性，或操作桌面端的未保存文档和选区。在用户指定 MD Kit、mdkit-cli 命令或 MD Kit 中打开的标签页时使用。
---

# MD Kit

选择已授权的 `mdkit_*` MCP 工具或本地命令 `mdkit-cli`。Windows 可直接使用发行包中的 `mdkit-cli.exe` 或本 Skill 目录下的 `bin/mdkit-cli.exe`。在 MD Kit 源码根目录中可用 `pnpm mdkit` 代替 `mdkit-cli`。

用 `mdkit-cli capabilities --json` 查看能力，用 `mdkit-cli schema section.replace --json` 查看参数。MCP 客户端通过 `mdkit-cli mcp` 启动同一程序。CLI 使用 `--if-match` 等短横线参数，MCP 对应 `ifMatch` 等驼峰参数。仅使用客户端已开放的权限。

## 磁盘上的文档

文件命令只读取已保存的内容。用 `--root DIR` 限定范围，检索后检查 `truncated`。按章节修改时用 `outline` 获取标题行号，再用 `section get FILE --line N --json` 区分同名标题。章节正文包含子章节和空行，不含本级标题。保留用户未要求改动的子章节。

用 `props set` 修改单个 YAML 属性，列表用 `--type list` 和 JSON 字符串数组。编辑已有文档时将读取结果的 `hash` 传给 `--if-match`。仅预览时使用 `--dry-run --diff --json`，单独使用 `--diff` 仍会写入。提交后核对哈希或重读修改范围。多行正文通过 UTF-8 `--stdin` 传入。

## 桌面端的当前文档

用户提到当前标签、未保存的内容或选区时，使用 `app active --json` 或 `app selection --json`。桌面端不可用时不要用磁盘版本代替。替换前确认 `replaceable` 为真，将同一次读取的 `tabId`、`revision`、`selectionId` 传给 `app replace-selection`。富文本预览只接受单一格式片段内的单行纯文本，源码支持多行 Markdown。切换视图后重新读取选区。

选区替换可撤销，也可能触发自动保存。仅提供建议时不要执行替换。用户要求保存时，用最新版本执行 `app save --tab-id ID --revision N`。遇到冲突、选区变化或超时，先重读并核对当前状态，再决定是否重试，不强制覆盖或改写其他文件。

## Windows 输入

在 PowerShell 7 中，用 [Invoke-MdKit.ps1](scripts/Invoke-MdKit.ps1) 传递中文、多行文本或需保留的空行。脚本自动添加 `--json`，传入 `-Text` 时以无 BOM 的 UTF-8 写入 `--stdin`，不追加换行。空字符串会清空目标内容。下例中 `$skillDir` 为本文件所在目录，`$exe` 为可信的 `mdkit-cli.exe` 完整路径。

```powershell
$invoke = Join-Path $skillDir 'scripts/Invoke-MdKit.ps1'
$part = & $invoke -Executable $exe -Arguments @('section','get','笔记.md','--line','12')
$text = $part.content.Replace('原句', '修改后的句子')
$preview = & $invoke -Executable $exe -Text $text -Arguments @(
  'section','replace','笔记.md','--line','12','--if-match',$part.hash,'--dry-run','--diff'
)
$preview.diff
```
