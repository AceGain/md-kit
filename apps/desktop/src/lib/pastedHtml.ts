import { editorViewOptionsCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';

function replaceTableWithText(table: HTMLTableElement) {
  const pre = table.ownerDocument.createElement('pre');
  pre.textContent = Array.from(table.rows, row =>
    Array.from(row.cells, cell => cell.textContent).join('\t')).join('\n');
  table.replaceWith(pre);
}

// GFM has no row/column spans. Keep a merged cell's content at its
// top left, and reserve every covered position so later cells don't shift.
function expandTable(table: HTMLTableElement) {
  const rows = Array.from(table.rows);
  const occupiedUntil: number[] = [];
  const grid: (HTMLTableCellElement | undefined)[][] = [];
  let width = 0;
  for (const [i, row] of rows.entries()) {
    // Row spans, including rowspan="0", end at the row group boundary.
    if (i && rows[i - 1].parentNode !== row.parentNode) occupiedUntil.length = 0;
    const cells: HTMLTableCellElement[] = [];
    for (const cell of row.cells) {
      while (occupiedUntil[cells.length] > i) cells.length++;
      const end = cells.length + cell.colSpan;
      // Bound the expansion of untrusted clipboard markup.
      if (end * rows.length > 100_000) {
        replaceTableWithText(table);
        return;
      }
      for (let col = cells.length; col < end; col++) {
        occupiedUntil[col] = cell.rowSpan ? i + cell.rowSpan : rows.length;
      }
      cells.push(cell);
      cells.length = end;
      width = Math.max(width, end);
    }
    grid.push(cells);
  }
  for (const [i, row] of rows.entries()) {
    const fragment = table.ownerDocument.createDocumentFragment();
    for (let j = 0; j < width; j++) {
      const cell = grid[i][j] ?? table.ownerDocument.createElement(i ? 'td' : 'th');
      cell.removeAttribute('colspan');
      cell.removeAttribute('rowspan');
      fragment.append(cell);
    }
    row.replaceChildren(fragment);
  }
}

export function configurePastedHtml(ctx: Ctx, tables = true) {
  ctx.update(editorViewOptionsCtx, previous => ({
    ...previous,
    transformPastedHTML(html, view) {
      const input = previous.transformPastedHTML?.(html, view) ?? html;
      if (!/<(?:s|strike)\b|\b(?:colspan|rowspan)\s*=/i.test(input) &&
          (tables || !/<table\b/i.test(input))) return input;
      const template = document.createElement('template');
      template.innerHTML = input;
      const root = template.content;
      for (const mark of root.querySelectorAll('s, strike')) {
        const del = root.ownerDocument.createElement('del');
        while (mark.firstChild) del.append(mark.firstChild);
        mark.replaceWith(del);
      }
      for (const table of root.querySelectorAll('table')) {
        if (!tables) replaceTableWithText(table);
        else if (table.querySelector('[colspan], [rowspan]')) expandTable(table);
      }
      return template.innerHTML;
    },
  }));
}
