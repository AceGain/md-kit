import assert from 'node:assert/strict';
import { test } from 'node:test';
import { neutralTheme, mdkitGithubDefaultTheme, mdkitSolarizedDefaultTheme } from '../../src/themes/neutral/mdkit.js';
import { contrast } from '../browser/contrast.mjs';

const syntax = ['keyword', 'string', 'comment', 'number', 'function', 'type', 'variable',
  'operator', 'constant', 'tag', 'attribute', 'property', 'punctuation'];

for (const theme of [neutralTheme, mdkitGithubDefaultTheme, mdkitSolarizedDefaultTheme]) {
  for (const mode of ['light', 'dark']) checkTheme(theme, mode);
}

function checkTheme(theme, mode) {
  function color(role) {
    const value = theme.tokens['--color-' + role];
    const pair = value?.match(/^light-dark\(#([\da-f]{6}),\s*#([\da-f]{6})\)$/i);
    assert.ok(pair, 'Expected opaque light and dark colors for ' + role);
    return pair[mode === 'light' ? 1 : 2].match(/../g).map(channel => parseInt(channel, 16));
  }
  function check(role, background, minimum) {
    const ratio = contrast(color(role), color(background));
    assert.ok(ratio >= minimum, `${role} / ${background}: ${ratio.toFixed(2)} < ${minimum}`);
  }
  test(theme.name + ' ' + mode + ' theme keeps text, icons and control boundaries distinguishable', () => {
    for (const surface of ['background-surface', 'background-muted', 'background-popover']) {
      check('text-primary', surface, 7);
      check('text-secondary', surface, 4.5);
      check('icon-secondary', surface, 3);
      check('border-control', surface, 3);
      check('accent', surface, 3);
      check('text-info', surface, 3);
    }
    check('on-accent', 'accent', 4.5);
  });

  // Other families use separate syntax palettes, exercised in themes.browser.mjs.
  if (theme !== neutralTheme) return;
  test(mode + ' syntax roles stay readable in the document and fenced code', () => {
    for (const name of syntax) {
      check('syntax-' + name, 'background-muted', 4.5);
      check('syntax-' + name, 'background-surface', 4.5);
    }
  });
}
