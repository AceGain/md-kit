import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { packages, targets, version } from '../../scripts/release/layout.mjs';
import { releasePage } from '../../scripts/release/page.mjs';
import { baseUrl, checksums, prepare, releaseNames, signedNames, verify, updatePackages } from '../../scripts/release/assets.mjs';

test('desktop release covers six native targets, ten downloads and ten signed updates', () => {
  const matrix = readFileSync('.github/workflows/package.yml', 'utf8');
  const layout = readFileSync('scripts/release/downloads.md', 'utf8').replaceAll('{version}', version);
  for (const [, file] of layout.matchAll(/\{docs\}\/([^)]+)/g)) {
    assert.ok(existsSync(file), 'Missing release documentation: ' + file);
  }
  const rows = [...matrix.matchAll(/target: ([\w-]+), bundles: '([^']+)'/g)];
  assert.deepEqual(rows.map(m => m[1]).sort(), Object.keys(targets).sort());
  assert.equal(rows.length, 6);
  for (const [, target, bundles] of rows) {
    const formats = target.includes('windows') ? 'nsis' : target.includes('linux') ? 'deb,rpm,appimage' : 'app,dmg';
    assert.equal(bundles, formats);
    const installers = targets[target].filter(p => !p.name.endsWith('.tar.gz'));
    const suffixes = { nsis: ['-setup.exe'], 'deb,rpm,appimage': ['.AppImage', '.deb', '.rpm'], 'app,dmg': ['.dmg'] }[formats];
    assert.equal(installers.length, suffixes.length);
    for (const suffix of suffixes) assert.equal(installers.filter(f => f.name.endsWith(suffix)).length, 1);
  }
  assert.deepEqual(updatePackages.map(p => p.platform).sort(), [
    'darwin-aarch64', 'darwin-x86_64',
    'linux-aarch64', 'linux-aarch64-deb', 'linux-aarch64-rpm',
    'linux-x86_64', 'linux-x86_64-deb', 'linux-x86_64-rpm',
    'windows-aarch64-nsis', 'windows-x86_64-nsis',
  ]);
  for (const { platform, name } of updatePackages) {
    const suffix = platform.endsWith('-deb') ? '.deb' : platform.endsWith('-rpm') ? '.rpm'
      : platform.startsWith('linux-') ? '.AppImage' : platform.startsWith('darwin-') ? '.app.tar.gz' : '-setup.exe';
    assert.ok(name.endsWith(suffix), platform);
  }
  assert.equal(new Set(packages.map(p => p.name)).size, 12);
  assert.equal(releaseNames.length, 24);
  assert.equal(releaseNames.filter(n => n.endsWith('.sig')).length, 10);
  assert.ok(releaseNames.every(n => !/\.msi(\.sig)?$|_[a-z]{2}-[A-Z]{2}\./.test(n)));
  const downloads = [...layout.matchAll(/\{base\}([^\)]+)/g)].map(m => m[1]);
  assert.deepEqual(downloads.sort(), [...packages.filter(p => !p.name.endsWith('.tar.gz')).map(p => p.name), 'SHA256SUMS'].sort());
});

