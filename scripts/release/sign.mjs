import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { version } from './layout.mjs';
import { checkFiles, names, updatePackages } from './assets.mjs';

const mode = process.argv[2];
const files = mode === 'replace-msi' ? updatePackages.filter(p => p.name.endsWith('.msi')) : updatePackages;
checkFiles('candidate', mode === 'replace-msi' ? files.map(p => p.name) : names);
const dir = mkdtempSync(join(tmpdir(), 'mdkit-sign-'));
const key = join(dir, 'updater.key');
const password = process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? '';
function signer(...args) {
  // Never print generated secrets, CLI diagnostics containing key material, or the environment.
  const cli = join(import.meta.dirname, '../../node_modules/@tauri-apps/cli/tauri.js');
  const result = spawnSync(process.execPath, [cli, 'signer', ...args],
    { stdio: 'ignore', env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password } });
  if (result.status !== 0) throw Error('Tauri signer failed: ' + args[0]);
}

try {
  const secret = process.env.TAURI_SIGNING_PRIVATE_KEY?.trim();
  delete process.env.TAURI_SIGNING_PRIVATE_KEY;
  if (mode === 'rehearse') {
    if (secret || password) throw Error('Rehearsal must not receive production secrets');
    signer('generate', '--ci', '--write-keys', key);
    writeFileSync('rehearsal.pub', readFileSync(key + '.pub'), { flag: 'wx' });
  } else if ((mode === 'publish' || mode === 'replace-msi') && secret) {
    writeFileSync(key, secret, { mode: 0o600 });
  } else {
    throw Error('Missing production signing key or invalid mode');
  }
  for (const { name } of files) {
    signer('sign', '--private-key-path', key, '--app-version', version, join('candidate', name));
    console.log('Signed', name);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
