import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const command = process.env.MDKIT_TEST_BIN ? resolve(process.env.MDKIT_TEST_BIN) : process.execPath;
const prefix = process.env.MDKIT_TEST_BIN ? [] : [resolve('cli/index.ts')];
function fixture(t) {
  const temp = mkdtempSync(join(tmpdir(), 'mdkit-cli-'));
  const root = join(temp, '文档 dir');
  mkdirSync(root);
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const path = name => join(root, name);
  const write = (name, data) => writeFileSync(path(name), data);
  const read = name => readFileSync(path(name), 'utf8');
  function cli(args, input = '', expected = 0) {
    const child = spawnSync(command, [...prefix, ...args, '--json', '--root', root],
      { cwd: temp, env: { ...process.env, HOME: temp, USERPROFILE: temp }, timeout: 10000, input, encoding: 'utf8' });
    assert.equal(child.status, expected, JSON.stringify({ args, stderr: child.stderr, stdout: child.stdout }));
    const result = JSON.parse(child.stdout);
    assert.equal(result.ok, !expected);
    return result;
  }
  async function mcp(...flags) {
    const client = new Client({ name: 'mdkit-test', version: '1' });
    await client.connect(new StdioClientTransport({ command, args: [...prefix, 'mcp', 'serve', '--root', root, ...flags] }));
    t.after(() => client.close());
    return client;
  }
  return { path, read, write, cli, mcp, root };
}

test('localized help and errors keep JSON usage and command IDs stable', () => {
  const run = (lang, ...args) => spawnSync(command, [...prefix, ...args], {
    env: { ...process.env, LC_ALL: lang }, timeout: 10000, encoding: 'utf8',
  });
  for (const [lang, expected] of [['zh_CN.UTF-8', '读取'], ['zh-HK', '讀取'], ['en', 'Read saved']]) {
    const help = run(lang, 'read', '--help');
    assert.equal(help.status, 0, help.stderr);
    assert.ok(help.stdout.includes(expected));
    const schema = JSON.parse(run(lang, 'schema', 'read', '--json').stdout);
    assert.equal(schema.name, 'read');
    assert.match(schema.description, /Read saved/);
  }
  const error = run('zh-TW', 'unknown');
  assert.equal(error.status, 2);
  assert.match(error.stderr, /INVALID_ARGUMENT: 未知命令，請執行/);
});

test('discovery and JSON usage errors', t => {
  const { cli } = fixture(t);
  const caps = cli(['capabilities']);
  assert.ok(caps.commands.some(c => c.name === 'app.selection'));
  const schema = cli(['schema', 'section.replace']);
  assert.equal(schema.stdin, 'text');
  assert.equal(schema.inputSchema.properties.line.type, 'integer');
  for (const args of [['wrong'], ['read'], ['create', 'new.md', '--dry-rum'], ['read', 'x.md', '--diff'],
    ['props', 'get', 'x.md', '--stdin'], ['section', 'get', 'x.md', '--line', 'abc']]) {
    assert.equal(cli(args, '', 2).error.code, 'INVALID_ARGUMENT');
  }
});

test('UTF-8 stdin, new file, guarded write and exact character count', t => {
  const { cli, read, write } = fixture(t);
  const file = '新文档.md';
  const create = ['create', file, '--title', '标题', '--stdin'];
  assert.equal(cli(create, '🙌').written, true);
  assert.equal(read(file), '# 标题\n\n🙌');
  assert.equal(cli(create, 'bad', 1).error.code, 'ALREADY_EXISTS');
  assert.equal(cli(['stats', file]).characters, 7);
  const { hash } = cli(['read', file]);
  assert.equal(cli(['write', file, '--text', 'missing hash'], '', 2).error.code, 'INVALID_ARGUMENT');
  const args = ['write', file, '--if-match', hash, '--stdin'];
  assert.equal(cli(args, '新文本\n').changed, true);
  assert.equal(cli(args, 'stale', 3).error.code, 'DOCUMENT_CONFLICT');
  assert.equal(read(file), '新文本\n');
  write(file, Buffer.from([255, 254, 1]));
  assert.equal(cli(['read', file], '', 1).error.code, 'INVALID_ENCODING');
});

