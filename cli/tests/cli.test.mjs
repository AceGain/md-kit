import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const command = resolve(process.env.MDKIT_TEST_BIN ??
  join('target', 'debug', process.platform === 'win32' ? 'mdkit-cli.exe' : 'mdkit-cli'));
function fixture(t) {
  // Keep Unix domain socket names below the OS length limit on macOS.
  const temp = mkdtempSync(join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'mdkit-cli-'));
  const root = join(temp, '文档 dir');
  mkdirSync(root);
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const path = name => join(root, name);
  const write = (name, data) => writeFileSync(path(name), data);
  const read = name => readFileSync(path(name), 'utf8');
  const env = { ...process.env, HOME: temp, USERPROFILE: temp };
  function cli(args, input = '', expected = 0) {
    const child = spawnSync(command, [...args, '--json', '--root', root],
      { cwd: temp, env, timeout: 10000, input, encoding: 'utf8' });
    assert.equal(child.status, expected, JSON.stringify({ args, stderr: child.stderr, stdout: child.stdout }));
    const result = JSON.parse(child.stdout);
    assert.equal(result.ok, !expected);
    return result;
  }
  async function mcp(...flags) {
    const client = new Client({ name: 'mdkit-test', version: '1' });
    await client.connect(new StdioClientTransport({
      command, args: ['mcp', ...flags, '--root', root], env: { HOME: temp, USERPROFILE: temp },
    }));
    t.after(() => client.close());
    return client;
  }
  return { path, read, write, cli, mcp, root, temp, env };
}

test('localized help and errors keep JSON usage and command IDs stable', () => {
  const run = (lang, ...args) => spawnSync(command, args, {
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
  assert.equal(caps.commands.length, 23);
  assert.ok(caps.commands.some(c => c.name === 'app.selection'));
  const schema = cli(['schema', 'section.replace']);
  assert.equal(schema.stdin, 'text');
  assert.equal(schema.inputSchema.properties.line.type, 'integer');
  for (const args of [['wrong'], ['read'], ['create', 'new.md', '--dry-rum'], ['read', 'x.md', '--diff'],
    ['props', 'get', 'x.md', '--stdin'], ['section', 'get', 'x.md', '--line', 'abc'],
    ['read', 'x.md', '--path', 'x.md'], ['read', '--path', 'x.md', '--path', 'y.md'],
    ['read', 'x.md', '--allow-write'], ['mcp', 'serve', '--dry-run']]) {
    assert.equal(cli(args, '', 2).error.code, 'INVALID_ARGUMENT');
  }
});

test('plain text keeps exact newlines, bare flags and invalid byte streams are rejected', t => {
  const { cli, root } = fixture(t);
  cli(['create', 'a.md', '--stdin'], '\uFEFF正文\r\n行尾无换行');
  const plain = spawnSync(command, ['read', 'a.md', '--root', root], { encoding: 'utf8', timeout: 10000 });
  assert.equal(plain.status, 0);
  assert.equal(plain.stdout, '正文\n行尾无换行');
  assert.equal(plain.stderr, '');
  assert.equal(cli(['create', 'b.md', '--stdin'], Buffer.from([0xff, 0xfe]), 1).error.code, 'INVALID_ENCODING');
  assert.equal(cli(['create', 'b.md', '--text', '--stdin'], '', 2).error.code, 'INVALID_ARGUMENT');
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

test('CLI and MCP authenticate to the editor and forward live state and revisions', async t => {
  const { path, write, root, temp, env, mcp } = fixture(t);
  write('a.md', 'disk');
  const dir = join(temp, '.mdkit');
  mkdirSync(dir);
  const id = randomUUID().replaceAll('-', '');
  const token = randomUUID();
  const endpoint = process.platform === 'win32' ? '\\\\.\\pipe\\mdkit-' + id : join(dir, id + '.sock');
  const calls = [];
  const server = createServer(socket => {
    let frame = '';
    socket.setEncoding('utf8').on('data', chunk => {
      frame += chunk;
      if (!frame.includes('\n')) return;
      const request = JSON.parse(frame);
      calls.push(request);
      const reply = request.method === 'active'
        ? { ok: true, content: 'unsaved 文本' }
        : { ok: true, accepted: true };
      socket.end(JSON.stringify(reply) + '\n');
    });
  });
  server.listen(endpoint);
  await once(server, 'listening');
  t.after(() => server.close());
  writeFileSync(join(dir, 'desktop.json'), JSON.stringify({ endpoint, token }));
  const run = async (...args) => (await promisify(execFile)(command, ['app', ...args, '--root', root],
    { cwd: temp, env, timeout: 10000 })).stdout;
  assert.equal(await run('active'), 'unsaved 文本');
  await run('open', 'a.md', '--line', '7');
  const editor = await mcp('serve', '--allow-app', '--allow-write');
  const edit = { tabId: 'a', revision: 0, selectionId: 's', text: '新内容\n', dryRun: true };
  const result = await editor.callTool({ name: 'mdkit_app_replace_selection', arguments: edit });
  assert.equal(result.structuredContent.accepted, true);
  assert.deepEqual(calls.map(c => c.method), ['active', 'open', 'replace-selection']);
  assert.ok(calls.every(c => c.token === token));
  assert.equal(new Set(calls.map(c => c.id)).size, calls.length);
  assert.deepEqual(calls[1].params, { path: realpathSync(path('a.md')), line: 7 });
  assert.deepEqual(calls[2].params, edit);
});

test('MCP 2026-07-28 inline metadata supports direct discovery and calls', { timeout: 15000 }, async t => {
  const { write, root, env } = fixture(t);
  write('a.md', '文档');
  const server = spawn(command, ['mcp', '--root', root], { env, timeout: 10000, windowsHide: true });
  t.after(() => server.kill());
  const stdout = createInterface({ input: server.stdout });
  const lines = stdout[Symbol.asyncIterator]();
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientInfo': { name: 'mdkit-test', version: '1' },
    'io.modelcontextprotocol/clientCapabilities': {},
  };
  async function request(id, method, params = {}) {
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params: { _meta, ...params } }) + '\n');
    const response = JSON.parse((await lines.next()).value);
    assert.equal(response.id, id);
    assert.equal(response.error, undefined);
    return response.result;
  }
  const discovered = await request(1, 'server/discover');
  assert.equal(discovered._meta['io.modelcontextprotocol/serverInfo'].name, 'mdkit');
  assert.ok(discovered.supportedVersions.includes('2025-11-25'));
  assert.equal((await request(2, 'tools/list')).tools.length, 10);
  const read = await request(3, 'tools/call', { name: 'mdkit_read', arguments: { path: 'a.md' } });
  assert.equal(read.structuredContent.content, '文档');
  const done = once(server, 'close');
  server.stdin.end();
  const [code] = await done;
  assert.equal(code, 0);
});

