<p align="center">
  <img src="./apps/desktop/src-tauri/icons/128x128.png" alt="MD Kit" width="96" height="96">
</p>

<h1 align="center">MD Kit</h1>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0--only-blue.svg" alt="License: GPL-3.0-only"></a>
  <a href="https://tauri.app/"><img src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&amp;logoColor=white" alt="Tauri 2"></a>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React-19-20232a?logo=react" alt="React 19"></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript"></a>
</p>

<p align="center">
  <strong>English</strong> · <a href="./docs/README.zh-CN.md">简体中文</a> · <a href="./docs/README.zh-TW.md">繁體中文</a>
</p>

**MD Kit** is a desktop Markdown editor for local notes and project documentation. Open a file or an entire folder without importing anything. Write in the visual editor, edit the Markdown source, or keep both in view.

## Screenshot

![MD Kit in split view with Markdown source alongside a rendered Mermaid diagram, task list and table](./docs/images/editor-en.png)

## Key features

- **Two-way editing** — Edit a table in the preview or a diagram in the source. Both panes update as you type and can scroll together.
- **Technical writing** — Use GFM tables and task lists, syntax highlighting, Mermaid diagrams and KaTeX equations.
- **Workspace search** — Search across files, including unsaved edits in open tabs. Jump to a heading from the document outline.
- **Metadata and images** — Edit YAML front matter in a form or as source. Pasted images are stored alongside the document and linked by relative path.
- **File conflict handling** — If another tool changes a file while you have unsaved edits, MD Kit keeps your draft and pauses autosave until you resolve the conflict.

The interface supports English, Simplified Chinese and Traditional Chinese. See the [user guide](./docs/guide.zh-CN.md) (Simplified Chinese).

## Download and installation

Download the installer for your operating system and CPU from the [latest release](https://github.com/AceGain/md-kit/releases/latest). Choose EXE for Windows, DMG for macOS and AppImage, DEB or RPM for Linux. If you previously installed via MSI, switch manually to the Windows EXE to keep receiving updates. To build locally, follow the [development instructions](#local-development) and replace `pnpm tauri dev` with `pnpm tauri build`.

## CLI and AI integration

`mdkit-cli` edits sections, updates YAML properties and checks local links without launching the desktop app. Use `mdkit-cli app` to work with unsaved text or a selection in the running editor.

The same executable runs an MCP server with `mdkit-cli mcp`. See the [CLI and MCP guide](./apps/cli/README.md) and [MD Kit Skill](./skills/md-kit/SKILL.md) (Simplified Chinese).

## Local development

Install [Node.js](https://nodejs.org/) (LTS), [pnpm](https://pnpm.io/), [Rust](https://rustup.rs/) with 2024 edition support and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

```sh
git clone https://github.com/AceGain/md-kit.git
cd md-kit
pnpm install
pnpm tauri dev
```

Building just the CLI and MCP server requires only Rust. Run `cargo build --locked --release -p mdkit-cli` from the repository root. The binary is in `target/release/`.

Run `pnpm test` for the app tests and `pnpm test:cli` for the CLI and MCP tests.

## Contributing

MD Kit is maintained by [@AceGain](https://github.com/AceGain). See the [contributors](https://github.com/AceGain/md-kit/graphs/contributors) on GitHub.

- Ask questions in [GitHub Issues](https://github.com/AceGain/md-kit/issues) or [report a bug or suggest a feature](https://github.com/AceGain/md-kit/issues/new/choose).
- Read the [contributing guide](./.github/CONTRIBUTING.md) and [code of conduct](./.github/CODE_OF_CONDUCT.md) before opening a pull request. The [development guide](./docs/development.zh-CN.md) is available in Simplified Chinese.
- Follow the [security policy](./.github/SECURITY.md) to report vulnerabilities privately. See [Accessibility](./docs/ACCESSIBILITY.md) for keyboard controls and how to report a barrier.

## License

[GNU General Public License v3.0 only](./LICENSE) (`GPL-3.0-only`).
