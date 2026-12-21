import { locale } from '../i18n/index.ts';
import { WELCOME_MARKDOWN as en } from '../i18n/locales/en/welcome.ts';
import { WELCOME_MARKDOWN as simplified } from '../i18n/locales/zh-CN/welcome.ts';
import { WELCOME_MARKDOWN as traditional } from '../i18n/locales/zh-TW/welcome.ts';

// A welcome tab becomes an ordinary editable document as soon as it opens.
export function welcomeMarkdown() {
  switch (locale()) {
    case 'zh-CN': return simplified;
    case 'zh-TW': return traditional;
    default: return en;
  }
}
