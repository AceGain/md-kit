import { invoke } from '@tauri-apps/api/core';
import { locale } from '../../src/i18n/index.ts';
import { parseFrontmatter, propertyValue } from '../../src/lib/frontmatter.ts';
import { useEditorStore as store, dirtyTabs } from '../../src/store/useEditorStore.ts';
import { createDocumentChecker, watchDocuments } from '../../src/store/documentSync.ts';
import { diskSnapshot, diskText } from '../../src/lib/lineEndings.ts';
import {
  documentAttachmentUrl, readDocument, readTextFile, saveUploadedImage, writeDocument, writeTextFile,
} from '../../src/lib/tauri.ts';

function check(condition, message) {
  if (!condition) throw Error(message);
}

const state = store.getState;
const current = () => state().tabs.find(tab => tab.id === state().activeTabId);
const edit = text => state().updateTabContent(current().id, text, current().revision);

// Both commands only transform a header in memory. Compare the old typed
// payload and the desktop's raw input, including localized validation errors.
async function checkFormInputs() {
  const field = { header: '---\nvalue: old # keep\n---\n', key: 'value', original: 'value' };
  const apply = edit => invoke('edit_document_header', { edit: { ...field, ...edit }, lang: locale() });
  const result = async fn => {
    try { return await fn(); } catch (error) { return error.message ?? String(error); }
  };
  const changes = [];
  for (const [fieldType, samples] of Object.entries({
    number: ['', '0', '-0', '1e-4', '  1.25 ', '1.00000000000000000001', '9007199254740992',
      '0x1', '0x+1', '1\u0085', '\uFEFF42', '1e-400', 'NaN', '1.23e-123',
      '1000000000000000.1', '0e99999999999999999999999', '-0.000e-99999999999999999999999'],
    date: ['2024-02-29', '2025-02-29', '0000-01-01'],
    text: ['true', 'a: b', '中文😀'],
    boolean: ['true', 'false'],
    list: ['', 'one\ntwo', 'one\n\nthree\n'],
  })) {
    for (const input of samples) {
      const before = await result(() => apply({
        kind: 'field', value: propertyValue(fieldType, input), replaceNumber: fieldType === 'number',
      }));
      const after = await result(() => apply({ kind: 'form', input, fieldType }));
      if (before !== after) changes.push({ fieldType, input, before, after });
    }
  }
  for (const input of ['23456789012345.2345', '1.23e-123', '1000000000000000.1', '1.00000000000000000001']) {
    const header = '---\nvalue: ' + input + ' # keep\n---\n';
    const parsed = parseFrontmatter(header);
    check(parsed.numberLiterals?.get('value') === input, 'invalid numeric rename fixture');
    const rename = { header, key: 'renamed' };
    const before = await result(() => apply({
      ...rename, kind: 'field', value: parsed.data.value, replaceNumber: false,
    }));
    const after = await result(() => apply({ ...rename, kind: 'form', input, fieldType: 'number' }));
    if (before !== after) changes.push({ rename: input, before, after });
  }
  check(!changes.length, JSON.stringify(changes));
}

async function checkSearch(root) {
  const dir = await invoke('create_directory', { parentDir: root, name: 'search' });
  const path = dir + '/a.md';
  await writeTextFile(path, 'match old');
  await writeTextFile(dir + '/b.md', 'match disk\n'.repeat(110));
  store.setState({ workspaces: [{ path: dir, name: 'search', tree: [] }] });
  await state().openFileByPath(path);
  edit('match \ud83d');
  await state().runWorkspaceSearch('match');
  const hits = state().searchHits;
  check(hits.length === 100 && hits[0].snippet === current().content &&
    hits[99].name === 'b.md' && hits[99].line === 99, 'isolated UTF-16 unit hid other results');
  edit('match stale\n'.repeat(100));
  const pending = state().runWorkspaceSearch('match');
  edit('no longer relevant');
  await pending;
  check(state().searchHits.length === 100 &&
    state().searchHits.every((hit, i) => hit.name === 'b.md' && hit.line === i + 1), 'stale results hid disk hits');
  state().closeTab(current().id);
  store.setState({ workspaces: [] });
  await invoke('delete_entry', { path: dir, isDir: true });
}

