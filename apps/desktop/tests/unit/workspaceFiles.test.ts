import { test } from 'node:test';
import assert from 'node:assert/strict';
import { characterCount } from '../../src/lib/textCount.ts';
import { workspaceForFile, isSameOrInsidePath, attachmentUrl, isAttachment, relativeFilePath } from '../../src/lib/workspaceFiles.ts';

test('only known attachments have the default app action', () => {
  for (const kind of ['office', 'media', 'image'] as const) assert.ok(isAttachment(kind));
  for (const kind of ['document', 'folder', 'other'] as const) assert.equal(isAttachment(kind), false);
});

test('copied paths are workspace-relative and insertion uses the document directory', () => {
  const file = 'C:\\book\\images\\01 (v2)#%.png';
  assert.equal(relativeFilePath('C:\\book\\', file), 'images/01 (v2)#%.png');
  assert.equal(relativeFilePath('c:/BOOK', file), 'images/01 (v2)#%.png');
  assert.equal(relativeFilePath('/Book', '/book/name.md'), '../book/name.md');
  assert.equal(attachmentUrl('c:/book/docs/intro.md', file), '../images/01%20%28v2%29%23%25.png');
  assert.equal(attachmentUrl('/notes.md', '/附件/表格.pdf'), encodeURIComponent('附件') + '/' + encodeURIComponent('表格') + '.pdf');
  assert.equal(attachmentUrl('C:/x.md', 'D:/y.png'), undefined);
  assert.equal(attachmentUrl('//server/share/x.md', '//server/other/y.png'), undefined);
  assert.equal(attachmentUrl('//server/share/x.md', '//server/share/y.png'), 'y.png');
});

test('active workspace uses the longest complete path, handling Windows case and separators', () => {
  const roots = ['C:/notes', 'C:/notes2', 'C:/notes2/sub/'].map(path => ({ path, name: path, tree: [] }));
  assert.equal(workspaceForFile(roots, 'c:\\NOTES2\\doc.md'), roots[1]);
  assert.equal(workspaceForFile(roots, 'C:/notes2/sub/doc.md'), roots[2]);
  assert.equal(workspaceForFile(roots, 'C:/notes20/doc.md'), undefined);
  assert.equal(isSameOrInsidePath('/Docs/x.md', '/docs'), false);
  assert.equal(isSameOrInsidePath('\\\\NAS\\Book\\x.md', '//nas/book'), true);
});

test('counts Unicode code points independently of UTF-16 cursor offsets', () => {
  assert.equal(characterCount('A😀B'), 3);
  assert.equal(characterCount('𠮷汉字😀'), 4);
  assert.equal(characterCount('e\u0301'), 2);
});
