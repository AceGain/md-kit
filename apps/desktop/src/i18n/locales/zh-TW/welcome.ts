export const WELCOME_MARKDOWN = `---
title: 歡迎使用 MD Kit
author: AceGain
date: 2026-12-11
tags:
  - Markdown
  - Milkdown
  - Tauri
  - Astryx
status: draft
---

# 歡迎使用 MD Kit

**MD Kit** 是一款使用 **Tauri v2 + React + Meta Astryx + Milkdown** 打造的桌面 Markdown 編輯器。你可以隨時在預覽和原始碼之間切換，並使用內建的 GFM、LaTeX 公式、Mermaid 圖表、YAML Frontmatter、程式碼語法上色與本機圖片管理。

## 核心功能一覽

- [x] **YAML Frontmatter**：點選正文上方的屬性行進行編輯，或從命令面板開啟「文件屬性」
- [x] **GFM 表格與工作清單**：可直接新增或刪除列與欄，也能勾選已完成的工作
- [x] **LaTeX 數學公式**：支援行內公式 $E = mc^2$ 與獨立公式塊
- [x] **Mermaid 圖表**：程式碼區塊指定 \`mermaid\` 即可預覽架構圖與流程圖
- [x] **本機圖片解析**：自動解析相對路徑圖片，貼上或上傳圖片時自動儲存到 \`./assets/\`
- [ ] **開啟工作區資料夾**：點選左側「資料夾」瀏覽本機文件目錄並支援全文搜尋

## GFM 表格示例

| 模組 | 技術選型 | 核心職責 |
| :--- | :--- | :--- |
| 桌面容器 | Tauri v2 (Rust) | 檔案系統讀寫、全文檢索、本機資源協議 |
| 介面元件 | Meta Astryx | Neutral 主題、AppShell、導覽列、大綱與設定 |
| 編輯器核心 | Milkdown Crepe | 所見即所得 Markdown 編輯、GFM、公式、圖表 |
| 原始碼模式 | CodeMirror 6 | 純文字編輯與 Markdown 語法上色 |

## LaTeX 數學公式

愛因斯坦質能方程 $E = mc^2$ 與尤拉恆等式 $e^{i\\pi} + 1 = 0$ 可直接行內排版，複雜公式支援塊級渲染：

$$
\\int_{-\\infty}^{\\infty} e^{-x^2} \\, dx = \\sqrt{\\pi}
$$

## Mermaid 架構圖

\`\`\`mermaid
flowchart LR
  A["本機 .md 檔案"] --> B["Frontmatter 解析"]
  B --> C["文件屬性對話框"]
  B --> D["Milkdown WYSIWYG"]
  D <--> E["CodeMirror 原始碼模式"]
  D --> F["右側大綱 TOC"]
\`\`\`

## 程式碼區塊醒目提示

\`\`\`typescript
import { parseFrontmatter, serializeFrontmatter } from './lib/frontmatter';

export function updateDocumentTag(raw: string, tag: string): string {
  const { data, body } = parseFrontmatter(raw);
  const tags = Array.isArray(data.tags) ? data.tags : [];
  return serializeFrontmatter({ ...data, tags: [...tags, tag] }, body);
}
\`\`\`

## 快速入門

1. 使用 \`Ctrl + K\` 開啟命令面板，快速搜尋命令或切換文件。
2. 使用 \`Ctrl + S\` 儲存目前文件，\`Ctrl + N\` 新建文件，\`Ctrl + O\` 開啟本機檔案。
3. 點選頂部工具列的 **原始碼 / 預覽** 按鈕，隨時在所見即所得與純文字原始碼之間切換。
4. 在空白行輸入 \`/\` 喚出斜槓命令選單，快速插入標題、表格、程式碼區塊、公式或圖片。
`;
