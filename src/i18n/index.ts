import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { languages, resolveLocale, type Language, type Locale } from './languages.ts';
import { resources } from './resources.ts';

declare module 'i18next' {
  interface CustomTypeOptions {
    enableSelector: true;
    resources: typeof resources.en;
  }
}

declare global {
  interface Window {
    __MDKIT_SYSTEM_LOCALE__?: string;
  }
}

function preferredLocale(language: Language) {
  // Node consumers have no WebView language or persisted UI preferences.
  if (typeof document === 'undefined') return language === 'system' ? 'zh-CN' : language;
  const native = window.__MDKIT_SYSTEM_LOCALE__;
  return resolveLocale(language, native ? [native] : navigator.languages);
}

void i18n.use(initReactI18next).init({
  resources,
  lng: preferredLocale('system'),
  supportedLngs: languages.map(item => item.value),
  load: 'currentOnly',
  fallbackLng: 'en',
  initAsync: false,
  interpolation: { escapeValue: false },
});

export const t = i18n.t;
export const locale = () => i18n.language as Locale;
export const formatList = (items: string[]) => new Intl.ListFormat(locale(), { style: 'short' }).format(items);

export function applyLanguage(language: Language) {
  const next = preferredLocale(language);
  if (next !== i18n.language) void i18n.changeLanguage(next);
  if (typeof document !== 'undefined') document.documentElement.lang = next;
}
