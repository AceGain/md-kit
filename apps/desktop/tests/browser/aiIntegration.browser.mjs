import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({
  cacheDir: 'node_modules/.vite-ai',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 960, height: 760 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator('.milkdown .ProseMirror').first().waitFor();
  await page.keyboard.press('Control+,');
  await page.getByPlaceholder('搜索设置…').fill('mcp');
  await page.getByText('请在 MD Kit 桌面端配置 AI 集成。').waitFor();
  const executable = 'C:\\Program Files\\MD Kit\\cli\\mdkit-cli.exe';
  const root = 'D:\\文档\\My Notes';
  await page.evaluate(async ({ executable, root }) => {
    const { mockIPC, mockWindows } = await import('/node_modules/@tauri-apps/api/mocks.js');
    window.isTauri = true;
    window.info = { installed: true, onPath: true, executable: '\\\\?\\' + executable,
      skillDir: 'C:\\Users\\Name\\.codex\\skills/md-kit', skillInstalled: false };
    mockWindows('main');
    mockIPC(cmd => {
      if (cmd === 'ai_integration') return { ...window.info };
      if (cmd === 'plugin:dialog|open') return '\\\\?\\' + root;
      if (cmd === 'install_mdkit_skill') window.info.skillInstalled = true;
    }, { shouldMockEvents: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: text => { window.copied = text; } } });
  }, { executable, root });
  const click = name => page.getByRole('button', { name, exact: true }).click();
  await page.getByPlaceholder('搜索设置…').fill('快捷键');
  await page.getByText('恢复全部默认快捷键', { exact: true }).first().waitFor();
  await page.getByPlaceholder('搜索设置…').fill('cli');
  await page.getByText(executable, { exact: true }).waitFor();
  await page.getByText('C:\\Users\\Name\\.codex\\skills\\md-kit', { exact: true }).waitFor();
  if (process.env.AI_SCREENSHOT) {
    await page.getByPlaceholder('搜索设置…').fill('');
    await page.screenshot({ path: process.env.AI_SCREENSHOT });
  }
  await click('复制 CLI 路径');
  assert.equal(await page.evaluate(() => window.copied), executable);
  await click('选择文件夹');
  await click('复制 MCP 配置');
  assert.deepEqual(JSON.parse(await page.evaluate(() => window.copied)), {
    mcpServers: { mdkit: { command: executable, args: ['mcp', 'serve', '--root', root] } },
  });
  await click('安装 Skill');
  await page.getByText('已安装', { exact: true }).waitFor();
  await page.evaluate(() => { window.info.installed = false; });
  await click('重新检测');
  await page.getByText('未检测到完整 CLI').waitFor();
  assert.equal(await page.getByRole('button', { name: '复制 MCP 配置' }).count(), 0);
  assert.deepEqual(errors, []);
  console.log('AI settings navigation, CLI status, read-only MCP config and Skill installation passed');
} finally {
  await browser?.close();
  await server.close();
}
