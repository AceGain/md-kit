import type { CSSProperties } from 'react';
import { githubLight, githubDark, solarizedLight, oneLight, oneDarkPro, syntaxThemeStyle } from '@astryxdesign/core/theme/syntax';
import type { Family, Mode, Syntax } from './preferences';

// The document surface belongs to the UI theme. Override only syntax ink so a
// separate highlighter never paints a white rectangle in a dark workspace.
const presets = {
  github: { light: githubLight, dark: githubDark },
  solarized: { light: solarizedLight, dark: solarizedLight },
  one: { light: oneLight, dark: oneDarkPro },
};
const ink = ['keyword', 'string', 'comment', 'number', 'function', 'type', 'variable',
  'operator', 'constant', 'tag', 'attribute', 'property', 'punctuation'] as const;

export function syntaxStyle(family: Family, mode: Mode, preference: Syntax, source: boolean) {
  const name = preference === 'auto' ? family : preference;
  if (name === 'neutral' && (!source || mode === 'dark')) return;
  const preset = name === 'neutral' ? 'github' : name;
  const tokens = syntaxThemeStyle(presets[preset][mode]);
  const style: Record<string, string> = {};
  for (const role of ink) {
    const key = `--color-syntax-${role}` as const;
    const value = tokens[key];
    // Match GitHub's original source colors. Strengthen low-contrast roles
    // on tinted code surfaces, including Solarized's shared accent hues.
    const mix = preset === 'solarized' ? (mode === 'light' ? 45 : 36)
      : preset === 'one' ? (mode === 'light' ? 40 : role === 'comment' ? 40 : 18)
      : role === 'comment' ? 24 : family === 'solarized' || !source ? 14 : 0;
    style[key] = mix ? `color-mix(in srgb, ${value}, ${mode === 'dark' ? 'white' : 'black'} ${mix}%)` : value;
  }
  style['--mdkit-source-heading'] = 'var(--color-syntax-constant)';
  return style as CSSProperties;
}
