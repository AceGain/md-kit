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
  assert.deepEqual(errors, []);
  console.log('Native header payloads, stale drafts, cancellation, both editor undo stacks and mixed-EOL save passed');
} finally {
  await browser?.close();
  await server.close();
}
