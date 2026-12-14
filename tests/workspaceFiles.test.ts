import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachmentUrl, isAttachment, relativeFilePath } from '../src/lib/workspaceFiles.ts';

test('only known attachments have the default app action', () => {
  for (const kind of ['office', 'media', 'image'] as const) assert.ok(isAttachment(kind));
  for (const kind of ['document', 'folder', 'other'] as const) assert.equal(isAttachment(kind), false);
});

test('copied paths are workspace-relative and insertion uses the document directory', () => {
  const file = 'C:\\book\\images\\01 (v2)#%.png';
  assert.equal(relativeFilePath('C:\\book\\', file), 'images/01 (v2)#%.png');
  assert.equal(attachmentUrl('c:/book/docs/intro.md', file), '../images/01%20%28v2%29%23%25.png');
  assert.equal(attachmentUrl('/notes.md', '/附件/表格.pdf'), encodeURIComponent('附件') + '/' + encodeURIComponent('表格') + '.pdf');
  assert.equal(attachmentUrl('C:/x.md', 'D:/y.png'), undefined);
  assert.equal(attachmentUrl('//server/share/x.md', '//server/other/y.png'), undefined);
  assert.equal(attachmentUrl('//server/share/x.md', '//server/share/y.png'), 'y.png');
});
