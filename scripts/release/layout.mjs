import { readFileSync } from 'node:fs';

export const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
export const repo = 'AceGain/md-kit';
export const tag = 'v' + version;
export const targets = {};
for (const cpu of ['x86_64', 'aarch64']) {
  const arch = cpu === 'x86_64' ? 'x64' : 'arm64';
  const deb = cpu === 'x86_64' ? 'amd64' : 'arm64';
  const base = 'MD-Kit_' + version + '_';
  targets[cpu + '-pc-windows-msvc'] = [
    { source: 'nsis/*-setup.exe', name: base + arch + '-setup.exe', platform: 'windows-' + cpu },
    { source: 'msi/*_' + arch + '.msi', name: base + arch + '.msi', platform: 'windows-' + cpu + '-msi' },
  ];
  targets[cpu + '-apple-darwin'] = [
    { source: 'dmg/*.dmg', name: base + arch + '.dmg' },
    { source: 'macos/*.app', name: base + arch + '.app.tar.gz', platform: 'darwin-' + cpu },
  ];
  targets[cpu + '-unknown-linux-gnu'] = [
    { source: 'appimage/*.AppImage', name: base + deb + '.AppImage', platform: 'linux-' + cpu },
    { source: 'deb/*.deb', name: base + deb + '.deb', platform: 'linux-' + cpu + '-deb' },
    { source: 'rpm/*.rpm', name: 'MD-Kit-' + version + '-1.' + cpu + '.rpm', platform: 'linux-' + cpu + '-rpm' },
  ];
}
export const packages = Object.values(targets).flat();
