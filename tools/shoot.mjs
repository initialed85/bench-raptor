#!/usr/bin/env node
/**
 * Headless evidence for ticket 14: loads demo.html in Chrome via CDP,
 * waits for real frames, then captures a screenshot + a live fps/quality
 * snapshot from window.__raptor (set by src/render/demo.js).
 *
 *   node tools/shoot.mjs [--url http://127.0.0.1:8765/demo.html] \
 *                        [--wait 4000] [--out /tmp/raptor.png] [--json]
 *
 * Starts its own static server unless --url is given. Exits non-zero if
 * the page errors or __raptor never appears. No npm dependencies.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const args = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
};
const WAIT = Number(flag('--wait', 4000));
const OUT = flag('--out', '/tmp/raptor-demo.png');
const QUERY = flag('--query', '');
const CHROME = process.env.CHROME || 'google-chrome-stable';

let server;
let baseUrl = flag('--url', '');
if (!baseUrl) {
  server = spawn('node', ['tools/serve.mjs', '8765'], { stdio: 'ignore' });
  baseUrl = 'http://127.0.0.1:8765';
  await sleep(600);
}

const DEBUG_PORT = 9333;
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  `--user-data-dir=/tmp/raptor-shoot-${process.pid}`,
  `--remote-debugging-port=${DEBUG_PORT}`, '--window-size=1000,800',
  'about:blank',
], { stdio: 'ignore' });

async function devtools() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* chrome still starting */ }
    await sleep(200);
  }
  throw new Error('Chrome DevTools endpoint never appeared');
}

const wsUrl = await devtools();
const ws = new WebSocket(wsUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

let nextId = 1;
const pending = new Map();
const consoleLogs = [];
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Runtime.consoleAPICalled') {
    consoleLogs.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    consoleLogs.push(`EXCEPTION: ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`);
  }
};
const send = (method, params = {}) => new Promise((resolve) => {
  const id = nextId++;
  pending.set(id, resolve);
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true });
  if (res.result?.exceptionDetails) throw new Error(`page error: ${res.result.exceptionDetails.exception?.description || res.result.exceptionDetails.text}`);
  return res.result?.result?.value;
};

try {
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: `${baseUrl}/demo.html${QUERY}` });
  await sleep(WAIT);

  const ready = await evaluate(`typeof window.__raptor === 'object'`);
  if (!ready) throw new Error('window.__raptor never appeared (demo.js failed?)');

  const snapshot = await evaluate(`window.__raptor.snapshot()`);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(OUT, Buffer.from(shot.result.data, 'base64'));

  console.log(`screenshot: ${OUT}`);
  console.log(`snapshot: ${JSON.stringify(snapshot)}`);
  for (const line of consoleLogs.filter((l) => l.includes('[raptor]') || l.startsWith('EXCEPTION'))) {
    console.log(`[page] ${line}`);
  }
  if (snapshot.fps < 45 && snapshot.quality.level === 0) {
    console.warn('[shoot] WARNING: fps < 45 but quality did not downgrade');
    process.exitCode = 2;
  }
} finally {
  ws.close();
  chrome.kill();
  server?.kill();
}
