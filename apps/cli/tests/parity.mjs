// Run once during a migration with both real executables available.
// node apps/cli/tests/parity.mjs <old/mdkit.exe> <target/debug/mdkit-cli.exe>
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// Compare public metadata and both result representations using the original
// TypeScript client. Neither server offers asynchronous task execution.
async function mcpSnapshot(command, flags) {
  const client = new Client({ name: 'mdkit-parity', version: '1' });
  try {
    await client.connect(new StdioClientTransport({
      command, args: ['mcp', 'serve', '--root', root, ...flags],
      env: { HOME: temp, USERPROFILE: temp, LC_ALL: 'en' },
    }));
    const { tools } = await client.listTools();
    const result = await client.callTool({ name: 'mdkit_read', arguments: { path: 'a.md' } });
    assert.ok(!result.isError && result.structuredContent);
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
    return {
      tools: tools.map(({ execution, ...tool }) => {
        if (execution !== undefined) assert.deepEqual(execution, { taskSupport: 'forbidden' });
        return tool;
      }),
      read: result.structuredContent,
    };
  } finally {
    await client.close();
  }
}

const bins = process.argv.slice(2).map(file => resolve(file));
assert.equal(bins.length, 2, 'Usage: node apps/cli/tests/parity.mjs <old executable> <new executable>');
assert.notEqual(bins[0], bins[1], 'Supply different executables');
const temp = mkdtempSync(join(tmpdir(), 'mdkit-parity-'));
const root = join(temp, '工作区 docs');
const hash = bytes => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const commands = new Set();
let total = 0;
let failed = 0;

// Recreate each fixture at exactly the same absolute path for both programs.
// Compare all bytes left on disk, including unintended changes on failed writes.
function run(bin, files, args, input) {
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root);
  for (const [name, data] of Object.entries(files)) {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
  const result = spawnSync(bin, [...args, '--root', root, '--json'], {
    input, encoding: 'utf8', timeout: 15000, cwd: temp, windowsHide: true,
    env: { ...process.env, LC_ALL: 'en', HOME: temp, USERPROFILE: temp },
  });
  if (result.error) throw result.error;
  assert.equal(result.signal, null, result.stderr);
  const disk = Object.fromEntries(readdirSync(root, { recursive: true }).sort().map(name => {
    const path = join(root, name);
    return [name, statSync(path).isDirectory() ? null : readFileSync(path)];
  }));
  return { status: result.status, stdout: JSON.parse(result.stdout), stderr: result.stderr, disk };
}

function compare(files, args, input = '', expected = 0) {
  total++;
  commands.add(['section', 'props', 'assets', 'workspace', 'links'].includes(args[0])
    ? args.slice(0, 2).join('.') : args[0]);
  try {
    const old = run(bins[0], files, args, input);
    assert.equal(old.status, expected, 'Unexpected baseline status ' + JSON.stringify(old.stdout));
    const current = run(bins[1], files, args, input);
    assert.deepEqual(current, old);
  } catch (error) {
    failed++;
    console.error(JSON.stringify(args), error.message.slice(0, 1800));
  }
}

