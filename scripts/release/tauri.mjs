// Wrap the project's Windows build and bundle commands. WiX language variants are intermediates.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { version } from './layout.mjs';

const args = process.argv.slice(2);
const cli = join(import.meta.dirname, '../../node_modules/@tauri-apps/cli/tauri.js');
const desktop = resolve(import.meta.dirname, '../../apps/desktop');
const packaging = ['build', 'bundle'].includes(args[0]) &&
  !args.some(arg => ['--no-bundle', '--help', '-h', '--version', '-V'].includes(arg));
let bundles = args.join(' ').match(/(?:^|\s)(?:--bundles|-b)[= ]([^-]+)/)?.[1];
if (packaging && process.platform === 'win32' && !bundles) {
  bundles = 'nsis';
  args.splice(1, 0, '--bundles', bundles);
}
const msi = packaging && process.platform === 'win32' &&
  bundles.split(/[,\s]+/).some(b => ['msi', 'all'].includes(b));
const target = args.join(' ').match(/(?:^|\s)(?:--target|-t)[= ](\S+)/)?.[1] || process.env.CARGO_BUILD_TARGET || '';
const arch = target ? ({ x86_64: 'x64', aarch64: 'arm64', i686: 'x86' })[target.split('-')[0]] : process.arch;
const profile = args.includes('--debug') || args.includes('-d') ? 'debug' : 'release';
const prefix = resolve(process.env.CARGO_TARGET_DIR || 'target', target, profile, 'bundle', 'msi', 'MD Kit_' + version + '_' + arch);
const inputs = ['en-US', 'zh-CN', 'zh-TW'].map(locale => prefix + '_' + locale + '.msi');
const stamp = file => statSync(file, { throwIfNoEntry: false, bigint: true })?.mtimeNs;
const initial = msi && inputs.map(stamp);

// Resolve caller-supplied files before switching to the Tauri project directory.
const childEnv = { ...process.env };
if (childEnv.CARGO_TARGET_DIR) childEnv.CARGO_TARGET_DIR = resolve(childEnv.CARGO_TARGET_DIR);
if (childEnv.TAURI_SIGNING_PRIVATE_KEY && existsSync(childEnv.TAURI_SIGNING_PRIVATE_KEY)) {
  childEnv.TAURI_SIGNING_PRIVATE_KEY = resolve(childEnv.TAURI_SIGNING_PRIVATE_KEY);
}
for (const [index, arg] of args.entries()) {
  if (!['--config', '-c'].includes(args[index - 1])) continue;
  if (existsSync(arg)) args[index] = resolve(arg);
  else if (existsSync(resolve(desktop, arg))) args[index] = resolve(desktop, arg);
}
const result = spawnSync(process.execPath, [cli, ...args], {
  env: childEnv,
  cwd: args[0] === 'signer' ? process.cwd() : desktop,
  stdio: 'inherit',
});
if (result.status !== 0) process.exit(result.status ?? 1);
if (msi) {
  if (inputs.some((file, i) => !existsSync(file) || stamp(file) === initial[i])) {
    throw Error('Expected freshly built WiX files for all three languages in ' + prefix);
  }
  const out = prefix + '.msi';
  const env = { ...process.env };
  delete env.TAURI_SIGNING_PRIVATE_KEY;
  delete env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD;
  execFileSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', 'scripts/release/multilingual-msi.ps1',
    '-English', inputs[0], '-Output', out], { stdio: 'inherit', env });
  rmSync(out + '.sig', { force: true });
  if (args.includes(join(desktop, 'src-tauri/tauri.updater.conf.json'))) {
    const key = process.env.TAURI_SIGNING_PRIVATE_KEY;
    if (key && existsSync(key)) {
      env.TAURI_SIGNING_PRIVATE_KEY_PATH = key;
    } else if (key) {
      env.TAURI_SIGNING_PRIVATE_KEY = key;
    }
    env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? '';
    const signed = spawnSync(process.execPath, [cli, 'signer', 'sign', '--app-version', version, out], { env, stdio: 'ignore' });
    if (signed.status !== 0 || !existsSync(out + '.sig')) throw Error('Failed to sign multilingual MSI');
  }
  for (const file of inputs) {
    rmSync(file + '.sig', { force: true });
    rmSync(file);
  }
  console.log('Multilingual Windows installer:', out);
}
