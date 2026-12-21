import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, createReadStream, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repo, tag, targets, version, packages } from './layout.mjs';

export const updatePackages = packages.filter(file => file.platform);
export const names = packages.map(file => file.name).sort();
export const signedNames = [...names, ...updatePackages.map(file => file.name + '.sig'), 'latest.json'].sort();
export const releaseNames = [...signedNames, 'SHA256SUMS'].sort();
export const baseUrl = 'https://github.com/' + repo + '/releases/download/' + tag + '/';

export function checkFiles(dir, expected) {
  assert.deepEqual(readdirSync(dir).sort(), [...expected].sort(), 'Unexpected files in ' + dir);
  for (const file of expected) {
    const stat = lstatSync(join(dir, file));
    assert.ok(stat.isFile() && stat.size > 0 && stat.size < 2 ** 31, 'Invalid file: ' + file);
  }
}

export async function checksums(dir, files) {
  const lines = [];
  for (const file of files) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(join(dir, file))) hash.update(chunk);
    lines.push(hash.digest('hex') + '  ' + file);
  }
  return lines.join('\n') + '\n';
}

export async function prepare(input, output) {
  assert.deepEqual(readdirSync(input).sort(), Object.keys(targets).map(t => 'desktop-' + t).sort());
  mkdirSync(output);
  for (const [target, files] of Object.entries(targets)) {
    const dir = join(input, 'desktop-' + target);
    checkFiles(dir, files.map(file => file.name));
    for (const { name } of files) copyFileSync(join(dir, name), join(output, name));
  }
  checkFiles(output, names);
  return checksums(output, names);
}

export function checkManifest(dir) {
  const feed = JSON.parse(readFileSync(join(dir, 'latest.json'), 'utf8'));
  assert.equal(feed.version, version);
  assert.deepEqual(Object.keys(feed.platforms).sort(), updatePackages.map(p => p.platform).sort());
  for (const { platform, name } of updatePackages) {
    const entry = feed.platforms[platform];
    assert.equal(entry.url, baseUrl + name);
    assert.equal(entry.signature, readFileSync(join(dir, name + '.sig'), 'utf8').trim());
  }
}

export async function verify(dir, expected) {
  checkFiles(dir, releaseNames);
  checkManifest(dir);
  assert.equal(readFileSync(join(dir, 'SHA256SUMS'), 'utf8'), await checksums(dir, signedNames));
  if (expected) assert.equal(await checksums(dir, releaseNames), expected);
}

if (import.meta.main) {
  if (process.argv[2] === 'prepare') {
    const hashes = await prepare('downloads', 'candidate');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## MD Kit ' + tag + ' • ' + process.env.GITHUB_SHA +
      '\n\nReview these ten installers and two macOS update archives before signing.\n\n~~~\n' + hashes + '~~~\n');
  } else if (process.argv[2] === 'finalize') {
    const dir = 'target/release/bundle';
    for (const { name, platform } of packages) {
      if (!platform) copyFileSync(join('candidate', name), join(dir, name));
    }
    checkFiles(dir, signedNames);
    assert.equal(await checksums(dir, names), await checksums('candidate', names));
    checkManifest(dir);
    writeFileSync(join(dir, 'SHA256SUMS'), await checksums(dir, signedNames));
    await verify(dir);
    // Bind the publication job to the exact bytes verified in this job.
    const digest = createHash('sha256').update(await checksums(dir, releaseNames)).digest('hex');
    appendFileSync(process.env.GITHUB_OUTPUT, 'digest=' + digest + '\n');
  } else {
    throw Error('Expected prepare or finalize');
  }
}