try {
  const file = '笔记 🙌.md';
  const doc = '\uFEFF---\r\ntitle: 文档\r\n---\n'
    + '# **你好** [MD Kit](./readme.md) ##\n\n'
    + '一段 e\u0301 👨‍👩‍👧‍👦\n\n'
    + '<!--\n# hidden\n-->\n\n'
    + '~~~js\n# ignored\n~~~\n\n$$\n## ignored\n$$\n\n'
    + '> quote\ncontinued\n\n1) item\n  - nested\n\n- more\n\n'
    + '| table | x |\n| --- | :---: |\n| 文本 | value |\n\n'
    + 'Next\nline\n===\n\n## `Code`\nold\n### Child\nchild\n## `Code`\nlast';
  const files = { [file]: doc };
  for (const command of ['read', 'stats', 'outline']) compare(files, [command, file]);
  compare(files, ['section', 'get', file, '--heading', 'Next line']);
  compare(files, ['section', 'get', file, '--heading', 'Code'], '', 1);
  compare(files, ['section', 'get', file, '--heading', 'missing'], '', 1);
  const line = String(doc.split('## `Code`')[0].split('\n').length);
  compare(files, ['section', 'get', file, '--line', line]);
  const replace = ['section', 'replace', file, '--line', line, '--stdin', '--diff'];
  compare(files, replace, '更新\r\nnext');
  compare(files, replace, '~~~\n', 2);
  compare(files, [...replace, '--dry-run'], '更新\n');
  compare({ [file]: '# End' }, ['section', 'replace', file, '--heading', 'End', '--text', 'tail']);
  compare({ [file]: '' }, ['stats', file]);
  compare({ [file]: Buffer.from([0xff, 0xfe, 1]) }, ['read', file], '', 1);
  compare({}, ['read', '../other.md'], '', 1);
  compare({}, ['read', file], '', 1);
  const create = ['create', file, '--title', '题目', '--stdin', '--diff'];
  compare({}, create, '内容\r\n正文');
  compare({}, [...create, '--dry-run'], '内容\r\n正文');
  compare(files, create, '', 1);
  compare(files, ['write', file, '--if-match', 'stale', '--stdin'], 'content', 3);
  const longDoc = Array.from({ length: 68 }, (_, i) => 'line ' + i + '\n').join('');
  const preview = ['write', file, '--if-match', hash(longDoc), '--stdin', '--dry-run', '--diff'];
  compare({ [file]: longDoc }, preview, 'X\n'.repeat(2049) + longDoc);
  compare({ [file]: longDoc }, preview, 'X\n'.repeat(1100) + longDoc + 'Y\n'.repeat(1100));
  for (const [before, after] of [
    ['\uFEFFa\r\nb\r\nc\n', 'a\nnew\nb\nc\n'],
    ['a\rb\rc', 'a\nb\nc'],
    ['α\r\nβ\r\nγ', 'α\nγ'],
    ['one\r\ntwo\none\r\n', 'one\none\nnew\n'],
    ['a\nb', 'a\nb\n'],
    ['', '首行\n'],
    ['\uFEFFmixed\r\nend\n', ''],
  ]) {
    compare({ [file]: before }, ['write', file, '--if-match', hash(before), '--stdin', '--diff'], after);
  }

  const yaml = { [file]: '\uFEFF---\r\n# doc\r\ntitle: \'old\' # note\r\nrate: 1.000000000000000000001\r\n'
    + 'tags:\r\n  - one # item\r\n  - two\r\nmeta: {x: 1.25, data: [A,B]}\r\n---\n\n# 章节\r\n' };
  compare(yaml, ['props', 'validate', file]);
  compare(yaml, ['props', 'get', file]);
  compare(yaml, ['props', 'get', file, 'title']);
  compare(yaml, ['props', 'get', file, 'missing'], '', 1);
  compare(yaml, ['props', 'remove', file, 'title', '--diff']);
  compare(yaml, ['props', 'remove', file, 'tags']);
  compare(yaml, ['props', 'set', file, 'title', '中文 🙌', '--dry-run', '--diff']);
  for (const [key, type, input, status] of [
    ['title', 'text', '新版 🎉'], ['tags', 'list', '["一","二"]'],
    ['new', 'list', '["true","a,b"]'], ['finished', 'boolean', 'false'],
    ['start', 'date', '2024-02-29'], ['weight', 'number', '0.0012300e+02'],
    ['name', 'text', 'true'], ['text', 'text', 'line one\nline two'],
    ['precise', 'number', '1.000000000000000000001', 2],
    ['date', 'date', '2025-02-29', 2], ['flag', 'boolean', '1', 2],
    ['list', 'list', '[1, 2]', 2],
  ]) compare(yaml, ['props', 'set', file, key, '--type', type, '--stdin'], input, status);
  for (const raw of ['a: 1\na: 2', 'a: [missing', 'a: &base [1]\nb: *base', '- list',
    'title: "unclosed', 'title: {x: y', 'a:\n\tb: c', 'x: 9007199254740992', 'value: !!str hello']) {
    compare({ [file]: '---\n' + raw + '\n---\nbody' }, ['props', 'validate', file], '', 1);
  }
  compare({ [file]: '---\nname: unfinished' }, ['props', 'set', file, 'name', 'x'], '', 1);
  compare({ [file]: '---\n{title: old, tags: [A,B]}\n---' }, ['props', 'set', file, 'published', 'true', '--type', 'boolean']);
  compare({ [file]: '\n\n# title\n' }, ['props', 'set', file, 'title', '新文档']);
  compare({ [file]: '---\ntitle: doc\n---\n\n# body' }, ['props', 'remove', file, 'title']);
  compare({ [file]: '---\n# note\ntitle: "old" # comment\n---' }, ['props', 'set', file, 'title', 'new']);
  compare({ [file]: '---\ntext: |+\n  retained\n\n---\nbody' }, ['props', 'get', file]);
  compare({ [file]: '---\ntags: [a,b] # keep\n---\nbody' }, ['props', 'set', file, 'tags', '["x","true"]', '--type', 'list']);

  const workspace = {
    'a.md': '---\nlink: "[x](missing)"\n---\n![ok](<my pic.png>) ![bad](missing.png)\n'
      + '[good](dir/b.md#section) [bad](%ZZ) [web](https://example.org) [remote](%5C%5Cremote%5Cshare)\n'
      + '![entity](my&amp;b.png) ![skip](\\\\remote\\share.png) ![empty](<>)\n'
      + '~~~\n![skip](ignored)\n~~~\n[ref]:\n  another.md\n',
    'dir/b.md': 'needle\n'.repeat(101), '.ignore.md': 'hidden', 'my pic.png': Buffer.from([1, 2, 3]),
  };
  compare(workspace, ['assets', 'list', 'a.md']);
  compare(workspace, ['assets', 'add', 'a.md', 'my pic.png', '--dir', 'my images']);
  compare(workspace, ['links', 'check', '.']);
  compare(workspace, ['workspace', 'tree']);
  compare(workspace, ['workspace', 'tree', '--all']);
  compare(workspace, ['search', 'Needle']);

  for (const flags of [[], ['--allow-write'], ['--allow-app'], ['--allow-write', '--allow-app']]) {
    const original = await mcpSnapshot(bins[0], flags);
    const migrated = await mcpSnapshot(bins[1], flags);
    assert.deepEqual(migrated, original);
    console.log('MCP parity: ' + original.tools.length + ' tools and read response matched');
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
console.log('CLI parity: ' + (total - failed) + '/' + total + ' matched across ' + commands.size + ' commands');
if (failed) process.exitCode = 1;
