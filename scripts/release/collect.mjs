import { execFileSync } from 'node:child_process';
import { copyFileSync, globSync, mkdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { targets } from './layout.mjs';

const target = process.argv[2];
if (!Object.hasOwn(targets, target)) throw Error('Unknown target: ' + target);
const host = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/^host: (.+)$/m)?.[1];
if (host !== target) throw Error('Native build required: ' + host + ' vs ' + target);
const release = join('target', target, 'release');
const suffix = process.platform === 'win32' ? '.exe' : '';
const cli = join('apps', 'cli', 'dist', 'mdkit-cli' + suffix);
JSON.parse(execFileSync(cli, ['capabilities', '--json'], { encoding: 'utf8' }));
const bundle = join(release, 'bundle');
const output = 'target/packages';
mkdirSync(output);
for (const { source, name } of targets[target]) {
  const matches = globSync(source, { cwd: bundle });
  if (matches.length !== 1) throw Error('Expected one ' + source + ', found ' + matches.join(', '));
  const input = join(bundle, matches[0]);
  const file = join(output, name);
  if (source.endsWith('.app')) {
    execFileSync('tar', ['-czf', file, '-C', dirname(input), basename(input)], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
  } else {
    copyFileSync(input, file);
  }
  if (!statSync(file).size) throw Error('Empty package ' + name);
  console.log(name, statSync(file).size);
}
