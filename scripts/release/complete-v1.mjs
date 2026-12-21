// One-time migration of the two original v1.0.0 Windows Installer packages.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkFiles, checksums, names, releaseNames, verify } from './assets.mjs';
import { repo, tag, version } from './layout.mjs';

const source = '560d7a90a6a69a5ec750808ed87b380bc54c9790';
const releaseId = 490699755;
const metadata = ['SHA256SUMS', 'latest.json'];
const original = {
  'SHA256SUMS': '9ca0f6f9bc0a8870e2ea20c68fa297d463947d6406c2d7bb857890e70c783000',
  'latest.json': '47e69b824af295df7db7b80edfb2f7d8480b698211c6be59cc5fa0982fb860be',
  'MD-Kit_1.0.0_x64_en-US.msi': 'eaf09a8ee0c6c9d270b806c2657c77d42c787deaa18ef33e80da8c08ba97dfd1',
  'MD-Kit_1.0.0_arm64_en-US.msi': '5a2158a2edd1fc6a3af54b95226fa3765b928c18b9e49f728326e64bcd85c9f3',
};
const additions = releaseNames.filter(n => /\.msi(\.sig)?$/.test(n));
const obsolete = additions.map(n => n.replace('.msi', '_en-US.msi'));
const retained = releaseNames.filter(n => !metadata.includes(n) && !additions.includes(n));
const oldNames = [...retained, ...obsolete, ...metadata];
function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', timeout: 300000 }).trim();
}
const api = path => JSON.parse(gh('api', 'repos/' + repo + '/' + path));
const assetApi = id => 'repos/' + repo + '/releases/assets/' + id;
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');
function checkRelease() {
  assert.equal(version, '1.0.0');
  assert.equal(process.env.GITHUB_REPOSITORY, repo);
  assert.equal(process.env.GITHUB_REF, 'refs/heads/main');
  assert.equal(process.env.GITHUB_ACTOR_ID, '143204077');
  assert.equal(process.env.GITHUB_TRIGGERING_ACTOR, 'AceGain');
  assert.equal(api('commits/main').sha, process.env.GITHUB_SHA);
  assert.equal(api('git/ref/tags/' + tag).object.sha, source);
  const info = api('releases/latest');
  assert.ok(info.id === releaseId && info.tag_name === tag && !info.immutable && !info.prerelease && !info.draft);
  return info;
}
function initial() {
  const info = checkRelease();
  assert.deepEqual(info.assets.map(a => a.name).sort(), [...oldNames].sort());
  for (const [name, hash] of Object.entries(original)) {
    assert.equal(info.assets.find(a => a.name === name)?.digest, 'sha256:' + hash, name);
  }
  return info;
}
function download() {
  initial();
  gh('release', 'download', tag, '-R', repo, '--dir', 'original', '-p', '*_en-US.msi');
  for (const name of obsolete.filter(n => n.endsWith('.msi'))) {
    assert.equal(digest(join('original', name)), original[name]);
  }
}
async function review() {
  const files = names.filter(n => n.endsWith('.msi'));
  checkFiles('candidate', files);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Replace only the two v1.0.0 MSI files and signatures\n\n' +
    'English + Simplified Chinese + Traditional Chinese. Preserve the original tag, application payloads and 22 other assets. ' +
    'Refresh latest.json and SHA256SUMS.\n\n~~~\n' + await checksums('candidate', files) + '~~~\n');
}
async function restore() {
  initial();
  gh('release', 'download', tag, '-R', repo, '--dir', 'original');
  checkFiles('original', oldNames);
  assert.equal(digest('original/SHA256SUMS'), original.SHA256SUMS);
  assert.equal(await checksums('original', oldNames.filter(n => n !== 'SHA256SUMS').sort()),
    readFileSync('original/SHA256SUMS', 'utf8'));
  for (const name of retained) copyFileSync(join('original', name), join('candidate', name));
}

function rename(id, name) {
  const asset = JSON.parse(gh('api', '-X', 'PATCH', assetApi(id), '-f', 'name=' + name));
  assert.equal(asset.name, name);
}

async function publish() {
  const before = initial();
  const dir = 'release';
  await verify(dir);
  const sums = await checksums(dir, releaseNames);
  assert.equal(createHash('sha256').update(sums).digest('hex'), process.env.EXPECTED_DIGEST);
  const asset = (info, name) => info.assets.find(a => a.name === name);
  const expected = name => 'sha256:' + digest(join(dir, name));
  for (const name of retained) assert.equal(asset(before, name).digest, expected(name), name);
  assert.equal(additions.length, 4);
  assert.equal(retained.length, 22);
  const notes = before.body.replaceAll('_en-US.msi', '.msi')
    .replace('Windows · No Authenticode', '每个 Windows 安装包均包含简体中文、繁体中文和英文。\n\nWindows · No Authenticode');
  for (const name of additions.filter(n => n.endsWith('.msi'))) assert.ok(notes.includes('/' + name + ')'));
  writeFileSync('notes.md', notes);
  const pending = name => 'pending-' + name;
  for (const name of metadata) copyFileSync(join(dir, name), pending(name));
  gh('release', 'upload', tag, '-R', repo, ...additions.map(name => join(dir, name)), ...metadata.map(pending));
  const staged = checkRelease();
  assert.equal(staged.body, before.body);
  for (const a of before.assets) assert.equal(asset(staged, a.name)?.id, a.id);
  for (const name of releaseNames) {
    assert.equal(asset(staged, metadata.includes(name) ? pending(name) : name)?.digest, expected(name), name);
  }
  // Switch the feed last. Retain all old files until both public names and links are verified.
  for (const name of metadata) {
    const previous = asset(before, name).id;
    rename(previous, 'previous-' + name);
    try {
      rename(asset(staged, pending(name)).id, name);
    } catch (error) {
      if (!asset(api('releases/' + releaseId), name)) rename(previous, name);
      throw error;
    }
  }
  gh('release', 'edit', tag, '-R', repo, '--notes-file', 'notes.md');
  const switched = checkRelease();
  assert.equal(switched.body.trim().replaceAll('\r\n', '\n'), notes.trim().replaceAll('\r\n', '\n'));
  for (const name of releaseNames) assert.equal(asset(switched, name)?.digest, expected(name), name);
  for (const name of [...obsolete, ...metadata]) {
    const id = asset(before, name).id;
    assert.equal(asset(switched, metadata.includes(name) ? 'previous-' + name : name)?.id, id);
    gh('api', '-X', 'DELETE', assetApi(id));
  }
  const final = checkRelease();
  assert.deepEqual(final.assets.map(a => a.name).sort(), releaseNames);
  for (const name of retained) assert.equal(asset(final, name).id, asset(before, name).id);
  gh('release', 'download', tag, '-R', repo, '--dir', 'downloaded');
  await verify('downloaded', sums);
  console.log('Verified all 28 assets, including 22 unchanged originals.');
}

switch (process.argv[2]) {
  case 'download': download(); break;
  case 'review': await review(); break;
  case 'check': initial(); break;
  case 'restore': await restore(); break;
  case 'publish': await publish(); break;
  default: throw Error('Invalid operation');
}
