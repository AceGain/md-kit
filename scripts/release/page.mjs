import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { baseUrl } from './assets.mjs';
import { repo, tag, version } from './layout.mjs';

const template = readFileSync(new URL('downloads.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n');

export function releasePage(env = process.env) {
  const rehearsal = env.MODE === 'rehearse';
  function changes(key, placeholder) {
    const text = env[key]?.trim();
    if (rehearsal && !text) return placeholder;
    assert.ok(text, key + ' is required for publication');
    assert.doesNotMatch(text, /<\/?(?:details|summary)\b/i, 'Provide only the changes for this language');
    return text;
  }
  const windows = env.WINDOWS_SIGNED === 'true';
  const mac = env.MAC_SIGNED === 'true';
  const fields = {
    version, base: baseUrl, docs: 'https://github.com/' + repo + '/blob/' + tag,
    intro: version === '1.0.0'
      ? 'This is the first stable release of MD Kit, a Markdown editor for Windows, macOS and Linux. Open a local file or folder and start writing without importing anything.'
      : 'MD Kit is a Markdown editor for Windows, macOS and Linux.',
    en: changes('MD_KIT_NOTES_EN', 'English release notes will appear here.'),
    simplified: changes('MD_KIT_UPDATE_NOTES', '此处将显示简体中文更新说明。'),
    traditional: changes('MD_KIT_NOTES_ZH_TW', '此處將顯示繁體中文更新說明。'),
    windows: windows ? 'The EXE is signed with Authenticode.' : 'The EXE has no Authenticode signature. Windows may warn that the publisher is unknown.',
    windowsSimplified: windows ? 'EXE 已通过 Authenticode 签名。' : 'EXE 未进行代码签名，系统可能提示发布者未知。',
    windowsTraditional: windows ? 'EXE 已使用 Authenticode 簽署。' : 'EXE 未經程式碼簽署，系統可能顯示發行者不明的警告。',
    mac: mac ? 'The app is signed with Developer ID and notarized by Apple.' : 'The app has not been notarized by Apple. macOS may block it from opening.',
    macSimplified: mac ? '应用已使用开发者 ID 签名并通过 Apple 公证。' : '应用未经 Apple 公证，macOS 可能阻止启动。',
    macTraditional: mac ? '應用程式已使用開發者 ID 簽署並通過 Apple 公證。' : '應用程式未經 Apple 公證，macOS 可能阻止啟動。',
  };
  // Substitute once so that Markdown, dollar signs and braces in release notes stay literal.
  return template.replace(/\{(\w+)\}/g, (_, key) => {
    assert.ok(Object.hasOwn(fields, key), 'Unknown release page field: ' + key);
    return fields[key];
  });
}
