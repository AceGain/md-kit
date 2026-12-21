import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from './neutral/neutralTheme';
import { palettes } from './palette';
import { familyTokens } from './familyTokens';

export const solarizedTheme = defineTheme({
  name: 'mdkit-solarized-default',
  extends: neutralTheme,
  tokens: familyTokens(palettes.solarized),
});
