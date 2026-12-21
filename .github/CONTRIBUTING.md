# Contributing to MD Kit

Bug reports, translations, documentation and code changes are welcome. Write in English, 简体中文 or 繁體中文. Please follow the [code of conduct](./CODE_OF_CONDUCT.md).

## Before opening an issue

- Search [existing issues](https://github.com/AceGain/md-kit/issues). If you can reproduce a reported problem, add your version and steps to that thread.
- Use the [issue forms](https://github.com/AceGain/md-kit/issues/new/choose) for bugs and feature requests. For an editor bug, include a small, fictional Markdown sample and the view you used. For keyboard or screen reader issues, see [Accessibility](../docs/ACCESSIBILITY.md).
- Follow the [security policy](./SECURITY.md) for suspected vulnerabilities. Never post private documents, credentials or `~/.mdkit/desktop.json`.

## Make a change

1. Fork the repository and create a branch from the latest `main`. For a large change, discuss the intended behavior in an issue first.
2. Check the [prerequisites](../README.md#local-development). For the desktop app, run `pnpm install --frozen-lockfile` and `pnpm tauri dev` in your clone. For the standalone CLI, you only need Rust and `cargo build --locked -p mdkit-cli`.
3. Keep the change focused. Add a regression test for a fix when possible. For new UI text, update [all three locales](../apps/desktop/src/i18n/locales).
4. Use [Conventional Commits](https://www.conventionalcommits.org/), for example `fix(editor): preserve the selection after undo`. Open a pull request against `main` and explain what changed, how you verified it and any checks you skipped.

## Choose checks for your change

| Area | Checks from the repository root |
| --- | --- |
| Documentation | Preview the Markdown, check links and try any changed instructions. |
| Desktop UI | Run `pnpm test`, `pnpm build` and `pnpm check:build`. Try the affected flow in `pnpm tauri dev`. |
| Translations or themes | Run `pnpm i18n:check` for translations and `pnpm test:contrast` for visual changes. |
| CLI, MCP or shared document logic | Run `pnpm test:cli`. For Rust-only checks, run `cargo test --locked -p mdkit-core -p mdkit-protocol -p mdkit-cli`. |
| Rust desktop integration | Run `cargo test --locked -p md-kit` and exercise the affected feature on the target OS. |

Use a temporary folder with sample files for tests that edit or delete documents. The [development guide](../docs/development.zh-CN.md) covers browser tests and platform setup in Simplified Chinese.

## 中文 · 参与贡献

欢迎用简体中文、繁體中文或英文参与。请遵守[社区行为准则](./CODE_OF_CONDUCT.md)。提交前先[搜索已有议题](https://github.com/AceGain/md-kit/issues)，再选择[问题或功能表单](https://github.com/AceGain/md-kit/issues/new/choose)。疑似漏洞请按[安全策略](./SECURITY.md)私下报告。

1. Fork 仓库，克隆自己的副本，从最新的 `main` 创建分支，例如 `git switch -c fix/editor-selection`。大改动建议先开议题讨论。
2. 按[开发指南](../docs/development.zh-CN.md)准备环境。修复问题时尽量补上回归测试，新增界面文案时同步更新三种语言。
3. 根据上表选择检查项，使用临时目录和示例文件验证写入操作。
4. 按 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/) 规范提交，向 `main` 发起拉取请求，说明改动原因、验证结果和未执行的检查。