test('MCP stdio discovery, fixed workspace and opt-in writes with required hash', async t => {
  const { mcp, write, read } = fixture(t);
  write('a.md', '# Title\nbody\n');
  const client = await mcp('serve');
  const names = (await client.listTools()).tools.map(t => t.name);
  assert.equal(names.length, 10);
  assert.ok(names.includes('mdkit_outline'));
  assert.ok(!names.includes('mdkit_app_active') && !names.includes('mdkit_write'));
  for (const name of ['mdkit_app_active', 'mdkit_write']) {
    assert.equal((await client.callTool({ name, arguments: {} })).isError, true);
  }
  const override = await client.callTool({ name: 'mdkit_read', arguments: { path: 'a.md', root: '..' } });
  assert.equal(override.isError, true);
  const outside = await client.callTool({ name: 'mdkit_read', arguments: { path: '../out.md' } });
  assert.equal(outside.isError, true);
  const result = await client.callTool({ name: 'mdkit_read', arguments: { path: 'a.md' } });
  assert.equal(result.structuredContent.content, read('a.md'));
  const appReader = await mcp('--allow-app');
  const readTools = (await appReader.listTools()).tools.map(t => t.name);
  assert.equal(readTools.length, 13);
  assert.ok(readTools.includes('mdkit_app_active'));
  assert.ok(!readTools.includes('mdkit_app_save') && !readTools.includes('mdkit_app_replace_selection'));
  const diskWriter = await mcp('--allow-write');
  const diskTools = (await diskWriter.listTools()).tools;
  assert.equal(diskTools.length, 16);
  assert.ok(diskTools.every(tool => !tool.name.startsWith('mdkit_app_')));
  for (const [name, args] of [
    ['mdkit_write', { path: 'a.md', text: 'changed' }],
    ['mdkit_section_replace', { path: 'a.md', heading: 'Title', text: 'changed' }],
    ['mdkit_props_set', { path: 'a.md', key: 'status', value: 'draft' }],
    ['mdkit_props_remove', { path: 'a.md', key: 'status' }],
  ]) {
    const tool = diskTools.find(t => t.name === name);
    assert.ok(tool.inputSchema.required.includes('ifMatch'));
    assert.equal(tool.annotations.readOnlyHint, false);
    const invalid = await diskWriter.callTool({ name, arguments: args });
    assert.equal(invalid.isError, true);
    assert.match(invalid.content[0].text, /ifMatch/);
    assert.equal(read('a.md'), '# Title\nbody\n');
  }
  const editor = await mcp('--allow-write', '--allow-app');
  const tools = (await editor.listTools()).tools;
  assert.equal(tools.length, 23);
  assert.ok(tools.some(t => t.name === 'mdkit_app_active'));
  assert.ok(tools.find(t => t.name === 'mdkit_section_replace').inputSchema.required.includes('ifMatch'));
  const edit = { path: 'a.md', heading: 'Title', text: 'edited', ifMatch: result.structuredContent.hash };
  const request = { name: 'mdkit_section_replace', arguments: edit };
  assert.equal((await editor.callTool(request)).structuredContent.written, true);
  assert.equal(read('a.md'), '# Title\nedited');
  assert.equal((await editor.callTool(request)).isError, true);
});
