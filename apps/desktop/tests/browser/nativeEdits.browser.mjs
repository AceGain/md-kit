import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

// Keep the real property dialogs, editor histories and save queue. Only the
// native transport is simulated, so each reply can arrive after a UI change.
const server = await createServer({
  cacheDir: 'node_modules/.vite-native-edits',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
});
const path = 'C:/docs/native-edits.md';
const header = '---\ntitle: Original\n---\n';
const body = 'Private body 正文\n\n**Keep formatting.**\n';
const raw = '\uFEFF---\r\ntitle: Original\n---\r\n' + body;
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator('.milkdown .ordered').first().waitFor();
  await page.evaluate(async ({ path, raw }) => {
    const { useEditorStore } = await import('/src/store/useEditorStore.ts');
    const { mockIPC, mockWindows } = await import('/node_modules/@tauri-apps/api/mocks.js');
    window.isTauri = true;
    mockWindows('main');
    window.requests = [];
    window.writes = [];
    mockIPC((command, args) => {
      if (command === 'read_text_file') return raw;
      if (command === 'write_text_file') window.writes.push(args);
      if (command === 'edit_document_header' || command === 'encode_mixed_text') {
        const { promise, resolve } = Promise.withResolvers();
        window.requests.push({ command, args, resolve });
        return promise;
      }
    }, { shouldMockEvents: true });
    window.editor = useEditorStore.getState;
    window.active = () => window.editor().tabs.find(tab => tab.id === window.editor().activeTabId);
    await window.editor().openFileByPath(path);
  }, { path, raw });

  const dialog = page.getByRole('dialog');
  const button = name => dialog.getByRole('button', { name, exact: true });
  const input = dialog.getByRole('textbox', { name: 'Value', exact: true });
  const title = page.locator('.mdkit-property-row').filter({ hasText: 'Original' });
  const content = () => page.evaluate(() => window.active().content);
  const expectContent = text => page.waitForFunction(text => window.active().content === text, text);
  const nextRequest = async (command, args) => {
    await page.waitForFunction(() => window.requests.length > 0);
    assert.deepEqual(await page.evaluate(() => {
      const { command, args } = window.requests[0];
      return { command, args };
    }), { command, args });
  };
  const reply = text => page.evaluate(async text => {
    window.requests.shift().resolve(text);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, text);
  async function submitTitle(value) {
    await title.click();
    await input.fill(value);
    await button('Apply').click();
    await nextRequest('edit_document_header', {
      edit: { kind: 'form', header, key: 'title', original: 'title', fieldType: 'text', input: value },
      lang: 'en',
    });
  }

  // Neither editing the draft nor dismissing the dialog may allow a stale
  // native result to overwrite the current document or close a newer draft.
  await page.locator('.milkdown .ProseMirror').getByText('Private body 正文').waitFor();
  const revision = await page.evaluate(() => window.active().revision);
  await submitTitle('Stale');
  await input.fill('Newer draft');
  await reply(header.replace('Original', 'Stale'));
  assert.equal(await input.inputValue(), 'Newer draft');
  assert.equal(await content(), header + body);
  await button('Cancel').click();
  await submitTitle('Cancelled');
  await button('Cancel').click();
  await dialog.waitFor({ state: 'hidden' });
  await reply(header.replace('Original', 'Cancelled'));
  assert.equal(await content(), header + body);
  assert.equal(await page.evaluate(() => window.active().revision), revision);

  // Preview edits travel through ProseMirror history without serializing the body.
  await submitTitle('Updated');
  await reply(header.replace('Original', 'Updated'));
  await dialog.waitFor({ state: 'hidden' });
  await expectContent(header.replace('Original', 'Updated') + body);
  await page.locator('.milkdown .ProseMirror').getByText('Private body 正文').click();
  await page.keyboard.press('ControlOrMeta+z');
  await expectContent(header + body);

  // Editing YAML in source mode sends only the proposed YAML. The real
  // CodeMirror change must be independently undoable after a mixed-EOL save.
  await page.evaluate(() => window.editor().setViewMode('source'));
  const source = page.locator('.mdkit-source-host .cm-content');
  await source.waitFor();
  await page.keyboard.press('Control+;');
  await button('YAML source').click();
  const yaml = 'title: Revised';
  await dialog.getByRole('textbox', { name: 'YAML source' }).fill(yaml);
  await button('Apply').click();
  await nextRequest('edit_document_header', { edit: { kind: 'yaml', source: yaml, fenceAtEof: false }, lang: 'en' });
  await reply(header.replace('Original', 'Revised'));
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  const text = header.replace('Original', 'Revised') + body;
  await expectContent(text);
  await page.evaluate(() => { window.saving = window.editor().saveActiveFile(); });
  await nextRequest('encode_mixed_text', { original: raw, text });
  assert.deepEqual(await page.evaluate(() => window.writes), []);
  const encoded = raw.replace('Original', 'Revised');
  await reply(encoded);
  assert.equal(await page.evaluate(() => window.saving), path);
  assert.deepEqual(await page.evaluate(() => window.writes), [{ path, content: encoded, expected: raw }]);
  await source.click();
  await page.keyboard.press('ControlOrMeta+z');
  await expectContent(header + body);

  // Hold a path lookup and save acknowledgement independently. A menu
  // command must apply once to the selection that existed at click time.
  await page.setViewportSize({ width: 1420, height: 840 });
  await page.evaluate(async () => {
    const { useEditorStore, diskTab, tabSelection } = await import('/src/store/useEditorStore.ts');
    const { mockIPC } = await import('/node_modules/@tauri-apps/api/mocks.js');
    window.editor().updateSettings({ autoCollapseSidebar: false, autoSave: false });
    const files = [
      { name: 'photo.png', path: 'C:/docs/photo.png', kind: 'image' },
      { name: 'notes.pdf', path: 'C:/docs/notes.pdf', kind: 'office' },
    ];
    useEditorStore.setState({ workspaces: [{ path: 'C:/docs', name: 'Notes', tree: files }] });
    mockIPC((command, args) => {
      if (command === 'attachment_url') return window.link.promise.then(() => args.file.split('/').pop());
      if (command === 'write_text_file') return window.write.promise;
    }, { shouldMockEvents: true });
    window.resetDocument = () => {
      window.link = Promise.withResolvers();
      window.write = Promise.withResolvers();
      const tab = diskTab('C:/docs/test.md', 'first words\nlast words');
      useEditorStore.setState(tabSelection([tab], tab.id, []));
    };
  });
  const row = name => page.locator('.astryx-tree-list-item').filter({ has: page.getByText(name, { exact: true }) });
  const outcomes = {};
  for (const step of ['move', 'save', 'type']) {
    await page.evaluate(() => window.resetDocument());
    await source.getByText('first words', { exact: true }).waitFor();
    await source.click();
    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.press('Shift+End');
    if (step === 'save') await page.evaluate(() => { window.saving = window.editor().saveActiveFile(); });
    const file = step === 'type' ? 'notes.pdf' : 'photo.png';
    if (!await row(file).isVisible()) await row('Notes').click();
    await row(file).click({ button: 'right' });
    await page.getByRole('menuitem', { name: /Insert (image|link) into current document/ }).click();
    if (step === 'save') {
      await page.evaluate(async () => { window.write.resolve(); await window.saving; });
    } else {
      await source.focus();
      await page.keyboard.press('ControlOrMeta+End');
      if (step === 'move') await page.keyboard.press('Shift+Home');
      else {
        await page.keyboard.type('!');
        await page.waitForFunction(() => window.active().content.endsWith('!'));
      }
    }
    await page.evaluate(async () => {
      window.link.resolve();
      await new Promise(resolve => requestAnimationFrame(resolve));
    });
    outcomes[step] = await content();
  }
  assert.deepEqual(outcomes, {
    move: '![first words](photo.png)\nlast words',
    save: '![first words](photo.png)\nlast words',
    type: '[first words](notes.pdf)\nlast words!',
  });
  console.log('Attachment insertion during selection changes, saves and typing passed');
  assert.deepEqual(errors, []);
  console.log('Native header payloads, stale drafts, cancellation, both editor undo stacks and mixed-EOL save passed');
} finally {
  await browser?.close();
  await server.close();
}