test('release page shares downloads across three languages and keeps localized notes separate', () => {
  const input = {
    MODE: 'publish', MD_KIT_NOTES_EN: 'Fixed $& and {base}', MD_KIT_UPDATE_NOTES: '改进搜索', MD_KIT_NOTES_ZH_TW: '改善搜尋',
  };
  const page = releasePage(input);
  const [english, simplified, traditional] = page.split('<details>');
  assert.equal(page.match(/<details>/g).length, 2);
  assert.equal(page.match(/<\/details>/g).length, 2);
  assert.deepEqual([...page.matchAll(/<summary><strong>(.+?)<\/strong><\/summary>/g)].map(m => m[1]), ['简体中文', '繁體中文']);
  assert.equal(page.split('| Platform |').length, 2);
  assert.equal(english.split(baseUrl).length - 1, 11);
  assert.ok(english.includes(input.MD_KIT_NOTES_EN));
  assert.doesNotMatch(english, /\p{Script=Han}/u);
  assert.match(simplified, /改进搜索/);
  assert.match(traditional, /改善搜尋/);
  assert.ok(!simplified.includes(baseUrl) && !traditional.includes(baseUrl));
  assert.match(page, /no Authenticode signature/);
  assert.match(page, /未经 Apple 公证/);
  assert.match(page, /未經 Apple 公證/);
  const signed = releasePage({ ...input, WINDOWS_SIGNED: 'true', MAC_SIGNED: 'true' });
  assert.doesNotMatch(signed, /no Authenticode signature|not been notarized|未进行|未经|未經/);
  assert.match(signed, /notarized by Apple/);
  assert.match(signed, /通過 Apple 公證/);
  assert.match(signed, /通过 Apple 公证/);
  assert.throws(() => releasePage({ ...input, MD_KIT_NOTES_EN: '</details>' }));
  assert.doesNotThrow(() => releasePage({ MODE: 'rehearse' }));
});

test('release integrity rejects unexpected files, tampered packages, swapped URLs and mismatched signatures', async t => {
  const root = mkdtempSync(join(tmpdir(), 'mdkit-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const input = join(root, 'input');
  const output = join(root, 'output');
  mkdirSync(input);
  await assert.rejects(prepare(input, output));
  for (const [target, files] of Object.entries(targets)) {
    const dir = join(input, 'desktop-' + target);
    mkdirSync(dir);
    for (const { name } of files) writeFileSync(join(dir, name), name);
  }
  await prepare(input, output);
  const platforms = {};
  for (const { name, platform } of updatePackages) {
    platforms[platform] = { url: baseUrl + name, signature: platform };
    writeFileSync(join(output, name + '.sig'), platform);
  }
  const save = async () => {
    writeFileSync(join(output, 'latest.json'), JSON.stringify({ version, platforms }));
    writeFileSync(join(output, 'SHA256SUMS'), await checksums(output, signedNames));
  };
  await save();
  await verify(output);
  const path = join(output, 'unexpected');
  writeFileSync(path, 'unexpected');
  await assert.rejects(verify(output), /Unexpected files/);
  rmSync(path);
  const { name, platform } = updatePackages[0];
  writeFileSync(join(output, name), 'tampered');
  await assert.rejects(verify(output));
  writeFileSync(join(output, name), name);
  platforms[platform].url = platforms[updatePackages[1].platform].url;
  await save();
  await assert.rejects(verify(output));
  platforms[platform].url = baseUrl + name;
  platforms[platform].signature = 'wrong';
  await save();
  await assert.rejects(verify(output));
});

test('preflight rejects a different version, actor, branch or re-run initiator before using GitHub', () => {
  const env = {
    GITHUB_ACTOR_ID: '143204077', GITHUB_TRIGGERING_ACTOR: 'AceGain', GITHUB_REF: 'refs/heads/main',
    GITHUB_REPOSITORY: 'AceGain/md-kit', GITHUB_SHA: 'a'.repeat(40), MODE: 'publish', MD_KIT_VERSION: version,
    MD_KIT_UPDATE_NOTES: '简体', MD_KIT_NOTES_EN: 'English', MD_KIT_NOTES_ZH_TW: '繁體',
  };
  function run(overrides) {
    return spawnSync(process.execPath, ['scripts/release/release.mjs', 'check'], {
      env: { ...env, ...overrides }, encoding: 'utf8',
    });
  }
  assert.equal(run({ MODE: 'rehearse' }).status, 0);
  for (const change of [{ MD_KIT_VERSION: 'v' + version }, { GITHUB_ACTOR_ID: '1' }, { GITHUB_TRIGGERING_ACTOR: 'other' },
    { GITHUB_REF: 'refs/heads/feature' }, { MD_KIT_UPDATE_NOTES: '' }, { MD_KIT_NOTES_EN: '' }, { MD_KIT_NOTES_ZH_TW: ' ' }]) {
    assert.match(run(change).stderr, /AssertionError/);
  }
});
