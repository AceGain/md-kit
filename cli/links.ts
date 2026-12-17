import { parser } from '@lezer/markdown';
import { lstatSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { parseFrontmatter } from '../src/lib/frontmatter.ts';
import { snapshot } from './documents.ts';
import { CommandError, documentPath, existingPath, filePath, native } from './io.ts';

type Listing = { tree: { kind: string; path: string; children?: Listing }[]; truncated: boolean };

function* documents(listing: Listing): Generator<string> {
  for (const entry of listing.tree) {
    if (entry.children) yield* documents(entry.children);
    else if (entry.kind === 'document') yield entry.path;
  }
}

function inspect(root: string, path: string, text: string) {
  const { body } = parseFrontmatter(text, false);
  const links: { path: string; line: number; url: string; image: boolean; status: string }[] = [];
  let line = 1;
  let index = 0;
  parser.parse(body).iterate({ enter(node) {
    if (node.name !== 'URL') return;
    const url = body.slice(node.from, node.to).replace(/^<(.*)>$/, '$1');
    const target = url.split(/[?#]/, 1)[0];
    const image = node.node.parent?.name === 'Image';
    for (; index < node.from + text.length - body.length; index++) if (text[index] === '\n') line++;
    let status = 'skipped';
    if (target) {
      try {
        const decoded = decodeURIComponent(target);
        // Never probe network shares or remote URLs embedded in untrusted Markdown.
        if (!/^(?:[a-z][\w+.-]*:|[\\/]{2})/i.test(decoded)) {
          existingPath(root, resolve(dirname(path), decoded));
          status = 'ok';
        }
      } catch (error) {
        status = error instanceof CommandError && error.code === 'OUTSIDE_ROOT' ? 'outside'
          : error instanceof URIError ? 'invalid' : 'missing';
      }
    }
    links.push({ path, line, url, image, status });
  } });
  return links;
}

export function images(root: string, input: string) {
  const doc = snapshot(root, input);
  return { path: doc.path, hash: doc.hash, images: inspect(root, doc.path, doc.content).filter(l => l.image) };
}

export function checkLinks(root: string, input: string) {
  const path = existingPath(root, input);
  const directory = lstatSync(path).isDirectory();
  let files: Iterable<string> = [input];
  let truncated = false;
  if (directory) {
    const listing = native({ method: 'tree', root: path }) as Listing;
    files = documents(listing);
    truncated = listing.truncated;
  }
  const issues = [];
  const unreadable: string[] = [];
  let checked = 0;
  for (const file of files) {
    try {
      const doc = snapshot(root, file);
      for (const link of inspect(root, doc.path, doc.content)) {
        if (link.status === 'skipped') continue;
        checked++;
        if (link.status !== 'ok') issues.push(link);
      }
    } catch (err) {
      if (!directory) throw err;
      unreadable.push(file);
    }
  }
  return { checked, issues, unreadable, truncated: truncated || !!unreadable.length };
}

export function importImage(root: string, input: { path: string; source: string; dir?: string; filename?: string }) {
  const path = documentPath(root, input.path);
  const source = filePath(root, input.source);
  const filename = input.filename ?? basename(source).replace(/[^\p{Letter}\p{Number}._-]/gu, '_');
  return native({ method: 'asset', path, source, filename, dir: input.dir ?? 'images' });
}
