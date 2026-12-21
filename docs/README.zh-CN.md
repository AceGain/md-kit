<p align="center">
  <img src="../apps/desktop/src-tauri/icons/128x128.png" alt="MD Kit" width="96" height="96">
</p>

<h1 align="center">MD Kit</h1>

<p align="center">
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--only-blue.svg" alt="License: GPL-3.0-only"></a>
  <a href="https://tauri.app/"><img src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&amp;logoColor=white" alt="Tauri 2"></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-19-20232a?logo=react" alt="React 19"></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript"></a>
</p>

<p align="center">
  <a href="../README.md">English</a> · <strong>简体中文</strong> · <a href="./README.zh-TW.md">繁體中文</a>
</p>

**MD Kit** 是一款桌面 Markdown 编辑器，适合整理本地笔记和编写项目文档。直接打开文件或整个文件夹，无需导入。你可以在所见即所得视图中写作、编辑 Markdown 源码，或分屏对照两者。

## 界面预览

![MD Kit 分屏视图，左侧是 Markdown 源码，右侧是渲染后的 Mermaid 流程图、任务列表和表格](./images/editor-zh-CN.png)

## 核心特性

- **双向编辑** — 在预览中调整表格，或在源码中修改图表。分屏时两侧实时更新，支持同步滚动。
- **技术写作** — 支持 GFM 表格和任务列表、代码高亮、Mermaid 图表及 KaTeX 数学公式。
- **工作区搜索** — 跨文件搜索全文，包括已打开标签页中尚未保存的修改。文档内可通过大纲跳转到指定章节。
- **文档属性与图片** — 通过表单或源码编辑 YAML 文档属性。粘贴的图片随文档保存在本地，正文使用相对路径引用。
- **文件冲突处理** — 当外部修改与本地编辑发生冲突时，MD Kit 会保留草稿并暂停自动保存，直到冲突解决。

界面支持简体中文、繁体中文和英文。更多用法见[使用指南](./guide.zh-CN.md)。

## 下载安装

在 [GitHub 最新版本](https://github.com/AceGain/md-kit/releases/latest) 中选择与你的系统和处理器匹配的安装包。Windows 下载 EXE，macOS 下载 DMG，Linux 可选 AppImage、DEB 或 RPM。此前使用 MSI 安装的用户，请手动切换到 Windows EXE，以便继续接收更新。如需自行构建，请按[本地开发](#本地开发)的步骤操作，将最后一条命令换成 `pnpm tauri build`。

## 命令行与 AI 集成

`mdkit-cli` 可直接按章节编辑文档、更新 YAML 属性和检查本地链接。通过 `mdkit-cli app` 还可以访问正在运行的编辑器，处理未保存的内容或当前选区。

同一个可执行文件通过 `mdkit-cli mcp` 启动 MCP 服务。配置示例见 [CLI 与 MCP 指南](../apps/cli/README.md)和 [MD Kit Skill](../skills/md-kit/SKILL.md)。

## 本地开发

安装 [Node.js](https://nodejs.org/)（LTS）、[pnpm](https://pnpm.io/)、支持 2024 Edition 的 [Rust 工具链](https://rustup.rs/) 和对应平台的 [Tauri 2 构建依赖](https://v2.tauri.app/start/prerequisites/)。

```sh
git clone https://github.com/AceGain/md-kit.git
cd md-kit
pnpm install
pnpm tauri dev
```

单独构建 CLI 和 MCP 服务只需 Rust。在仓库根目录运行 `cargo build --locked --release -p mdkit-cli`，可执行文件位于 `target/release/`。

运行 `pnpm test` 测试应用，运行 `pnpm test:cli` 测试 CLI 和 MCP。

## 参与贡献

MD Kit 由 [@AceGain](https://github.com/AceGain) 维护。可在 GitHub 查看[贡献者名单](https://github.com/AceGain/md-kit/graphs/contributors)。

- 在 [GitHub Issues](https://github.com/AceGain/md-kit/issues) 提问，或通过[议题表单](https://github.com/AceGain/md-kit/issues/new/choose)反馈问题、建议新功能。
- 提交 Pull Request 前请阅读[贡献指南](../.github/CONTRIBUTING.md)和[社区行为准则](../.github/CODE_OF_CONDUCT.md)。环境搭建和测试方法见[开发指南](./development.zh-CN.md)。
- 疑似漏洞请按[安全策略](../.github/SECURITY.md)私下报告。键盘操作和无障碍问题反馈见[无障碍说明](./ACCESSIBILITY.md)。

## 开源协议

[GNU 通用公共许可证第 3 版](../LICENSE)（`GPL-3.0-only`）。
