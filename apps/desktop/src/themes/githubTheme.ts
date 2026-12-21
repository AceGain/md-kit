import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from './neutral/neutralTheme';
import { palettes } from './palette';
import { familyTokens } from './familyTokens';

export const githubTheme = defineTheme({
  name: 'mdkit-github-default',
  extends: neutralTheme,
  tokens: familyTokens(palettes.github),
});