async function checkMixedSaves(root) {
  const path = root + '/mixed.md';
  const failures = [];
  for (const bom of ['', '\uFEFF']) {
    for (const external of [false, true]) {
      await writeTextFile(path, bom + 'a\rb\nc');
      await state().openFileByPath(path);
      edit('a\n\nc');
      await state().saveActiveFile();
      // The adjacent CR and LF now form one separator on disk.
      check(await readTextFile(path) === bom + 'a\r\nc', 'baseline mixed save bytes');
      const draft = external ? 'replacement' : 'a\n\ncZ';
      edit(draft);
      // Simulate an external replacement before any watcher notification.
      if (external) await writeTextFile(path, bom + 'a\r\n\r\nc');
      const status = await state().saveActiveFile().then(() => 'ok', error => error.code);
      const disk = await readTextFile(path);
      const dirty = dirtyTabs().some(t => t.id === current().id);
      if (status !== (external ? 'CONFLICT' : 'ok') || dirty !== external ||
          current().content !== draft || disk !== bom + 'a\r\n\r\nc' + (external ? '' : 'Z')) {
        failures.push({ bom: !!bom, external, status, dirty, disk });
      }
      state().closeTab(current().id);
    }
  }
  await invoke('delete_entry', { path, isDir: false });
  check(!failures.length, 'second mixed save: ' + JSON.stringify(failures));
}

async function checkFileOperations(root) {
  const dir = await invoke('create_directory', { parentDir: root, name: 'files' });
  const path = await invoke('create_markdown_file', { parentDir: dir, name: 'note' });
  const expected = await readTextFile(path);
  const contents = ['one', 'two'];
  const attempts = await Promise.allSettled(contents.map(content =>
    invoke('write_text_file', { path, content, expected })));
  const winner = attempts.findIndex(result => result.status === 'fulfilled');
  check(winner >= 0 && attempts[1 - winner].reason?.code === 'CONFLICT', 'only one writer can publish');
  check(await readTextFile(path) === contents[winner], 'conflicting writer left original intact');
  const copies = await Promise.all([0, 1].map(() => invoke('duplicate_entry', { path })));
  check(copies[0] !== copies[1], 'simultaneous duplicates have distinct paths');
  const copy = await invoke('copy_entry_to', { srcPath: copies[0], destDir: root });
  const moved = await invoke('move_entry_to', { srcPath: copies[1], destDir: root });
  await state().openFileByPath(path);
  edit('saved snapshot');
  const saving = state().saveActiveFile();
  const renaming = state().renameEntryInWorkspace(dir, null, 'renamed');
  edit('later edit');
  const [, next] = await Promise.all([saving, renaming]);
  check(current().filePath.startsWith(next) && current().savedContent === 'saved snapshot', 'saved path after rename');
  check(current().content === 'later edit' && await readTextFile(current().filePath) === 'saved snapshot', 'edit during save');
  state().closeTab(current().id);
  await invoke('delete_entry', { path: next, isDir: true });
  for (const file of [copy, moved]) {
    check(await readTextFile(file) === contents[winner], 'moved and copied files retain bytes');
    await invoke('delete_entry', { path: file, isDir: false });
  }
}

async function compareIo(files) {
  const samples = { legacy: { open: [], save: [] }, current: { open: [], save: [] } };
  for (const { kind, path } of files) {
    const start = performance.now();
    const tab = diskSnapshot(await (kind === 'legacy' ? readTextFile(path) : readDocument(path)));
    const ready = performance.now();
    const text = tab.content + 'ing';
    const encoded = await diskText(tab, text);
    if (kind === 'legacy') await writeTextFile(path, encoded, tab.savedDisk);
    else await writeDocument(path, encoded, tab, true, text);
    samples[kind].open.push(ready - start);
    samples[kind].save.push(performance.now() - ready);
  }
  const median = times => times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
  return Object.fromEntries(Object.entries(samples).map(([kind, { open, save }]) =>
    [kind, { open: median(open), save: median(save) }]));
}