test('YAML preview, typed properties, preservation of bytes and stale hashes', t => {
  const { cli, read, write } = fixture(t);
  const raw = '\uFEFF---\r\nstatus: draft # note\r\nextra: [1,2]\r\n---\n# Intro\r\n';
  write('a.md', raw);
  const { hash } = cli(['props', 'get', 'a.md']);
  const update = ['props', 'set', 'a.md', 'status', 'done', '--if-match', hash];
  const preview = cli([...update, '--dry-run', '--diff']);
  assert.equal(preview.hash, hash);
  assert.equal(preview.written, false);
  assert.match(preview.diff, /\+status: done # note/);
  assert.equal(read('a.md'), raw);
  assert.equal(cli(update).hash, preview.nextHash);
  assert.equal(read('a.md'), raw.replace('draft', 'done'));
  assert.equal(cli(update, '', 3).error.code, 'DOCUMENT_CONFLICT');
  cli(['props', 'set', 'a.md', 'tags', '--type', 'list', '--stdin'], '["一","two"]');
  assert.deepEqual(cli(['props', 'get', 'a.md', 'tags']).value, ['一', 'two']);
  cli(['props', 'remove', 'a.md', 'tags']);
  assert.equal(cli(['props', 'get', 'a.md', 'tags'], '', 1).error.code, 'PROPERTY_NOT_FOUND');
  assert.equal(cli(['props', 'set', 'a.md', 'flag', '123', '--type', 'boolean'], '', 2).error.code, 'INVALID_ARGUMENT');
  write('bad.md', '---\na: 1\na: 2\n---\n');
  assert.equal(cli(['props', 'validate', 'bad.md'], '', 1).error.code, 'INVALID_FRONTMATTER');
  const unfinished = '---\nstatus: draft\n# Heading\n';
  write('bad.md', unfinished);
  assert.equal(cli(['props', 'set', 'bad.md', 'status', 'done'], '', 1).error.code, 'INVALID_FRONTMATTER');
  assert.equal(read('bad.md'), unfinished);
});

test('sections use real Markdown boundaries and never silently choose a duplicate', t => {
  const { cli, read, write } = fixture(t);
  const original = 'Title\n=====\n\n~~~\n## fake\n~~~\n## Topic\nold\n### Child\ntext\n## Topic\nend';
  write('a.md', original);
  const { headings } = cli(['outline', 'a.md']);
  assert.deepEqual(headings.map(h => h.line), [1, 7, 9, 11]);
  assert.equal(cli(['section', 'get', 'a.md', '--heading', 'Topic'], '', 1).error.code, 'AMBIGUOUS_HEADING');
  assert.equal(cli(['section', 'get', 'a.md', '--line', '7']).content, 'old\n### Child\ntext\n');
  const replace = ['section', 'replace', 'a.md', '--line', '7', '--stdin'];
  assert.equal(cli(replace, '~~~\n', 2).error.code, 'INVALID_ARGUMENT');
  assert.equal(read('a.md'), original);
  cli(replace, '更新');
  assert.equal(read('a.md'), original.replace('old\n### Child\ntext', '更新'));
  cli(['section', 'replace', 'a.md', '--heading', 'Title', '--text', 'hello']);
  assert.equal(read('a.md'), 'Title\n=====\nhello');
});

test('workspace ignores hidden entries, lists assets, returns explicit truncation and local link issues', t => {
  const { cli, write, read } = fixture(t);
  write('a.md', '![ok](./images/my_pic.png)\n[失效](missing.md)\n~~~\n![skip](bad)\n~~~\n[web](https://example.org)\n'
    + '[folder](./images/) [skip](%5C%5Cremote%5Cshare)\n');
  write('.ignore.md', 'hidden');
  write('my pic.png', 'data');
  assert.deepEqual(cli(['workspace', 'tree']).tree.map(x => x.name), ['a.md']);
  const add = ['assets', 'add', 'a.md', 'my pic.png'];
  assert.equal(cli(add).link, './images/my_pic.png');
  assert.equal(read('images/my_pic.png'), 'data');
  assert.equal(cli(add, '', 1).error.code, 'ALREADY_EXISTS');
  assert.deepEqual(cli(['assets', 'list', 'a.md']).images.map(i => i.status), ['ok']);
  const links = cli(['links', 'check', '.']);
  assert.equal(links.checked, 3);
  assert.deepEqual(links.issues.map(i => i.url), ['missing.md']);
  write('b.md', 'needle\n'.repeat(101));
  const result = cli(['search', 'Needle']);
  assert.equal(result.truncated, true);
  assert.equal(result.hits.length, 100);
});

test('root enforces lexical and resolved paths, app does not fall back to disk', t => {
  const { cli, write, path } = fixture(t);
  write('../out.md', 'outside');
  symlinkSync(path('..'), path('link'), process.platform === 'win32' ? 'junction' : 'dir');
  for (const args of [['read', '../out.md'], ['create', 'link/new.md'], ['workspace', 'tree', 'link'],
    ['read', 'link/out.md'], ['links', 'check', '../out.md']]) {
    assert.equal(cli(args, '', 1).error.code, 'OUTSIDE_ROOT');
  }
  assert.equal(cli(['app', 'active'], '', 1).error.code, 'APP_UNAVAILABLE');
  assert.equal(cli(['app', 'save'], '', 2).error.code, 'INVALID_ARGUMENT');
});

test('MCP stdio discovery, fixed workspace and opt-in writes with required hash', async t => {
  const { mcp, write, read } = fixture(t);
  write('a.md', '# Title\nbody\n');
  const client = await mcp();
  const names = (await client.listTools()).tools.map(t => t.name);
  assert.ok(names.includes('mdkit_outline'));
  assert.ok(!names.includes('mdkit_app_active') && !names.includes('mdkit_write'));
  const outside = await client.callTool({ name: 'mdkit_read', arguments: { path: '../out.md' } });
  assert.equal(outside.isError, true);
  const result = await client.callTool({ name: 'mdkit_read', arguments: { path: 'a.md' } });
  assert.equal(result.structuredContent.content, read('a.md'));
  const appReader = await mcp('--allow-app');
  const readTools = (await appReader.listTools()).tools.map(t => t.name);
  assert.ok(readTools.includes('mdkit_app_active'));
  assert.ok(!readTools.includes('mdkit_app_save') && !readTools.includes('mdkit_app_replace_selection'));
  const editor = await mcp('--allow-write', '--allow-app');
  const tools = (await editor.listTools()).tools;
  assert.ok(tools.some(t => t.name === 'mdkit_app_active'));
  assert.ok(tools.find(t => t.name === 'mdkit_section_replace').inputSchema.required.includes('ifMatch'));
  const edit = { path: 'a.md', heading: 'Title', text: 'edited', ifMatch: result.structuredContent.hash };
  const request = { name: 'mdkit_section_replace', arguments: edit };
  assert.equal((await editor.callTool(request)).structuredContent.written, true);
  assert.equal(read('a.md'), '# Title\nedited');
  assert.equal((await editor.callTool(request)).isError, true);
});
