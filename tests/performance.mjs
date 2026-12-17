// Run against production assets, not Vite's dev transform graph.
// node tests/performance.mjs dist path/to/mdkit-cli.exe 30 > results.json
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const [assets, bin, n = '30'] = process.argv.slice(2);
const command = resolve(bin);
const samples = Number(n);
const root = mkdtempSync(join(tmpdir(), 'mdkit-perf-'));
const doc = join(root, 'notes.md');
writeFileSync(doc, Array.from({length: 100}, (_,i) => '# Heading ' + i + '\n\nHello **world**.\n\n').join(''));
const series = {};
function add(key, value) {
  (series[key] ??= []).push(Math.round(value * 100) / 100);
}
const server = await preview({ configFile: false, logLevel: 'error',
  build: { outDir: resolve(assets) }, preview: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  browser = await chromium.launch(process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' });
  for (let i = -1; i < samples; i++) {
    for (const empty of [true, false]) {
      const page = await browser.newPage({locale:'en', viewport:{width:1320,height:860}});
      await page.addInitScript(empty => {
        if (empty) localStorage.setItem('mdkit.launched.v1','1');
        window.addEventListener('mdkit:ready', () => { window.readyTime = performance.now(); });
        const observer = new MutationObserver(() => {
          if (document.querySelector('.milkdown .ProseMirror[contenteditable=true]')) {
            window.editorTime = performance.now();
            observer.disconnect();
          }
        });
        observer.observe(document,{childList:true,subtree:true});
      },empty);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await page.goto(server.resolvedUrls.local[0]);
      await page.waitForFunction(empty => window.readyTime && (empty || window.editorTime), empty);
      await page.waitForTimeout(200);
      const result = await page.evaluate(() => {
        const files = performance.getEntriesByType('resource').filter(e=>e.name.endsWith('.js'));
        return { ready:window.readyTime, editor:window.editorTime,
          bytes:files.reduce((a,e)=>a+e.decodedBodySize,0),
          requests:files.length };
      });
      const heap = await cdp.send('Runtime.getHeapUsage');
      if (i>=0) {
        const prefix = empty ? 'empty.' : 'welcome.';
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
  const stats = Object.fromEntries(Object.entries(series).map(([k,arr]) => {
    const sorted=arr.toSorted((a,b)=>a-b);
    const p=q=>sorted[Math.ceil(q*sorted.length)-1];
    return [k,{p50:p(.5),p95:p(.95),max:p(1)}];
  }));
  console.log(JSON.stringify({browser:browser.version(), samples,stats,series},null,2));
} finally {
  await browser?.close();
  await server.close();
  rmSync(root,{recursive:true,force:true});
}
