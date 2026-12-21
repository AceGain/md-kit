import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { languages, languagePreference, resolveLocale } from '../../src/i18n/languages.ts';
import { resources } from '../../src/i18n/resources.ts';
import { applyLanguage, locale, t } from '../../src/i18n/index.ts';
import { SHORTCUT_LABELS } from '../../src/lib/shortcuts.ts';
import { fileError } from '../../src/lib/tauri.ts';
import { welcomeMarkdown } from '../../src/lib/sampleDoc.ts';
import { useEditorStore } from '../../src/store/useEditorStore.ts';

test('explicit preferences override script, region, system and fallback locales', () => {
  assert.equal(languagePreference('unknown'), 'system');
  assert.equal(languagePreference(undefined), 'system');
  assert.equal(resolveLocale('zh-CN', ['zh-HK']), 'zh-CN');
  for (const tag of ['zh', 'zh-CN', 'zh-SG', 'zh-Hans-HK']) {
    assert.equal(resolveLocale('system', [tag]), 'zh-CN');
  }
  for (const tag of ['zh-TW', 'zh_Hant', 'zh-HK', 'zh-MO', 'zh-Hant-CN']) {
    assert.equal(resolveLocale('system', [tag]), 'zh-TW');
  }
  assert.equal(resolveLocale('system', ['bad tag', 'fr', 'en-GB', 'zh-TW']), 'en');
  assert.equal(resolveLocale('system', ['fr', 'zh-TW']), 'zh-TW');
  assert.equal(resolveLocale('system', []), 'en');
});

const params = text => [...text.matchAll(/{{(\w+)}}/g)].map(match => match[1]).sort();

test('offline catalogs cover every domain, interpolation and locale-specific plural form', () => {
  const root = new URL('../../src/i18n/locales/', import.meta.url);
  const files = readdirSync(new URL('en/', root)).sort();
  for (const { value } of languages) {
    const dir = new URL(value + '/', root);
    assert.deepEqual(readdirSync(dir).sort(), files);
    for (const file of files.filter(name => name.endsWith('.json'))) {
      const en = JSON.parse(readFileSync(new URL('en/' + file, root)));
      const target = JSON.parse(readFileSync(new URL(file, dir)));
      if (file !== 'startup.json') assert.deepEqual(resources[value].translation[file.slice(0, -5)], target);
      const plurals = new Intl.PluralRules(value).resolvedOptions().pluralCategories;
      const keys = Object.keys(en).filter(key => !key.endsWith('_one')).flatMap(key =>
        key.endsWith('_other') ? plurals.map(form => key.replace(/other$/, form)) : [key]);
      assert.deepEqual(Object.keys(target).sort(), keys.sort(), value + '/' + file);
      for (const [key, text] of Object.entries(target)) {
        assert.ok(text.trim(), value + '/' + file + '/' + key);
        assert.deepEqual(params(text), params(en[key.replace(/_one$/, '_other')]), key);
      }
    }
  }
});

test('changing language updates commands, templates and errors without touching documents', () => {
  const state = useEditorStore.getState;
  state().updateSettings({ language: 'zh-CN' });
  state().createNewTab();
  const before = structuredClone(state().tabs);
  state().updateSettings({ language: 'zh-TW' });
  assert.equal(locale(), 'zh-TW');
  assert.match(SHORTCUT_LABELS.save, /儲存/);
  assert.match(welcomeMarkdown(), /歡迎使用/);
  assert.equal(t($ => $.commands.results, { count: 1 }), '1 筆結果');
  assert.deepEqual(state().tabs, before);
  state().updateSettings({ language: 'en' });
  assert.equal(SHORTCUT_LABELS.save, 'Save current document');
  assert.match(welcomeMarkdown(), /Welcome to MD Kit/);
  assert.deepEqual(state().tabs, before);
  state().createNewTab();
  assert.match(state().tabs.at(-1).content, /title: Untitled document/);
  assert.equal(t($ => $.editor.characters, { count: 1 }), '1 character');
  assert.equal(t($ => $.editor.characters, { count: 2 }), '2 characters');
  const error = fileError({ code: 'CONFLICT', params: { path: 'a & b.md' }, detail: 'backup.md' });
  assert.equal(error.code, 'CONFLICT');
  assert.match(error.message, /a & b.md changed on disk.*backup.md/);
  assert.equal(fileError('original'), 'original');
  state().resetSettings();
  assert.equal(state().settings.language, 'system');
  applyLanguage('zh-CN');
});

test('every native file error has a translation', () => {
  const native = resources.en.translation.native;
  for (const file of ['lib.rs', 'workspace.rs', 'file_error.rs']) {
    const code = readFileSync(new URL('../../src-tauri/src/' + file, import.meta.url), 'utf8');
    for (const [, key] of code.matchAll(/(?:FileError::(?:io|new)\(|Self::new\(|=> )"([A-Z_]+)"/g)) {
      assert.ok(native[key], file + ': ' + key);
    }
  }
});
