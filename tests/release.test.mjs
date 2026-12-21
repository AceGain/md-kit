import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { packages, targets, version } from '../scripts/release/layout.mjs';
import { baseUrl, checksums, prepare, signedNames, verify, updatePackages } from '../scripts/release/assets.mjs';

test('desktop release covers six native targets, 12 downloads and 12 signed updates', () => {
  const matrix = readFileSync('.github/workflows/package.yml', 'utf8');
  const layout = readFileSync('scripts/release/downloads.md', 'utf8').replaceAll('{version}', version);
  assert.deepEqual([...matrix.matchAll(/target: ([\w-]+),/g)].map(m => m[1]).sort(), Object.keys(targets).sort());
  assert.deepEqual(updatePackages.map(p => p.platform).sort(), [
    'darwin-aarch64', 'darwin-x86_64',
    'linux-aarch64', 'linux-aarch64-deb', 'linux-aarch64-rpm',
    'linux-x86_64', 'linux-x86_64-deb', 'linux-x86_64-rpm',
    'windows-aarch64', 'windows-aarch64-msi', 'windows-x86_64', 'windows-x86_64-msi',
  ]);
  for (const file of updatePackages) {
    if (/-(deb|rpm|msi)$/.test(file.platform)) {
      assert.ok(file.name.endsWith('.' + file.platform.split('-').at(-1)));
    }
  }
  for (const [cpu, arch] of [['x86_64', 'x64'], ['aarch64', 'arm64']]) {
    const installers = targets[cpu + '-pc-windows-msvc'].filter(file => file.name.endsWith('.msi'));
    assert.deepEqual(installers.map(file => file.name), ['MD-Kit_' + version + '_' + arch + '.msi']);
    assert.equal(installers[0].source, 'msi/*_' + arch + '.msi');
  }
  assert.equal(new Set(packages.map(p => p.name)).size, 14);
  const downloads = [...layout.matchAll(/\{base\}([^\)]+)/g)].map(m => m[1]);
  assert.deepEqual(downloads.sort(), [...packages.filter(p => !p.name.endsWith('.tar.gz')).map(p => p.name), 'SHA256SUMS'].sort());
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
    MD_KIT_UPDATE_NOTES: 'test',
  };
  function run(overrides) {
    return spawnSync(process.execPath, ['scripts/release/release.mjs', 'check'], {
      env: { ...env, ...overrides }, encoding: 'utf8',
    });
  }
  assert.equal(run({ MODE: 'rehearse' }).status, 0);
  for (const change of [{ MD_KIT_VERSION: 'v' + version }, { GITHUB_ACTOR_ID: '1' }, { GITHUB_TRIGGERING_ACTOR: 'other' },
    { GITHUB_REF: 'refs/heads/feature' }, { MD_KIT_UPDATE_NOTES: '' }]) {
    assert.match(run(change).stderr, /AssertionError/);
  }
});
