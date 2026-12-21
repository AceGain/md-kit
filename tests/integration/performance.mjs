// Run against production assets, not Vite's dev transform graph.
// node tests/integration/performance.mjs apps/desktop/dist path/to/mdkit-cli.exe 30 > results.json
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

// Append a second dist directory and binary to alternate baseline/candidate order.
const [assets, bin, n = '30', nextAssets, nextBin] = process.argv.slice(2);
const samples = Number(n);
const root = mkdtempSync(join(tmpdir(), 'mdkit-perf-'));
const doc = join(root, 'notes.md');
writeFileSync(doc, Array.from({length: 100}, (_,i) => '# Heading ' + i + '\n\nHello **world**.\n\n').join(''));
async function variant(directory, executable) {
  const server = await preview({ configFile: false, logLevel: 'error',
    build: { outDir: resolve(directory) }, preview: { host: '127.0.0.1', port: 0 } });
  return { command: resolve(executable), server, series: {} };
}
const versions = [];
let browser;
async function measure({server, command, series}, i) {
  function add(key, value) {
    (series[key] ??= []).push(Math.round(value * 100) / 100);
  }
  for (const scenario of ['empty', 'welcome', 'file']) {
    const empty = scenario === 'empty';
    const page = await browser.newPage({locale:'en', viewport:{width:1320,height:860}});
    await page.addInitScript(scenario => {
      if (scenario === 'empty') localStorage.setItem('mdkit.launched.v1','1');
      if (scenario === 'file') {
        // Measure the real open-files and editor paths, replacing only the
        // native transport. Native process/IPC timing is recorded separately.
        window.isTauri = true;
        window.__MDKIT_OPEN_ON_START__ = true;
        localStorage.setItem('mdkit.launched.v1','1');
        window.__TAURI_INTERNALS__ = {
          metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
          transformCallback: () => 1, unregisterCallback() {},
          convertFileSrc: path => path,
          async invoke(command) {
            if (command === 'take_open_files') return ['C:/docs/notes.md'];
            if (command === 'read_text_file') return '# Title\n\nText with **bold** and [test](./x.md).\n\n'.repeat(50);
            if (command === 'plugin:store|get') return [null, false];
            if (command === 'plugin:store|load' || command === 'plugin:event|listen') return 1;
            if (command === 'document_stamps') return ['unchanged'];
            return null;
          },
        };
      }
      window.addEventListener('mdkit:ready', () => { window.readyTime = performance.now(); });
      const observer = new MutationObserver(() => {
        if (document.querySelector('.milkdown .ProseMirror[contenteditable=true]')) {
          window.editorTime = performance.now();
          observer.disconnect();
        }
      });
      observer.observe(document,{childList:true,subtree:true});
    },scenario);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await page.goto(server.resolvedUrls.local[0]);
    await page.waitForFunction(empty => window.readyTime && (empty || window.editorTime), empty);
    if (scenario === 'file') await page.locator('.ProseMirror').getByText('Title', { exact: true }).first().waitFor();
    await page.waitForTimeout(200);
    const result = await page.evaluate(() => {
      const files = performance.getEntriesByType('resource').filter(e=>e.name.endsWith('.js'));
      return { ready:window.readyTime, editor:window.editorTime,
        bytes:files.reduce((a,e)=>a+e.decodedBodySize,0),
        requests:files.length };
    });
    const heap = await cdp.send('Runtime.getHeapUsage');
    if (i>=0) {
      const prefix = scenario + '.';
      for(const [key, value] of Object.entries(result)) if(value!=null) add(prefix+key,value);
      add(prefix+'heapBytes', heap.usedSize);
    }
    await page.close();
  }
  for (const args of [['--version'], ['outline',doc,'--json']]) {
    const start = performance.now();
    const run = spawnSync(command,args,{windowsHide:true,timeout:10000,encoding:'utf8'});
    const duration = performance.now()-start;
    assert.equal(run.status,0,run.stderr);
    if(args[0]==='outline') assert.equal(JSON.parse(run.stdout).headings.length,100);
    if(i>=0) add('cli.'+args[0],duration);
  }
  const client = new Client({name:'mdkit-perf',version:'1'});
  const start=performance.now();
  try {
    await client.connect(new StdioClientTransport({command,args:['mcp','serve','--root',root]}));
    assert.equal((await client.listTools()).tools.length,10);
    if(i>=0) add('mcp.list',performance.now()-start);
  } finally {await client.close()}
}

function summarize({series}) {
  const stats = Object.fromEntries(Object.entries(series).map(([k,arr]) => {
    const sorted=arr.toSorted((a,b)=>a-b);
    const p=q=>sorted[Math.ceil(q*sorted.length)-1];
    return [k,{p50:p(.5),p95:p(.95),max:p(1)}];
  }));
  return { browser: browser.version(), samples, stats, series };
}
try {
  versions.push(await variant(assets, bin));
  if (nextAssets && nextBin) versions.push(await variant(nextAssets, nextBin));
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });
  for (let i = -1; i < samples; i++) {
    for (const version of i % 2 ? versions.toReversed() : versions) await measure(version, i);
  }
  const [before, after] = versions.map(summarize);
  console.log(JSON.stringify(after ? { before, after } : before, null, 2));
} finally {
  await browser?.close();
  for (const version of versions) await version.server.close();
  rmSync(root,{recursive:true,force:true});
}
