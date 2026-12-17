#!/usr/bin/env node
import { cliText, commandHelp, setCliLanguage } from './i18n.ts';
import { parseArgs, type ParseArgsConfig } from 'node:util';
import pkg from '../package.json' with { type: 'json' };
import { commands, describe } from './commands.ts';
import { failure, invalid, rootDirectory, utf8 } from './io.ts';

const { version } = pkg;
const flags: NonNullable<ParseArgsConfig['options']> = {
  json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
  root: { type: 'string' }, stdin: { type: 'boolean' },
  'allow-app': { type: 'boolean' }, 'allow-write': { type: 'boolean' },
};
const parameters = new Map<string, { key: string; type: string }>();
const flag = (key: string) => key.replace(/[A-Z]/g, c => '-' + c.toLowerCase());

for (const { schema } of commands) {
  for (const [key, field] of Object.entries(schema.shape)) {
    const type = field.isOptional() ? field.unwrap().type : field.type;
    const name = flag(key);
    parameters.set(name, { key, type });
    flags[name] = { type: type === 'boolean' ? 'boolean' : 'string' };
  }
}

function usage(command: typeof commands[number]) {
  const { positionals = [], schema } = command;
  const args = Object.entries(schema.shape).map(([key, field]) => {
    const name = flag(key);
    const label = positionals.includes(key) ? '<' + key + '>'
      : '--' + name + (parameters.get(name)?.type === 'boolean' ? '' : ' <value>');
    return field.isOptional() ? '[' + label + ']' : label;
  });
  return 'mdkit ' + command.name.replace('.', ' ') + ' ' + args.join(' ') +
    (command.stdin ? cliText($ => $.stdin, { field: command.stdin }) : '');
}

function print(result: unknown, json: boolean) {
  if (typeof result === 'string' && !json) process.stdout.write(result);
  else process.stdout.write(JSON.stringify(result, null, json ? undefined : 2) + '\n');
}

function argumentsOf(args: string[]) {
  try {
    const parsed = parseArgs({ args, options: flags, allowPositionals: true, tokens: true });
    const seen = new Set<string>();
    for (const token of parsed.tokens) if (token.kind === 'option') {
      if (seen.has(token.name)) invalid(cliText($ => $.duplicate, { field: '--' + token.name }));
      seen.add(token.name);
    }
    return parsed;
  } catch (e) {
    invalid((e as Error).message);
  }
}

async function main(args: string[]) {
  const { positionals, values } = argumentsOf(args);
  const json = !!values.json;
  if (values.version) return print(json ? { ok: true, version } : version + '\n', json);
  const [first, second] = positionals;
  const meta = first === 'schema' || first === 'capabilities';
  if (!first || first === 'help' || (meta && !second)) {
    if (json || meta) return print({ ok: true, version, commands: commands.map(describe) }, json);
    return print([
      'MD Kit ' + version + '  |  mdkit <command> [--root DIR] [--json]',
      ...commands.map(c => '  ' + usage(c)),
      '  mdkit capabilities | schema [command] | --version',
      '  mdkit mcp serve [--root DIR] [--allow-write] [--allow-app]',
      cliText($ => $.edits),
      cliText($ => $.help) + '\n',
    ].join('\n'), false);
  }
  if (first === 'mcp' && second === 'serve') {
    if (positionals.length !== 2 || Object.keys(values).some(k => !['root', 'allow-write', 'allow-app', 'help'].includes(k))) {
      invalid(cliText($ => $.flags));
    }
    if (values.help) return print('mdkit mcp serve [--root DIR] [--allow-write] [--allow-app]\n', false);
    const { serve } = await import('./mcp.ts');
    return serve(rootDirectory(String(values.root ?? '.')), version, !!values['allow-write'], !!values['allow-app']);
  }
  if (values['allow-write'] || values['allow-app']) invalid(cliText($ => $.permissions));
  if (meta) positionals.shift();
  const head = positionals.shift()!;
  const command = commands.find(c => c.name === head) ??
    commands.find(c => c.name === head + '.' + positionals[0]);
  if (command && command.name !== head) positionals.shift();
  if (!command) {
    const group = commands.filter(c => c.name.startsWith(head + '.'));
    if (group.length && values.help) return print(group.map(usage).join('\n') + '\n', json);
    invalid(cliText($ => $.unknown));
  }
  if (meta || values.help) {
    return print(meta || json ? { ok: true, ...describe(command), usage: usage(command) }
      : usage(command) + '\n' + commandHelp(command.name) + '\n', json);
  }
  const input: Record<string, unknown> = {};
  for (const [index, value] of positionals.entries()) {
    const key = command.positionals?.[index];
    if (!key) invalid(cliText($ => $.argument));
    input[key] = value;
  }
  for (const [name, value] of Object.entries(values)) {
    const option = parameters.get(name);
    if (!option) continue;
    if (Object.hasOwn(input, option.key)) invalid(cliText($ => $.duplicate, { field: option.key }));
    input[option.key] = option.type === 'number' ? Number(value) : value;
  }
  if (values.stdin) {
    const key = command.stdin;
    if (!key || Object.hasOwn(input, key) || process.stdin.isTTY) invalid(cliText($ => $.pipe));
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    input[key] = utf8(Buffer.concat(chunks)).replace(/^\uFEFF/, '');
  }
  const root = values.root === undefined ? '' : rootDirectory(String(values.root));
  const result = await command.execute(input, root);
  if (!json && typeof result.content === 'string') return print(result.content, false);
  if (!json && typeof result.diff === 'string') return print(result.diff, false);
  print(result, json);
}

const args = process.argv.slice(2);
// Machine-readable descriptions and usage keep the English protocol vocabulary.
setCliLanguage(args.includes('--json') || ['schema', 'capabilities', 'mcp'].includes(args[0]));
main(args).catch(e => {
  const result = failure(e);
  if (args.includes('--json')) print(result, true);
  else process.stderr.write(result.error.code + ': ' + result.error.message + '\n');
  process.exitCode = result.error.code === 'INVALID_ARGUMENT' ? 2 :
    result.error.code === 'DOCUMENT_CONFLICT' ? 3 : 1;
});
