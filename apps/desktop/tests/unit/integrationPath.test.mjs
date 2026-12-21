import assert from 'node:assert/strict';
import { test } from 'node:test';
import { integrationPath } from '../../src/lib/integrationPath.ts';

test('Windows CLI and Skill locations use ordinary paths without changing case or spaces', () => {
  assert.equal(integrationPath('\\\\?\\C:\\Program Files\\MD Kit\\cli\\mdkit-cli.exe'),
    'C:\\Program Files\\MD Kit\\cli\\mdkit-cli.exe');
  assert.equal(integrationPath('C:\\文档\\.codex\\skills/md-kit'), 'C:\\文档\\.codex\\skills\\md-kit');
  assert.equal(integrationPath('\\\\?\\UNC\\server\\share\\My Files'), '\\\\server\\share\\My Files');
  assert.equal(integrationPath('D:/Notes'), 'D:\\Notes');
});

test('Leave POSIX, device and extended-only Windows paths intact', () => {
  for (const original of ['/Users/A B/.codex/skills/md-kit', '/tmp/notes\\2026',
    '\\\\?\\Volume{abc}\\x', '\\\\.\\pipe\\mdkit', '\\\\?\\C:\\x.\\file',
    '\\\\?\\C:\\AUX.txt', '\\\\?\\C:\\' + 'Long folder\\'.repeat(26) + 'x.md']) {
    assert.equal(integrationPath(original), original);
  }
});
