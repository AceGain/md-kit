import i18n from 'i18next';
import { z } from 'zod';
import { applyLanguage } from '../src/i18n/index.ts';
import { resolveLocale } from '../src/i18n/languages.ts';
import en from './locales/en.json' with { type: 'json' };
import simplified from './locales/zh-CN.json' with { type: 'json' };
import traditional from './locales/zh-TW.json' with { type: 'json' };

declare module 'i18next' {
  interface ResourceNamespaceMap {
    cli: typeof en;
  }
}

const catalogs = { en, 'zh-CN': simplified, 'zh-TW': traditional } satisfies Record<string, typeof en>;

export function setCliLanguage(machineOutput: boolean) {
  const tag = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG ||
    Intl.DateTimeFormat().resolvedOptions().locale;
  const language = machineOutput ? 'en' : resolveLocale('system', [tag.split(/[.@]/)[0]]);
  i18n.addResourceBundle(language, 'cli', catalogs[language]);
  applyLanguage(language);
  if (language === 'zh-CN') z.config(z.locales.zhCN());
  if (language === 'zh-TW') z.config(z.locales.zhTW());
}

export const cliText = i18n.getFixedT(null, 'cli');

export function commandHelp(name: string) {
  const key = name.replace('.', '_') as keyof typeof en.commands;
  return cliText($ => $.commands[key]);
}
