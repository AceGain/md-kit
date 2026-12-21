import { defineConfig } from 'i18next-cli';

export default defineConfig({
  locales: ['en', 'zh-CN', 'zh-TW'],
  extract: {
    input: ['src/**/*.{ts,tsx}'],
    output: 'src/i18n/locales/{{language}}/{{namespace}}.json',
    nsSeparator: '.',
    keySeparator: false,
    sort: false,
    removeUnusedKeys: false,
  },
});
