import { createContext, useContext } from 'react';
import type { DefinedTheme } from '@astryxdesign/core/theme';
import { neutralTheme, mdkitGithubDefaultTheme, mdkitSolarizedDefaultTheme } from './neutral/mdkit.js';
import type { Family } from './preferences';
import type { Appearance } from './palette';

export const ThemeContext = createContext<Appearance>({ family: 'neutral', mode: 'light' });
export const useAppearance = () => useContext(ThemeContext);

export const themes: Record<Family, DefinedTheme> = {
  neutral: neutralTheme,
  github: mdkitGithubDefaultTheme,
  solarized: mdkitSolarizedDefaultTheme,
};
