export const WELCOME_MARKDOWN = `---
title: Welcome to MD Kit
author: AceGain
date: 2026-12-11
tags:
  - Markdown
  - Milkdown
  - Tauri
  - Astryx
status: draft
---

# Welcome to MD Kit

**MD Kit** is a desktop Markdown viewer and editor built with **Tauri v2, React, Meta Astryx and Milkdown**. Switch between visual and source editing as you write. Try the examples below to explore tables, math, diagrams and more.

## Features

- [x] **YAML front matter** — Edit a property above the document or open “Document properties” from the command palette.
- [x] **GFM tables and tasks** — Add or delete rows and columns, or check an item off the list.
- [x] **LaTeX math** — Write inline equations like $E = mc^2$ or use a separate math block.
- [x] **Mermaid diagrams** — Set the code block language to \`mermaid\` for a live preview.
- [x] **Local images** — Use relative paths. Pasted and uploaded images are saved in \`./assets/\` by default.
- [ ] **Open a workspace folder** — Browse local documents and search their contents from the sidebar.

## GFM table example

| Component | Technology | Function |
| :--- | :--- | :--- |
| Desktop | Tauri v2 (Rust) | File access, search and local assets |
| Interface | Meta Astryx | Neutral theme, navigation, outline and settings |
| Visual editor | Milkdown Crepe | Markdown, GFM, math and diagrams |
| Source editor | CodeMirror 6 | Plain text editing with syntax highlighting |

## LaTeX math

Write $E = mc^2$ and $e^{i\\pi} + 1 = 0$ inline, or display an equation on its own:

$$
\\int_{-\\infty}^{\\infty} e^{-x^2} \\, dx = \\sqrt{\\pi}
$$

## Mermaid diagram

\`\`\`mermaid
flowchart LR
  A["Local .md file"] --> B["Parse front matter"]
  B --> C["Document properties"]
  B --> D["Milkdown WYSIWYG"]
  D <--> E["CodeMirror source"]
  D --> F["Outline"]
\`\`\`

## Syntax highlighting

\`\`\`typescript
import { parseFrontmatter, serializeFrontmatter } from './lib/frontmatter';

export function updateDocumentTag(raw: string, tag: string): string {
  const { data, body } = parseFrontmatter(raw);
  const tags = Array.isArray(data.tags) ? data.tags : [];
  return serializeFrontmatter({ ...data, tags: [...tags, tag] }, body);
}
\`\`\`

## Quick start

1. Press \`Ctrl + K\` to search for commands or switch documents.
2. Use \`Ctrl + S\` to save, \`Ctrl + N\` to create a document and \`Ctrl + O\` to open a file.
3. Choose **Source** or **Preview** in the toolbar to switch editing modes.
4. Type \`/\` on an empty line to insert a heading, table, code block, equation or image.
`;
