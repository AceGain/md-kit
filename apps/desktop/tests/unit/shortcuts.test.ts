import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SHORTCUTS, SHORTCUT_IDS, loadShortcuts, readShortcut,
  shortcutError, shortcutOwner, withShortcut,
} from '../../src/lib/shortcuts.ts';

type Stroke = Parameters<typeof readShortcut>[0];

function stroke(key: string, patch: Partial<Stroke> = {}) {
  return readShortcut({
    key, code: '', ctrlKey: true, altKey: false, shiftKey: false,
    metaKey: false, isComposing: false, getModifierState: () => false,
    ...patch,
  });
}

test('each default resolves uniquely and Shift distinguishes adjacent commands', () => {
  for (const id of SHORTCUT_IDS) {
    assert.equal(shortcutOwner(DEFAULT_SHORTCUTS, DEFAULT_SHORTCUTS[id]), id);
    assert.equal(shortcutError(DEFAULT_SHORTCUTS, id, DEFAULT_SHORTCUTS[id]), '');
  }
  for (const [key, plain, shifted] of [['s', 'save', 'saveAs'], ['o', 'openFile', 'openFolder']]) {
    assert.equal(shortcutOwner(DEFAULT_SHORTCUTS, stroke(key)!), plain);
    assert.equal(shortcutOwner(DEFAULT_SHORTCUTS, stroke(key.toUpperCase(), { shiftKey: true })!), shifted);
  }
  assert.equal(shortcutOwner(DEFAULT_SHORTCUTS, 'Ctrl+Shift+K'), undefined);
});

test('recording keeps a consistent spelling for shifted punctuation, digits and function keys', () => {
  assert.equal(stroke('?', { code: 'Slash', shiftKey: true }), 'Ctrl+Shift+/');
  assert.equal(stroke('<', { code: 'Comma', shiftKey: true }), 'Ctrl+Shift+,');
  assert.equal(stroke('!', { code: 'Digit1', shiftKey: true }), 'Ctrl+Shift+1');
  assert.equal(stroke('F8', { ctrlKey: false }), 'F8');
  assert.equal(stroke('m', { ctrlKey: false, altKey: true }), 'Alt+M');
  assert.equal(stroke('k', { ctrlKey: false, metaKey: true }), 'Cmd+K');
});

test('Ctrl+Tab cycles documents without taking over focus traversal or Alt+Tab', () => {
  assert.equal(shortcutOwner(DEFAULT_SHORTCUTS, stroke('Tab')!), 'recentTab');
  assert.equal(shortcutOwner(DEFAULT_SHORTCUTS, stroke('Tab', { shiftKey: true })!), 'reverseRecentTab');
  assert.equal(stroke('Tab', { ctrlKey: false, shiftKey: true }), null);
  assert.equal(stroke('Tab', { ctrlKey: false, altKey: true }), null);
});

test('typing, modifier-only, IME and AltGraph events never trigger shortcuts', () => {
  assert.equal(stroke('s', { ctrlKey: false }), null);
  assert.equal(stroke('S', { ctrlKey: false, shiftKey: true }), null);
  assert.equal(stroke('Control'), null);
  assert.equal(stroke('s', { isComposing: true }), null);
  assert.equal(stroke('s', { altKey: true, getModifierState: (key) => key === 'AltGraph' }), null);
});

test('conflicts identify their owner and protect clipboard and editing commands', () => {
  assert.match(shortcutError(DEFAULT_SHORTCUTS, 'palette', 'Ctrl+Shift+S'), /另存为/);
  for (const keys of ['Ctrl+Z', 'Ctrl+C', 'Cmd+V', 'Ctrl+Shift+Z', 'Alt+F4']) {
    assert.ok(shortcutError(DEFAULT_SHORTCUTS, 'save', keys));
  }
  assert.equal(shortcutError(DEFAULT_SHORTCUTS, 'save', ''), '');
  assert.equal(shortcutError(DEFAULT_SHORTCUTS, 'save', 'Ctrl+Alt+S'), '');
});

test('palette alias follows the default and cannot silently shadow a custom binding', () => {
  assert.equal(shortcutOwner(DEFAULT_SHORTCUTS, 'Cmd+K'), 'palette');
  assert.match(shortcutError(DEFAULT_SHORTCUTS, 'close', 'Cmd+K'), /命令面板/);
  const custom = loadShortcuts({ palette: 'Ctrl+Shift+U', close: 'Cmd+K' });
  assert.equal(shortcutOwner(custom, 'Cmd+K'), 'close');
  assert.equal(shortcutOwner(custom, 'Ctrl+K'), undefined);
  assert.match(shortcutError(custom, 'palette', 'Ctrl+K'), /关闭当前标签页/);
});

test('reload preserves cleared and swapped shortcuts and accepts older preferences', () => {
  const custom = { ...DEFAULT_SHORTCUTS, save: 'Ctrl+Shift+S', saveAs: 'Ctrl+S', new: '' };
  assert.deepEqual(loadShortcuts(JSON.parse(JSON.stringify(custom))), custom);
  assert.equal(shortcutOwner(custom, ''), undefined);
  assert.equal(withShortcut('新建', custom.new), '新建');
  assert.equal(withShortcut('保存', custom.save), '保存 (Ctrl+Shift+S)');
  assert.deepEqual(loadShortcuts(undefined), DEFAULT_SHORTCUTS);
  assert.deepEqual(loadShortcuts({ new: 'X', close: 123 }), DEFAULT_SHORTCUTS);
  assert.deepEqual(loadShortcuts({ close: 'Ctrl+S' }), DEFAULT_SHORTCUTS);
});
