# MD Kit security policy

## Report a vulnerability

Keep the details private. Do not post a reproducer, a patch or sensitive logs in a public issue or pull request.

1. Open [Security advisories](https://github.com/AceGain/md-kit/security/advisories). If **Report a vulnerability** is available, use it to contact the maintainer privately.
2. If the button is unavailable, [request a private contact](https://github.com/AceGain/md-kit/issues/new?title=Request%20for%20a%20private%20contact). The issue is public. Ask only how to reach the maintainer privately and wait for a private channel before sharing details.

In the private report, include the MD Kit version or commit, operating system, affected component, expected behavior, observed impact and minimal steps using fictional data. For MCP, list the permission flags in use. For document rendering, specify the editor view.

Remove personal paths, document contents and credentials. Never attach `~/.mdkit/desktop.json`, signing keys or a real workspace.

## Versions and scope

Reports are welcome for the current `main` branch and the latest stable [release](https://github.com/AceGain/md-kit/releases) when available. If you saw the problem in an older build, include its version. You do not need to reproduce a potentially destructive issue on your own files.

This includes the desktop editor, Markdown preview, local file access, CLI, MCP tools, desktop connection and updater. A bug that crosses a permission boundary or exposes another document belongs here.

## 中文 · 安全策略

疑似漏洞请私下报告。请勿在公开议题或拉取请求中发布复现材料、修复补丁或敏感日志。

1. 打开[安全公告](https://github.com/AceGain/md-kit/security/advisories)。如果有 **Report a vulnerability** 按钮，请通过该入口私下报告。
2. 如果没有该按钮，请[询问私密联系方式](https://github.com/AceGain/md-kit/issues/new?title=Request%20for%20a%20private%20contact)。该议题是公开的，请只询问如何私下联系维护者，获得私密渠道后再发送详情。

请在私密报告中说明版本号或提交、操作系统、受影响的功能、预期行为、实际影响和使用虚构数据的最小复现步骤。涉及 MCP 时请注明授权参数，涉及渲染时请注明编辑视图。请移除个人路径、文档原文和凭据，切勿附上 `~/.mdkit/desktop.json`、签名私钥或真实工作区。

欢迎报告当前 `main` 分支和最新稳定版（如已发布）的问题。旧版本发现的问题请注明版本，无需用真实文件重现可能导致数据损失的操作。报告范围包括桌面编辑器、Markdown 预览、本地文件访问、CLI、MCP、桌面通信及自动更新。
