import * as en from './locales/en/index.ts';
import * as simplified from './locales/zh-CN/index.ts';
import * as traditional from './locales/zh-TW/index.ts';
import type { Locale } from './languages.ts';

// Copy namespace objects so i18next always receives ordinary mutable records.
export const resources = {
  en: { translation: { ...en } },
  'zh-CN': { translation: { ...simplified } },
  'zh-TW': { translation: { ...traditional } },
} satisfies Record<Locale, { translation: Record<keyof typeof en, unknown> }>;
