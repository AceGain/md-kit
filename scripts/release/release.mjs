import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { repo, tag, version } from './layout.mjs';
import { baseUrl, checksums, releaseNames, verify } from './assets.mjs';

const { GITHUB_SHA: sha, MD_KIT_VERSION: requested, MD_KIT_UPDATE_NOTES: notes, MODE: mode } = process.env;
const latest = 'https://github.com/' + repo + '/releases/latest/download/latest.json';
const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.equal(config.version, version);
assert.equal(config.plugins.updater.requireSignedVersion, true);
assert.deepEqual(config.plugins.updater.endpoints, [latest]);
assert.match(sha, /^[0-9a-f]{40}$/);
assert.equal(process.env.GITHUB_REPOSITORY, repo);
assert.equal(process.env.GITHUB_REF, 'refs/heads/main');
assert.ok(['publish', 'rehearse'].includes(mode));
if (requested || mode === 'publish') assert.equal(requested, version);

function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', timeout: 300_000 }).trim();
}
const api = path => JSON.parse(gh('api', 'repos/' + repo + '/' + path));

function preflight() {
  assert.equal(mode, 'publish');
  assert.equal(process.env.GITHUB_ACTOR_ID, '143204077');
  assert.equal(process.env.GITHUB_TRIGGERING_ACTOR, 'AceGain');
  assert.ok(notes?.trim(), 'Release notes required');
  assert.equal(api('commits/main').sha, sha, 'main moved');
  assert.equal(api('git/matching-refs/tags/' + tag).some(ref => ref.ref === 'refs/tags/' + tag), false, 'Tag exists');
  const releases = JSON.parse(gh('api', '--paginate', '--slurp', 'repos/' + repo + '/releases?per_page=100')).flat();
  assert.ok(!releases.some(item => item.tag_name === tag), 'Release or draft exists');
  for (const item of releases.filter(r => !r.draft && !r.prerelease)) {
    assert.match(item.tag_name, /^v\d+\.\d+\.\d+$/);
    const previous = item.tag_name.slice(1).split('.').map(Number);
    const change = version.split('.').map((v, i) => Number(v) - previous[i]).find(n => n !== 0);
    assert.ok(change > 0, 'Version must exceed ' + item.tag_name);
  }
}

if (process.argv[2] === 'check') {
  if (mode === 'publish') preflight();
  console.log(mode, tag, sha);
} else {
  assert.equal(process.argv[2], 'publish');
  preflight();
  const dir = 'release';
  await verify(dir);
  const expected = await checksums(dir, releaseNames);
  assert.equal(createHash('sha256').update(expected).digest('hex'), process.env.EXPECTED_DIGEST);
  const feed = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8'));
  assert.equal(feed.notes, notes);
  const temp = mkdtempSync(join(tmpdir(), 'mdkit-verify-'));
  const file = join(temp, 'notes.md');
  const body = notes + '\n\n' + readFileSync('scripts/release/downloads.md', 'utf8')
    .replaceAll('{version}', version).replaceAll('{base}', baseUrl)
    .replace('{windows}', process.env.WINDOWS_SIGNED === 'true' ? 'Authenticode' : 'No Authenticode signature')
    .replace('{mac}', process.env.MAC_SIGNED === 'true' ? 'Developer ID + notarization' : 'No Apple notarization');
  writeFileSync(file, body);
  console.log(gh('release', 'create', tag, '--repo', repo, '--target', sha, '--draft', '--title', 'MD Kit ' + tag,
    '--notes-file', file, ...releaseNames.map(name => join(dir, name))));
  const view = () => {
    const info = JSON.parse(gh('release', 'view', tag, '--repo', repo, '--json', 'databaseId,isDraft,isPrerelease,targetCommitish,assets,tagName,body'));
    info.assets = info.assets.map(({ id, name, digest, size, state }) => ({ id, name, digest, size, state }));
    return info;
  };
  const draft = view();
  assert.ok(draft.isDraft && !draft.isPrerelease && draft.targetCommitish === sha && draft.tagName === tag);
  assert.deepEqual(draft.assets.map(asset => asset.name).sort(), releaseNames);
  const downloaded = join(temp, 'draft');
  gh('release', 'download', tag, '--repo', repo, '--dir', downloaded);
  await verify(downloaded, expected);
  assert.equal(api('commits/main').sha, sha, 'main moved while uploading');
  assert.deepEqual(view(), draft, 'Draft changed during verification');
  assert.ok(!api('git/matching-refs/tags/' + tag).some(ref => ref.ref === 'refs/tags/' + tag));
  console.log(gh('release', 'edit', tag, '--repo', repo, '--draft=false', '--latest', '--target', sha));
  assert.equal(api('git/ref/tags/' + tag).object.sha, sha);
  assert.equal(api('releases/latest').id, draft.databaseId);
  // Fetch public URLs without a token. Allow for GitHub CDN propagation.
  const publicDir = join(temp, 'public');
  for (const name of releaseNames) {
    const url = name === 'latest.json' ? latest : baseUrl + name;
    execFileSync('curl', ['--proto', '=https', '--fail', '--location', '--silent', '--show-error',
      '--retry', '4', '--retry-all-errors', '--max-time', '180', '--create-dirs', '-o', join(publicDir, name), url]);
  }
  await verify(publicDir, expected);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, 'Published and verified https://github.com/' + repo + '/releases/tag/' + tag + '\n');
}
