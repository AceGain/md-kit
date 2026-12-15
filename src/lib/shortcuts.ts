export const SHORTCUT_LABELS = {
  palette: '命令面板',
  new: '新建 Markdown 文档',
  openFile: '打开本地文件',
  openFolder: '打开工作区文件夹',
  save: '保存当前文档',
  saveAs: '另存为',
  close: '关闭当前标签页',
  recentTab: '按最近使用顺序切换标签页',
  reverseRecentTab: '反向切换最近使用的标签页',
  cycleView: '切换预览、分屏和源码',
  search: '工作区全文搜索',
  settings: '打开或关闭设置',
  properties: '文档属性',
  bold: '加粗',
  italic: '斜体',
  strikethrough: '删除线',
};

export type ShortcutId = keyof typeof SHORTCUT_LABELS;
export type Shortcuts = Record<ShortcutId, string>;
export const SHORTCUT_IDS = Object.keys(SHORTCUT_LABELS) as ShortcutId[];

export const DEFAULT_SHORTCUTS: Shortcuts = {
  palette: 'Ctrl+K',
  new: 'Ctrl+N',
  openFile: 'Ctrl+O',
  openFolder: 'Ctrl+Shift+O',
  save: 'Ctrl+S',
  saveAs: 'Ctrl+Shift+S',
  close: 'Ctrl+W',
  recentTab: 'Ctrl+Tab',
  reverseRecentTab: 'Ctrl+Shift+Tab',
  cycleView: 'Ctrl+/',
  search: 'Ctrl+Shift+F',
  settings: 'Ctrl+,',
  properties: 'Ctrl+;',
  bold: 'Ctrl+B',
  italic: 'Ctrl+I',
  strikethrough: 'Ctrl+Shift+X',
};

const reserved = new Set([
  'Ctrl+A', 'Ctrl+C', 'Ctrl+X', 'Ctrl+V', 'Ctrl+Shift+V',
  'Ctrl+Z', 'Ctrl+Y', 'Ctrl+Shift+Z', 'Ctrl+U',
  'Alt+F4', 'Ctrl+Alt+Delete',
]);

const punctuation: Record<string, string> = {
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'",
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '\x60',
};
const functionKey = /^F(?:[1-9]|1[0-2])$/;
const namedKeys = new Set([
  'Space', 'Enter', 'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ...Object.values(punctuation),
]);

function validKeys(keys: unknown): keys is string {
  if (typeof keys !== 'string') return false;
  if (!keys) return true;
  const match = /^(Ctrl\+|Cmd\+)?(Alt\+)?(Shift\+)?([^+]+)$/.exec(keys);
  if (!match) return false;
  const base = match[4];
  if (base === 'Tab') return match[1] === 'Ctrl+' && !match[2];
  return functionKey.test(base) || (Boolean(match[1] || match[2])
    && (/^[A-Z0-9]$/.test(base) || namedKeys.has(base)));
}

type KeyStroke = Pick<KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'getModifierState'
>;

// Recording and dispatch use the same spelling, including shifted digits and punctuation.
export function readShortcut(event: KeyStroke): string | null {
  if (event.isComposing || event.getModifierState('AltGraph') || (event.ctrlKey && event.metaKey)) return null;
  const { code, key } = event;
  if (!event.ctrlKey && !event.metaKey && !event.altKey && !functionKey.test(key)) return null;
  let base = key;
  if (/^Digit\d$/.test(code)) base = code.slice(-1);
  else if (punctuation[code]) base = punctuation[code];
  else if (key === ' ') base = 'Space';
  else if (/^[a-z0-9]$/i.test(key)) base = key.toUpperCase();
  else if (/^Key[A-Z]$/.test(code)) base = code.slice(-1);

  const keys = [
    event.ctrlKey && 'Ctrl', event.metaKey && 'Cmd', event.altKey && 'Alt',
    event.shiftKey && 'Shift', base,
  ].filter(Boolean).join('+');
  return validKeys(keys) ? keys : null;
}

export function shortcutOwner(shortcuts: Shortcuts, keys: string) {
  if (!keys) return undefined;
  // Keep the original Command+K alias only while the palette uses its default.
  if (keys === 'Cmd+K' && shortcuts.palette === DEFAULT_SHORTCUTS.palette) return 'palette';
  return SHORTCUT_IDS.find((id) => shortcuts[id] === keys);
}

export function shortcutError(shortcuts: Shortcuts, id: ShortcutId, keys: string) {
  if (!keys) return '';
  if (reserved.has(keys.replace(/^Cmd\+/, 'Ctrl+'))) return '该组合键已由系统或编辑器使用，请换一组。';
  const owner = id === 'palette' && keys === DEFAULT_SHORTCUTS.palette
    ? SHORTCUT_IDS.find((other) => other !== id && ['Ctrl+K', 'Cmd+K'].includes(shortcuts[other]))
    : shortcutOwner(shortcuts, keys);
  if (owner && owner !== id) return `已被「${SHORTCUT_LABELS[owner]}」占用，请换一组。`;
  return '';
}

export function loadShortcuts(stored: unknown): Shortcuts {
  if (!stored || typeof stored !== 'object') return DEFAULT_SHORTCUTS;
  const result = { ...DEFAULT_SHORTCUTS };
  for (const id of SHORTCUT_IDS) {
    const keys = (stored as Partial<Shortcuts>)[id];
    if (validKeys(keys)) result[id] = keys;
  }
  // Do not take a user's existing binding when a new command gets a default.
  for (const id of ['properties', 'strikethrough'] as const) {
    if (!(id in stored) && Object.values(stored).includes(result[id])) result[id] = '';
  }
  // Check the complete map so swapped bindings survive a reload.
  return SHORTCUT_IDS.some((id) => shortcutError(result, id, result[id]))
    ? DEFAULT_SHORTCUTS : result;
}

export function withShortcut(label: string, keys: string) {
  return keys ? label + ' (' + keys + ')' : label;
}
