// Packaging only. The installed CLI and stdio server require no JS runtime.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const target = process.env.TAURI_ENV_TARGET_TRIPLE || process.env.CARGO_BUILD_TARGET;
const args = ['build', '--locked', '--release', '-p', 'mdkit-cli', '--message-format=json-render-diagnostics'];
if (target) args.push('--target', target);
const result = spawnSync('cargo', args, {
  cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024,
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

// Cargo resolves the profile, target triple and any custom target directory.
const artifact = result.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line))
  .find(row => row.reason === 'compiler-artifact' && row.target.name === 'mdkit-cli' && row.executable);
if (!artifact) throw new Error('Missing mdkit-cli build artifact');
const dist = join(import.meta.dirname, 'dist');
mkdirSync(dist, { recursive: true });
const name = artifact.executable.endsWith('.exe') ? 'mdkit-cli.exe' : 'mdkit-cli';
for (const file of ['mdkit.exe', 'mdkit-fs.exe', 'mdkit', 'mdkit-fs', 'mdkit-cli', 'mdkit-cli.exe']) {
  if (file !== name) rmSync(join(dist, file), { force: true });
}
copyFileSync(artifact.executable, join(dist, name));
for (const file of ['LICENSE', 'skills/md-kit/SKILL.md', 'skills/md-kit/agents/openai.yaml',
  'skills/md-kit/scripts/Invoke-MdKit.ps1']) {
  mkdirSync(dirname(join(dist, file)), { recursive: true });
  copyFileSync(join(root, file), join(dist, file));
}
