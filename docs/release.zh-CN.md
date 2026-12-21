# MD Kit 桌面版发布

在 [Desktop release](https://github.com/AceGain/md-kit/actions/workflows/release.yml) 选择 **Run workflow** 和分支 `main`。本流程不会因推送或合并代码自动发布。先用 `rehearse` 演练，确定要公开新版本时才选 `publish`。

| 输入 | 演练 `rehearse`（默认） | 正式 `publish` |
| --- | --- | --- |
| `version` | 可留空，使用源码版本 | 必填，格式如 `1.0.1`，不带 `v` |
| `notes` | 可留空 | 必填，简体中文更新内容，同时写入客户端的 `latest.json` |
| `notes_en` | 可留空 | 必填，英文更新内容，显示在发布页的 What's New 下 |
| `notes_zh_tw` | 可留空 | 必填，繁体中文更新内容 |
| 密钥 | 每次生成临时密钥，签名不能用于真实客户端 | 经审批后使用 `production` 的更新密钥 |
| 结果 | 检查、构建、临时签名和验签，跳过发布 | 创建草稿，校验后自动发布为 Latest，再验证公开下载 |

三种语言分别填写本版本的变化。可以使用 Markdown 列表。工作流自动生成共用下载表、安装说明和文档链接，简繁中文各自折叠显示。无需重复填写标题、下载链接或折叠标签。演练时留空的语言会显示预览占位文字，正式发布缺少任何一份说明都会在构建前停止。

## 正式发布步骤

1. 同步更新 `package.json`、`apps/desktop/src-tauri/tauri.conf.json`、`apps/desktop/src-tauri/Cargo.toml` 中的应用版本。在仓库根目录执行 `cargo test -p md-kit` 同步 `Cargo.lock`，再执行 `pnpm test`。将版本和锁文件一起合入 `main`。新版本须高于历史正式版，不能已有同名标签、草稿或 Release。不要提前打标签。
2. 使用 `AceGain` 账号在上方页面发起 `publish`。也可以在 Windows 使用下面的命令，按提示输入真实版本和说明。

```powershell
$version = Read-Host '已合入 main 的版本号，不带 v'
$notes = Read-Host '简体中文更新内容（也用于客户端）'
$english = Read-Host '英文更新内容'
$traditional = Read-Host '繁体中文更新内容'
mise.exe exec -- gh workflow run release.yml --repo AceGain/md-kit --ref main -f mode=publish -f "version=$version" -f "notes=$notes" -f "notes_en=$english" -f "notes_zh_tw=$traditional"
```

3. 等待测试与六个构建任务完成。若启用了平台证书，先在 **Review deployments** 中核对提交并批准 `platform-signing`。构建工作流会同时编译桌面程序和对应架构的 `mdkit-cli`，执行 CLI 冒烟测试和 Astryx 检查。
4. 在运行摘要中核对发布页预览、提交、12 个候选文件的 SHA-256、`candidate-<尝试次数>` 附件和测试结果。检查本次变更中的工作流、签名脚本、依赖锁文件和更新公钥。确认后由 `AceGain` 在 **Review deployments** 中选择 `production` 并批准。**这一次批准会授权签名及后续自动公开发布。** 如有疑问请拒绝。若等待期间 `main` 发生变化，请从最新提交重新发起。
5. `sign` 为 10 个更新包签名，使用项目的 [Rust 验签及清单工具](../apps/desktop/src-tauri/examples/updater_manifest.rs) 核对公钥、包内容和签名中的版本。`publish` 单独获取仓库写权限，比对校验值，上传草稿，重新下载所有附件核验后公开发布。最后确认 [Latest](https://github.com/AceGain/md-kit/releases/latest) 和[客户端更新清单](https://github.com/AceGain/md-kit/releases/latest/download/latest.json)，用已安装的旧版本测试更新、重启和 CLI。

## 产物和更新方式

| 系统 | 原生架构 | 每种架构的安装包 | Tauri 更新 |
| --- | --- | --- | --- |
| Windows | x64、ARM64 | 多语言 EXE（NSIS） | `windows-<arch>-nsis` |
| macOS | Intel、Apple Silicon | DMG | `darwin-<arch>` 使用 `.app.tar.gz` |
| Linux | x64、ARM64 | AppImage、DEB、RPM | `linux-<arch>` 使用 AppImage，`linux-<arch>-deb` 和 `linux-<arch>-rpm` 使用对应的安装包 |

Windows 每个架构只发布一个 EXE，内含英文、简体中文和繁体中文。更新清单使用 `-nsis` 后缀，避免 MSI 客户端匹配到 EXE。旧 MSI 用户需手动切换到 EXE，之后可继续自动更新。

清单中 `<arch>` 为 `x86_64` 或 `aarch64`。正式版本共 24 个附件，包含 10 个安装包、2 个 macOS 更新压缩包、10 个更新签名、`latest.json` 和 `SHA256SUMS`。GitHub 自动提供的源码压缩包不计入。文件名规则见 [layout.mjs](../scripts/release/layout.mjs)。在 Actions 中保存的构建附件保留 7 天。**演练生成的清单和签名仅用于测试，不要手动上传到 Release。**

## 维护审批与凭据

通过仓库 [Environments](https://github.com/AceGain/md-kit/settings/environments) 管理。`production` 和 `platform-signing` 只允许分支 `main`，仅 `AceGain` 可审批，允许本人审批，关闭管理员绕过。`packaging` 和 `rehearsal` 不存放任何密钥。正式流程校验原始发起人账号 ID 与重跑人账号名。迁移仓库或更换账号时需同步审查发布脚本、工作流、客户端更新地址、清单仓库和审批规则。

| 位置 | 配置 |
| --- | --- |
| `production` 环境 Secret | `TAURI_SIGNING_PRIVATE_KEY` 保存现有 Tauri 私钥的文件内容。仅有口令时设置 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。保留离线加密备份。 |
| `platform-signing` 环境 Secrets，Windows 可选 | `WINDOWS_PFX_BASE64`、`WINDOWS_PFX_PASSWORD`。需要可导出的代码签名证书，启用后对 CLI、桌面程序和 EXE 进行 Authenticode 签名并检查时间戳。 |
| `platform-signing` 环境 Secrets，macOS 可选 | `APPLE_CERTIFICATE`（Developer ID Application 的 Base64 P12）、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_SIGNING_IDENTITY`、`APPLE_ID`、`APPLE_PASSWORD`（应用专用密码）、`APPLE_TEAM_ID`。启用后签名并检查公证票据。 |
| Actions **仓库变量** | 对应证书准备好后设置 `WINDOWS_SIGN=true` 或 `MAC_SIGN=true`。默认关闭。开启后缺失凭据会阻止对应构建，不会自动降级。 |

Tauri 更新签名始终必需。它不提供 Windows 发布者身份或 Apple 公证。未启用平台证书时，系统可能警告或阻止运行。正式发布说明会标注签名状态。参考 [Tauri 更新签名](https://v2.tauri.app/plugin/updater/)、[Windows 签名](https://v2.tauri.app/distribute/sign/windows/)和 [Apple 签名与公证](https://v2.tauri.app/distribute/sign/macos/)。

**权限边界**　环境审批只保护引用该环境的任务。获批代码可以使用环境密钥。仓库管理员能修改保护规则，有写权限的用户也可能通过其他途径直接创建 Release。新增协作者时请复查这些权限。不要批准不可信提交，不要把私钥写到仓库级 Secret、变量或运行参数。

## 故障处理

- **构建或测试失败**　查看失败的目标和步骤。若代码未变且仅网络中断，可重跑失败任务。修复代码、附件过期或切换提交后请重新发起完整运行。
- **签名或校验失败**　检查环境、密钥与公钥配对、版本、产物完整性。不要覆盖既有客户端公钥。若已创建草稿，先检查目标提交和附件，确认无误后再处理该草稿，工作流不会覆盖它。
- **发布后的下载校验失败**　先查看 Releases 的实际状态，确认标签、Latest 和公开 URL。可用 `gh release download v<版本> --dir <新目录>` 下载，在新目录用 `sha256sum -c SHA256SUMS` 核验。已公开的文件有误时发布更高版本修复，不移动旧标签。
