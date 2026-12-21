export const families = {
  neutral: 'Neutral',
  github: 'GitHub',
  solarized: 'Solarized',
} as const;

export type Family = keyof typeof families;
export type Syntax = 'auto' | Exclude<Family, 'neutral'> | 'one';
export type Mode = 'light' | 'dark';

export interface ThemePreferences {
  theme: Family;
  syntaxTheme: Syntax;
}

export const themeDefaults: ThemePreferences = {
  theme: 'neutral', syntaxTheme: 'auto',
};

export function isFamily(id: unknown): id is Family {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(families, id);
}

export function readThemePreferences(value: Partial<ThemePreferences>): ThemePreferences {
  const { theme, syntaxTheme } = value;
  return {
    theme: isFamily(theme) ? theme : 'neutral',
    syntaxTheme: syntaxTheme === 'one' || syntaxTheme === 'github' || syntaxTheme === 'solarized'
      ? syntaxTheme : 'auto',
  };
}
