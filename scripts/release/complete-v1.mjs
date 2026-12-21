// One-time completion of the existing, mutable Windows-only 1.0.0 release.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { baseUrl, checkFiles, checksums, names, releaseNames, verify } from './assets.mjs';
import { repo, tag, version } from './layout.mjs';

const source = '560d7a90a6a69a5ec750808ed87b380bc54c9790';
const build = '82e979c47d744c1500190dafa36fe1013f176bac';
const releaseId = 490699755;
const manifest = 'latest.json';
const original = {
  'MD-Kit_1.0.0_x64-setup.exe': 'cee9c3ec072dcf223bdde56c775344b4cd83a98016ececef7baeaac888cda919',
  'MD-Kit_1.0.0_x64-setup.exe.sig': 'e26bb80967cbfdb413a0a329967ccfae21e4ceb59bff1310e2a424423aa7f21e',
  'MD-Kit_1.0.0_x64_en-US.msi': 'eaf09a8ee0c6c9d270b806c2657c77d42c787deaa18ef33e80da8c08ba97dfd1',
  'MD-Kit_1.0.0_x64_en-US.msi.sig': '972231d08376d71b3cc005328d148d0468d6dbceb75acf72d27de1f200674286',
  'latest.json': '68c947281fd73b34f1cce7ce795fa1bbbd72131945964f88bfc004a0da1ce05b',
};
const oldNames = Object.keys(original);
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
  for (const name of oldNames) {
    const asset = info.assets.find(a => a.name === name);
    assert.equal(asset?.digest, 'sha256:' + original[name], name);
  }
  return info;
}

function initial() {
  const info = checkRelease();
  assert.equal(info.assets.length, oldNames.length, 'Already completed or partial upload. Inspect before continuing.');
  return info;
}

async function prepare() {
  initial();
  const run = api('actions/runs/50753511923');
  assert.equal(run.head_sha, build);
  assert.equal(run.conclusion, 'success');
  assert.equal(run.head_branch, 'main');
  assert.equal(run.actor.id, 143204077);
  assert.equal(run.path, '.github/workflows/release.yml');
  const archive = api('actions/artifacts/17417889912');
  assert.equal(archive.workflow_run.id, run.id);
  assert.equal(archive.name, 'candidate-1');
  assert.equal(archive.digest, 'sha256:d61f857d685f4abf90136d0ed68e019fb9310c9400c98e3d501f29a7256afe29');
  // The original tag predates Actions. Refuse to sign if application inputs changed.
  for (const ref of [build, process.env.GITHUB_SHA]) {
    const diff = execFileSync('git', ['diff', '--name-only', '--no-renames', source, ref], { encoding: 'utf8' });
    for (const file of diff.trim().split('\n')) {
      assert.match(file, /^(?:\.github\/|scripts\/release\/|tests\/release\.test\.mjs$|docs\/|README(?:\.zh-(?:CN|TW))?\.md$)/);
    }
  }
  checkFiles('candidate', names);
  gh('release', 'download', tag, '-R', repo, '--dir', 'original');
  checkFiles('original', oldNames);
  for (const name of oldNames) {
    const path = join('original', name);
    assert.equal(digest(path), original[name]);
    if (names.includes(name)) copyFileSync(path, join('candidate', name));
  }
  const sums = await checksums('candidate', names);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Complete v1.0.0 • ' + source +
    '\n\nKeep both existing Windows x64 packages and signatures. Add five targets from run ' +
    run.id + '. Signing and publication follow production approval.\n\n~~~\n' + sums + '~~~\n');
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
  for (const name of oldNames.filter(n => n !== manifest)) assert.equal(digest(join(dir, name)), original[name]);
  const body = readFileSync('scripts/release/downloads.md', 'utf8')
    .replaceAll('{base}', baseUrl).replaceAll('{version}', version)
    .replace('{windows}', 'No Authenticode signature').replace('{mac}', 'No Apple notarization');
  const intro = before.body.split('## Windows x64')[0];
  const features = before.body.split('## English')[0].split('选择一个安装包即可。')[1];
  const english = before.body.split('## English')[1]?.split('## 签名')[0];
  assert.ok(english && features && intro.includes('MD Kit'));
  writeFileSync('notes.md', intro + body + '\n## 使用说明\n\n选择一个安装包即可。' + features +
    '\nWindows 安装包没有 Authenticode 签名，macOS 安装包未经 Apple 公证。系统可能提示未知发布者或阻止启动。\n\n## English' + english.replace('Both Windows x64 installers', 'All desktop installers'));
  const additions = releaseNames.filter(name => !oldNames.includes(name));
  assert.equal(additions.length, 23);
  const next = 'latest-v1-pending.json';
  copyFileSync(join(dir, manifest), next);
  // Never overwrite installers. Switch the manifest only after all uploads match.
  gh('release', 'upload', tag, '-R', repo, ...additions.map(name => join(dir, name)), next);
  const staged = checkRelease();
  assert.equal(staged.assets.length, releaseNames.length + 1);
  const find = name => staged.assets.find(a => a.name === name);
  for (const name of releaseNames) {
    assert.equal(find(name === manifest ? next : name)?.digest, 'sha256:' + digest(join(dir, name)), name);
  }
  const pending = find(next).id;
  const previous = find(manifest).id;
  assert.equal(previous, 913971519);
  rename(previous, 'latest-v1-previous.json');
  try {
    rename(pending, manifest);
  } catch (error) {
    if (!api('releases/' + releaseId).assets.some(a => a.name === manifest)) rename(previous, manifest);
    throw error;
  }
  gh('release', 'edit', tag, '-R', repo, '--notes-file', 'notes.md');
  const final = api('releases/latest');
  assert.equal(final.id, releaseId);
  assert.equal(final.assets.find(a => a.name === manifest)?.id, pending);
  assert.equal(api('git/ref/tags/' + tag).object.sha, source);
  gh('api', '-X', 'DELETE', assetApi(previous));
  gh('release', 'download', tag, '-R', repo, '--dir', 'downloaded');
  await verify('downloaded', sums);
  console.log('Verified all 28 files, with the original tag and Windows x64 assets retained.');
}

switch (process.argv[2]) {
  case 'prepare': await prepare(); break;
  case 'check': initial(); break;
  case 'publish': await publish(); break;
  default: throw Error('Invalid operation');
}
