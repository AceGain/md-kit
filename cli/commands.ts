import { z } from 'zod';
import { characterCount } from '../src/lib/textCount.ts';
import { blocks, changeProperty, checkVersion, create, getProperties, normalize, publish, section, snapshot } from './documents.ts';
import { desktop, documentPath, invalid, native, subdirectory } from './io.ts';
import { checkLinks, images, importImage } from './links.ts';

type Output = Record<string, unknown>;
type Config = {
  positionals?: string[];
  write?: boolean;
  stdin?: string;
};
type Command = Config & {
  name: string;
  description: string;
  schema: z.ZodObject;
  execute: (input: unknown, root: string) => Promise<Output>;
};

function command<S extends z.ZodRawShape>(
  name: string, description: string, shape: S, options: Config,
  run: (args: z.infer<z.ZodObject<S>>, root: string) => Output | Promise<Output>,
): Command {
  const schema = z.strictObject(shape);
  return {
    ...options, name, description, schema,
    async execute(input, root) {
      const result = schema.safeParse(input);
      if (!result.success) invalid(result.error.issues.map(i => i.path.join('.') + ' ' + i.message).join(', '));
      return { ok: true, ...await run(result.data, root) };
    },
  };
}

const required = z.string().min(1);
const path = required.describe('Markdown document path');
const file = { positionals: ['path'] };
const line = z.int().positive().optional();
const dryRun = z.boolean().optional();
const preview = { dryRun, diff: z.boolean().optional() };
const change = { ...preview, ifMatch: required.optional().describe('Raw SHA-256 hash from a previous read') };
const selector = { path, heading: required.optional(), line };
const revision = { tabId: required, revision: z.int().nonnegative() };
const edit = { ...file, write: true, stdin: 'text' };

function read(root: string, input: { path: string; ifMatch?: string }) {
  const doc = snapshot(root, input.path);
  checkVersion(doc, input);
  return doc;
}

export const commands: Command[] = [
  command('read', 'Read saved Markdown (LF, without BOM) and its disk hash.', { path }, file,
    (a, root) => {
      const { path, hash, content } = snapshot(root, a.path);
      return { path, hash, content };
    }),
  command('outline', 'List headings with 1-based source lines.', { path }, file, (a, root) => {
    const { path, hash, content } = snapshot(root, a.path);
    return { path, hash, headings: blocks(content).headings };
  }),
  command('stats', 'Count Unicode code points, lines, headings and blocks.', { path }, file, (a, root) => {
    const { path, hash, content } = snapshot(root, a.path);
    const parsed = blocks(content);
    return { path, hash, characters: characterCount(content), lines: content ? content.split('\n').length : 0,
      headings: parsed.headings.length, blocks: parsed.blocks.length };
  }),
  command('create', 'Create a new file without overwriting. Optional title becomes an H1.',
    { path, title: required.optional(), text: z.string().optional(), ...preview }, edit, (a, root) => create(root, a)),
  command('write', 'Replace a whole document. Requires the hash returned by read.',
    { path, text: z.string(), ...change, ifMatch: required }, edit, (a, root) =>
      publish(read(root, a), normalize(a.text), a)),
  command('section.get', 'Get a section body including subsections by heading or line.', selector, file, (a, root) => {
    const { path, hash, content } = snapshot(root, a.path);
    const part = section(content, a);
    return { path, hash, heading: part.heading, content: part.content };
  }),
  command('section.replace', 'Replace the body including subsections. Preserve heading. Select by heading or line.',
    { ...selector, text: z.string(), ...change }, edit, (a, root) => {
      const doc = read(root, a);
      return publish(doc, section(doc.content, a).replace(a.text), a);
    }),
  command('props.get', 'Get one YAML field or all fields.', { path, key: required.optional() },
    { positionals: ['path', 'key'] }, (a, root) => {
      const { path, hash, content } = snapshot(root, a.path);
      return { path, hash, ...getProperties(content, a.key) };
    }),
  command('props.validate', 'Validate document properties for safe editing.', { path }, file, (a, root) => {
    const { path, hash, content } = snapshot(root, a.path);
    return { path, hash, valid: true, hasFrontmatter: getProperties(content).hasFrontmatter };
  }),
  command('props.set', 'Set one YAML field. Use a JSON array of strings for list values.',
    { path, key: required, value: z.string(), type: z.enum(['text', 'date', 'boolean', 'number', 'list']).optional(), ...change },
    { positionals: ['path', 'key', 'value'], write: true, stdin: 'value' }, (a, root) => {
      const doc = read(root, a);
      return publish(doc, changeProperty(doc.content, a.key, a.value, a.type), a);
    }),
  command('props.remove', 'Remove one YAML field.', { path, key: required, ...change },
    { positionals: ['path', 'key'], write: true }, (a, root) => {
      const doc = read(root, a);
      return publish(doc, changeProperty(doc.content, a.key), a);
    }),
  command('workspace.tree', 'List workspace documents. Include attachments with all.',
    { path: required.optional(), all: z.boolean().optional() }, file, (a, root) =>
      native({ method: 'tree', root: subdirectory(root, a.path), all: !!a.all })),
  command('search', 'Search saved documents case-insensitively. At most 100 results.',
    { query: required.trim().min(1), path: required.optional() }, { positionals: ['query'] }, (a, root) =>
      native({ method: 'search', root: subdirectory(root, a.path), query: a.query })),
  command('assets.list', 'List inline Markdown images and local file status.', { path }, file,
    (a, root) => images(root, a.path)),
  command('assets.add', 'Copy an image into a document subdirectory and return its link. Never overwrites.',
    { path, source: required, dir: required.optional(), filename: required.optional() },
    { positionals: ['path', 'source'], write: true }, (a, root) => importImage(root, a)),
  command('links.check', 'Check local Markdown links and images in a document or directory without network access.',
    { path: required }, file, (a, root) => checkLinks(root, a.path)),
  command('app.tabs', 'List live tabs in the running editor.', {}, {}, a => desktop('tabs', a)),
  command('app.active', 'Read the active tab including unsaved edits.', {}, {}, a => desktop('active', a)),
  command('app.selection', 'Read selected text and the identifiers needed for replacement.', {}, {},
    a => desktop('selection', a)),
  command('app.replace-selection', 'Replace the same selection in the active tab. Editor autosave applies.',
    { ...revision, selectionId: required, text: z.string(), dryRun }, { write: true, stdin: 'text' },
    a => desktop('replace-selection', a)),
  command('app.save', 'Save the specified revision of the active tab.', revision, { write: true },
    a => desktop('save', a)),
  command('app.open', 'Open a document in the running editor, optionally at a line.', { path, line },
    { ...file, write: true }, (a, root) => desktop('open', { ...a, path: documentPath(root, a.path) })),
  command('app.view', 'Change the active editor view.', { mode: z.enum(['source', 'split', 'preview']) },
    { positionals: ['mode'], write: true }, a => desktop('view', a)),
];

export function describe(cmd: Command) {
  const inputSchema = z.toJSONSchema(cmd.schema);
  return { name: cmd.name, description: cmd.description, readOnly: !cmd.write, positionals: cmd.positionals ?? [],
    stdin: cmd.stdin, inputSchema };
}
