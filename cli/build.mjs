import { copyFileSync, cpSync } from 'node:fs';
import { join } from 'node:path';

const suffix = process.platform === 'win32' ? '.exe' : '';
const dist = join(import.meta.dirname, 'dist');
const fs = 'mdkit-fs' + suffix;
copyFileSync(join(import.meta.dirname, 'native/target/release', fs), join(dist, fs));
copyFileSync('LICENSE', join(dist, 'LICENSE'));
cpSync('skills/md-kit', join(dist, 'skills/md-kit'), { recursive: true });
