export const languages = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'en', label: 'English' },
] as const;

export type Locale = typeof languages[number]['value'];
export type Language = Locale | 'system';

export function languagePreference(value: unknown): Language {
  return languages.find(item => item.value === value)?.value ?? 'system';
}

export function resolveLocale(preference: Language, locales: readonly string[]): Locale {
  if (preference !== 'system') return preference;
  for (const tag of locales) {
    try {
      const locale = new Intl.Locale(tag.replace(/_/g, '-'));
      if (locale.language === 'en') return 'en';
      if (locale.language === 'zh') return locale.maximize().script === 'Hant' ? 'zh-TW' : 'zh-CN';
    } catch { /* Ignore malformed locale tags. */ }
  }
  return 'en';
}
