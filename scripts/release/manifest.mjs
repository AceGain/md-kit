import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { updatePackages } from './assets.mjs';

// Use the same minisign verifier and version checks as a local release.
const config = 'src-tauri/tauri.conf.json';
const original = readFileSync(config);
const rehearsal = process.argv[2] === 'rehearse';
if (!rehearsal && process.argv[2] !== 'publish') throw Error('Invalid mode');
try {
  // Only change the isolated verifier checkout, never the packages or source branch.
  if (rehearsal) {
    if (process.env.GITHUB_ACTIONS !== 'true') throw Error('Rehearsals require a disposable Actions checkout');
    const cfg = JSON.parse(original);
    cfg.plugins.updater.pubkey = readFileSync('rehearsal.pub', 'utf8').trim();
    writeFileSync(config, JSON.stringify(cfg));
  }
  execFileSync('cargo', ['run', '--locked', '--manifest-path', 'src-tauri/Cargo.toml', '--example', 'updater_manifest', '--',
    ...updatePackages.map(({ name, platform }) => platform + '=' + join('candidate', name))], { stdio: 'inherit' });
} finally {
  if (rehearsal) writeFileSync(config, original);
}
