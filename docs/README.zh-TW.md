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
  <a href="../README.md">English</a> · <a href="./README.zh-CN.md">简体中文</a> · <strong>繁體中文</strong>
</p>

**MD Kit** 是一款桌面版 Markdown 編輯器，適合整理本機筆記和撰寫專案文件。直接開啟檔案或整個資料夾，無須匯入。你可以在所見即所得模式下寫作、編輯 Markdown 原始碼，或使用分割檢視並排對照兩者。

## 介面預覽

![MD Kit 分割檢視，左側是 Markdown 原始碼，右側是 Mermaid 流程圖、工作清單和表格](./images/editor-zh-TW.png)

## 核心特色

- **雙向編輯** — 在預覽中調整表格，或在原始碼中修改圖表。分割檢視中的兩側會即時更新，支援同步捲動。
- **技術寫作** — 支援 GFM 表格和工作清單、程式碼語法醒目提示、Mermaid 圖表及 KaTeX 數學公式。
- **工作區搜尋** — 跨檔案全文搜尋，涵蓋已開啟分頁中尚未儲存的變更。文件內可透過大綱跳至指定章節。
- **文件屬性與圖片** — 透過表單或原始碼編輯 YAML 文件屬性。貼上的圖片會隨文件儲存在本機，內文以相對路徑引用。
- **檔案衝突處理** — 當外部變更與本機編輯發生衝突時，MD Kit 會保留草稿並暫停自動儲存，直到衝突解決。

介面支援繁體中文、簡體中文和英文。更多用法請參閱[使用指南](./guide.zh-CN.md)（簡體中文）。

## 下載與安裝

在 [GitHub 最新版本](https://github.com/AceGain/md-kit/releases/latest) 中選擇符合系統和處理器的安裝程式。Windows 下載 EXE，macOS 下載 DMG，Linux 可選擇 AppImage、DEB 或 RPM。先前使用 MSI 安裝的使用者，請手動切換到 Windows EXE，以繼續接收更新。如需自行建置，請依照[本機開發](#本機開發)的步驟，將最後一行指令改為 `pnpm tauri build`。

## 命令列與 AI 整合

`mdkit-cli` 可直接依章節編輯文件、更新 YAML 屬性和檢查本機連結。透過 `mdkit-cli app` 還能連線至執行中的編輯器，處理尚未儲存的內容或目前的選取範圍。

執行 `mdkit-cli mcp` 即可用同一個執行檔啟動 MCP 伺服器。設定範例請參閱 [CLI 與 MCP 指南](../apps/cli/README.md)和 [MD Kit Skill](../skills/md-kit/SKILL.md)（簡體中文）。

## 本機開發

安裝 [Node.js](https://nodejs.org/)（LTS）、[pnpm](https://pnpm.io/)、支援 2024 Edition 的 [Rust 工具鏈](https://rustup.rs/) 和對應平台的 [Tauri 2 建置相依套件](https://v2.tauri.app/start/prerequisites/)。

```sh
git clone https://github.com/AceGain/md-kit.git
cd md-kit
pnpm install
pnpm tauri dev
```

單獨建置 CLI 和 MCP 伺服器只需 Rust。在專案根目錄執行 `cargo build --locked --release -p mdkit-cli`，執行檔位於 `target/release/`。

執行 `pnpm test` 測試應用程式，執行 `pnpm test:cli` 測試 CLI 和 MCP。

## 參與貢獻

MD Kit 由 [@AceGain](https://github.com/AceGain) 維護。可在 GitHub 查看[貢獻者名單](https://github.com/AceGain/md-kit/graphs/contributors)。

- 在 [GitHub Issues](https://github.com/AceGain/md-kit/issues) 提問，或透過[議題表單](https://github.com/AceGain/md-kit/issues/new/choose)回報問題、建議新功能。
- 提交 Pull Request 前請閱讀[貢獻指南](../.github/CONTRIBUTING.md)和[社群行為準則](../.github/CODE_OF_CONDUCT.md)。環境設定與測試方式請參閱[開發指南](./development.zh-CN.md)（簡體中文）。
- 疑似漏洞請依照[安全政策](../.github/SECURITY.md)私下通報。鍵盤操作和無障礙問題回報方式請參閱[無障礙說明](./ACCESSIBILITY.md)。

## 授權條款

[GNU 通用公共授權條款第 3 版](../LICENSE)（`GPL-3.0-only`）。