export async function run({ root, original, single, large, renamed, comparisons }) {
  await checkSearch(root);
  await checkMixedSaves(root);
  await checkFormInputs();
  await checkFileOperations(root);
  store.setState({ workspaces: [{ path: root, name: 'notes', tree: [] }] });
  await state().openFileByPath(original);
  check(current().content === 'a\nb\nc\n' && current().mixedEol, 'mixed EOL read');
  check(await documentAttachmentUrl(original, root + '/folder (2)/a#.png') === 'folder%20%282%29/a%23.png', 'attachment path');
  const link = await saveUploadedImage(original, new File(['image'], '图😀.PNG'), './media dir');
  check(/^\.\/media%20dir\/___-[\da-f-]{36}\.PNG$/.test(link), 'generated image name');
  const property = input => invoke('edit_document_header', {
    edit: { kind: 'form', header: '---\ncount: 1 # keep\n---\n', key: 'count', original: 'count', fieldType: 'number', input },
    lang: 'en',
  });
  check(await property('2') === '---\ncount: 2 # keep\n---\n', 'typed YAML edit');
  await property('1.00000000000000000001').then(
    () => { throw Error('accepted imprecise decimal'); },
    error => check(String(error).includes('YAML source'), 'lossless feedback'),
  );
  const id = current().id;
  edit('local\nb\nc\n');
  await state().runWorkspaceSearch('local');
  check(state().searchHits.length === 1 && state().searchHits[0].path === original, 'unsaved search');
  await state().saveActiveFile();
  check(await readTextFile(original) === '\uFEFFlocal\r\nb\nc\r', 'mixed EOL save');
  await state().renameEntryInWorkspace(original, root, 'renamed.md');
  check(current().id === id && current().filePath === renamed, 'rename kept tab');
  const stop = watchDocuments(() => {});
  try {
    await writeTextFile(renamed, 'on disk\r\n');
    for (let i = 0; i < 80 && current().content !== 'on disk\n'; i++) {
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    check(current().content === 'on disk\n', 'watcher reload');
  } finally {
    stop();
  }
  edit('draft');
  const refresh = createDocumentChecker(() => {});
  await writeTextFile(renamed, '\uFEFFon disk\n');
  await refresh({ target: current() });
  check(current().content === 'draft' && !current().diskChange && current().nativeFormat.bom, 'format-only edit');
  await state().saveActiveFile();
  check(await readTextFile(renamed) === '\uFEFFdraft', 'next save uses new bytes');
  edit('draft 2');
  await writeTextFile(renamed, 'external');
  await refresh({ target: current() });
  check(current().diskChange === 'modified' && current().content === 'draft 2', 'conflict protection');
  await state().deleteEntryInWorkspace(renamed, root, false).then(
    () => { throw Error('deleted a dirty document'); }, () => {},
  );
  check(await readTextFile(renamed) === 'external', 'disk protected');
  state().closeTab(id);
  await state().deleteEntryInWorkspace(renamed, root, false);

  await state().openFileByPath(single);
  edit('');
  await state().saveActiveFile();
  check(current().eol === '\r\n' && await readTextFile(single) === '\uFEFF', 'empty retains BOM and preferred EOL');
  edit('a\nb\n');
  await state().saveActiveFile();
  check(!dirtyTabs().length, 'saved');
  const start = performance.now();
  await state().openFileByPath(large);
  const opened = performance.now();
  const base = current().content;
  for (let i = 0; i < 20; i++) edit(base + i);
  edit(base + 'ing');
  const edited = performance.now();
  await state().runWorkspaceSearch('ending');
  const searched = performance.now();
  check(state().searchHits[0]?.line === 60001, 'large unsaved search');
  await state().saveActiveFile();
  return {
    open: opened - start, edit: edited - opened, search: searched - edited,
    save: performance.now() - searched, heap: performance.memory?.usedJSHeapSize,
    medianIo: comparisons.length ? await compareIo(comparisons) : undefined,
  };
}
