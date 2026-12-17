import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export class CommandError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export function failure(e: unknown) {
  const err = e as NodeJS.ErrnoException;
  const codes: Record<string, string> = {
    ENOENT: 'NOT_FOUND', EACCES: 'PERMISSION_DENIED', EPERM: 'PERMISSION_DENIED',
    EISDIR: 'INVALID_ARGUMENT', EEXIST: 'ALREADY_EXISTS',
  };
  return { ok: false, error: {
    code: e instanceof CommandError ? e.code : codes[err?.code ?? ''] ?? 'IO_ERROR',
    message: e instanceof Error ? e.message : String(e),
  } };
}

export function invalid(message: string): never {
  throw new CommandError('INVALID_ARGUMENT', message);
}

export function utf8(bytes: Uint8Array) {
  // Retain a possible BOM for exact-byte comparisons on save.
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new CommandError('INVALID_ENCODING', 'Input must be UTF-8'); }
}

export function rootDirectory(input: string) {
  const root = realpathSync(input);
  if (!lstatSync(root).isDirectory()) invalid('Expected a directory: ' + input);
  return root;
}

export function within(root: string, path: string) {
  if (!root) return; // Direct CLI without --root. MCP always supplies a canonical root.
  const rel = relative(root, path);
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) {
    throw new CommandError('OUTSIDE_ROOT', 'Path outside workspace: ' + path);
  }
}

export function existingPath(root: string, input: string) {
  const path = resolve(root, input);
  within(root, path);
  const canonical = realpathSync(path);
  within(root, canonical);
  return canonical;
}

// Resolve both lexical and on-disk parents. Never follow a final symlink for edits.
export function filePath(root: string, input: string, create = false) {
  if (input.includes('\0') || (process.platform === 'win32' && input.replace(/^[a-z]:/i, '').includes(':'))) {
    invalid('Invalid path');
  }
  const path = resolve(root, input);
  within(root, path);
  const parent = realpathSync(dirname(path));
  within(root, parent);
  const target = join(parent, basename(path));
  const stat = lstatSync(target, { throwIfNoEntry: false });
  if (create) {
    if (stat) throw new CommandError('ALREADY_EXISTS', target);
  } else {
    if (!stat) throw new CommandError('NOT_FOUND', target);
    if (!stat.isFile()) invalid('Expected a regular file: ' + input);
    within(root, realpathSync(target));
  }
  return target;
}

export function documentPath(root: string, input: string, create = false) {
  if (!/\.(?:md|markdown|mdx|mdown|mkd|txt)$/i.test(input)) invalid('Unsupported document extension');
  return filePath(root, input, create);
}

export function subdirectory(root: string, input = '.') {
  const canonical = existingPath(root, input);
  if (!lstatSync(canonical).isDirectory()) invalid('Expected a directory: ' + input);
  return canonical;
}

function decodeReply(line: string) {
  const data = JSON.parse(line);
  if (data?.ok === false && data.error?.code) throw new CommandError(data.error.code, data.error.message);
  if (data?.ok !== true) throw new CommandError('PROTOCOL_ERROR', 'Invalid MD Kit response');
  return data as Record<string, unknown>;
}

export function native(request: Record<string, unknown>) {
  const name = process.platform === 'win32' ? 'mdkit-fs.exe' : 'mdkit-fs';
  const executable = process.versions.bun ? join(dirname(process.execPath), name)
    : join(import.meta.dirname, 'native', 'target', 'debug', name);
  const result = spawnSync(executable, [], {
    windowsHide: true, encoding: 'utf8', input: JSON.stringify(request), maxBuffer: 64 * 1024 * 1024,
  });
  if ((result.error as NodeJS.ErrnoException)?.code === 'ENOENT') {
    throw new CommandError('NATIVE_UNAVAILABLE', 'Missing mdkit-fs. Run pnpm cli:native or reinstall the CLI bundle.');
  }
  if (result.error) throw result.error;
  if (result.status !== 0) throw new CommandError('NATIVE_ERROR', result.stderr.trim() || 'mdkit-fs failed');
  return decodeReply(result.stdout);
}

const unavailable = () => new CommandError('APP_UNAVAILABLE', 'Start the MD Kit desktop app with CLI support first.');
const limit = 8 * 1024 * 1024;

export async function desktop(method: string, params: Record<string, unknown>) {
  const dir = join(homedir(), '.mdkit');
  let session;
  try { session = JSON.parse(readFileSync(join(dir, 'desktop.json'), 'utf8')); }
  catch { throw unavailable(); }
  const { endpoint, token } = session ?? {};
  const pipe = '\\\\.\\pipe\\mdkit-';
  if (typeof endpoint !== 'string' || typeof token !== 'string' || !token ||
    !(process.platform === 'win32'
      ? endpoint.startsWith(pipe) && /^[a-f0-9]{32}$/.test(endpoint.slice(pipe.length))
      : dirname(endpoint) === dir && /^[a-f0-9]{32}\.sock$/.test(basename(endpoint)))) throw unavailable();
  const request = JSON.stringify({ token, id: randomUUID(), method, params }) + '\n';
  if (Buffer.byteLength(request) > limit) invalid('App request exceeds 8 MiB');
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const socket = connect(endpoint);
    const chunks: Buffer[] = [];
    let size = 0;
    const timeout = setTimeout(() => {
      reject(new CommandError('APP_TIMEOUT', 'No reply. Check editor state before retrying.'));
      socket.destroy();
    }, 15000);
    socket.once('connect', () => socket.write(request));
    socket.once('error', () => reject(unavailable()));
    socket.once('close', () => {
      clearTimeout(timeout);
      reject(unavailable());
    });
    socket.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new CommandError('PROTOCOL_ERROR', 'App response exceeds 8 MiB'));
        socket.destroy();
        return;
      }
      chunks.push(chunk);
      if (chunk.includes(10)) {
        try { resolve(decodeReply(utf8(Buffer.concat(chunks)))); }
        catch (err) { reject(err); }
        socket.destroy();
      }
    });
  });
}
