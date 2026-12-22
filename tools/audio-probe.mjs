#!/usr/bin/env node
/**
 * Headless acceptance probe for ticket 16 (WebAudio synth audio): loads
 * index.html in Chrome via CDP, checks the AudioContext is NOT created
 * before a gesture, unlocks on Enter, sees voices scheduled while firing,
 * toggles mute with M and confirms it persists across reload.
 *
 *   node tools/audio-probe.mjs
 *
 * Exits non-zero on the first failed check. No npm dependencies.
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const results = [];
const pageErrors = [];
function check(name, ok, detail = '') {
  results.push([name, Boolean(ok), detail]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) process.exitCode = 1;
}

const server = spawn('node', ['tools/serve.mjs', '8767'], { stdio: 'ignore' });
await sleep(600);
const chrome = spawn('google-chrome-stable', [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  `--user-data-dir=/tmp/raptor-audio-probe-${process.pid}`,
  '--remote-debugging-port=9335', '--window-size=1000,800', 'about:blank',
], { stdio: 'ignore' });

let ws;
try {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch('http://127.0.0.1:9335/json/list');
      const page = (await res.json()).find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) { ws = new WebSocket(page.webSocketDebuggerUrl); break; }
    } catch { /* starting */ }
    await sleep(200);
  }
  if (!ws) throw new Error('Chrome DevTools endpoint never appeared');
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let nextId = 1;
  const pending = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    }
  };
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.result?.exceptionDetails) throw new Error(`page error: ${res.result.exceptionDetails.exception?.description || res.result.exceptionDetails.text}`);
    return res.result?.result?.value;
  };
  const KEY_CODES = { Enter: 13, KeyM: 77, Space: 32 };
  const key = async (code, type) => send('Input.dispatchKeyEvent', {
    type, code, key: code === 'Space' ? ' ' : code,
    windowsVirtualKeyCode: KEY_CODES[code], nativeVirtualKeyCode: KEY_CODES[code],
  });
  const press = async (code) => { await key(code, 'keyDown'); await key(code, 'keyUp'); };
  const waitFor = async (expr, label, timeout = 6000) => {
    for (let i = 0; i < timeout / 100; i++) {
      if (await evaluate(expr)) return true;
      await sleep(100);
    }
    throw new Error(`timeout waiting for ${label}`);
  };
  const load = async () => {
    // Tag the old page so waitFor cannot pass on the pre-navigation document.
    await evaluate(`window.__oldPage = true`).catch(() => {});
    await send('Page.navigate', { url: 'http://127.0.0.1:8767/index.html' });
    await waitFor(`!window.__oldPage && typeof window.__raptor === 'object'`, 'fresh __raptor');
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await load();

  check('no AudioContext before first gesture (no autoplay)', await evaluate(`!window.__raptor.audio.isUnlocked()`));
  check('not muted by default', await evaluate(`window.__raptor.muted === false`));

  await press('Enter');
  check('Enter starts the game', await waitFor(`window.__raptor.phase === 'playing'`, 'playing'));
  check('first gesture unlocks the AudioContext', await evaluate(`window.__raptor.audio.isUnlocked()`));
  // The core sits in its opening banner for a few seconds before firing.
  await waitFor(`window.__raptor.state.phase === 'playing'`, 'core playing', 8000);

  // Sample scheduled voices while firing.
  await evaluate(`window.__probe = { voices: 0 }; setInterval(() => {
    __probe.voices = Math.max(__probe.voices, window.__raptor.audio.activeVoices);
  }, 25)`);
  await key('Space', 'keyDown');
  await sleep(1500);
  await key('Space', 'keyUp');
  check('firing schedules synth voices', await evaluate(`__probe.voices > 0`), `max activeVoices ${await evaluate('__probe.voices')}`);

  await press('KeyM');
  check('M mutes', await waitFor(`window.__raptor.muted === true`, 'muted'));
  check('mute persists to localStorage', await evaluate(`localStorage.getItem('raptor.muted') === '1'`));
  check('HUD shows MUTED', await evaluate(`!document.getElementById('hud-mute').hidden`));

  await press('KeyM');
  check('M unmutes and restores sound', await waitFor(`window.__raptor.muted === false`, 'unmuted'));

  await press('KeyM'); // leave muted, then reload
  await waitFor(`window.__raptor.muted === true`, 'muted before reload');
  await load();
  check('mute persists across reload', await evaluate(`window.__raptor.muted === true`));
  check('no page exceptions during load/play/mute', pageErrors.length === 0, pageErrors.join(' | '));

  console.log(`\n${results.filter((r) => r[1]).length}/${results.length} checks passed`);
} finally {
  ws?.close();
  chrome.kill();
  server.kill();
}
