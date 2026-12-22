#!/usr/bin/env node
/**
 * Headless acceptance probe for ticket 15: loads index.html in Chrome via
 * CDP and drives it like a player — Enter to start, ArrowRight+Space to
 * fly and fire, P to pause, tab-hidden to auto-pause, damage to game over,
 * reload to check hi-score persistence, R to restart, then a touch-
 * emulated viewport for the virtual joystick + fire button.
 *
 *   node tools/play-probe.mjs [--out /tmp/raptor-play.png]
 *
 * Exits non-zero on the first failed check. No npm dependencies.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const OUT = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : '/tmp/raptor-play.png';
const CHROME = process.env.CHROME || 'google-chrome-stable';
const results = [];
function check(name, ok, detail = '') {
  results.push([name, Boolean(ok), detail]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) process.exitCode = 1;
}

const server = spawn('node', ['tools/serve.mjs', '8766'], { stdio: 'ignore' });
await sleep(600);
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  `--user-data-dir=/tmp/raptor-probe-${process.pid}`,
  '--remote-debugging-port=9334', '--window-size=1000,800', 'about:blank',
], { stdio: 'ignore' });

let ws;
try {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch('http://127.0.0.1:9334/json/list');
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
      console.log(`[page] EXCEPTION: ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`);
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
  const KEY_CODES = { Enter: 13, KeyP: 80, KeyR: 82, ArrowRight: 39, Space: 32 };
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
    await send('Page.navigate', { url: 'http://127.0.0.1:8766/index.html' });
    await waitFor(`typeof window.__raptor === 'object'`, '__raptor');
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await load();

  check('title overlay visible on load', await evaluate(`!document.getElementById('overlay-title').hidden`));
  await press('Enter');
  check('Enter starts the game', await waitFor(`window.__raptor.phase === 'playing'`, 'playing'));

  // Hold right + fire; sample bullets/enemies during the run.
  await evaluate(`window.__probe = { maxBullets: 0, maxEnemies: 0, score: 0 }; setInterval(() => {
    const s = window.__raptor.state;
    __probe.maxBullets = Math.max(__probe.maxBullets, s.bullets.length);
    __probe.maxEnemies = Math.max(__probe.maxEnemies, s.enemies.length);
    __probe.score = Math.max(__probe.score, s.score);
  }, 50)`);
  const startX = await evaluate('window.__raptor.state.player.x');
  await key('ArrowRight', 'keyDown'); await key('Space', 'keyDown');
  await sleep(4000);
  const endX = await evaluate('window.__raptor.state.player.x');
  await key('ArrowRight', 'keyUp'); await key('Space', 'keyUp');
  check('synthetic input moves the jet', endX > startX + 40, `x ${startX} -> ${endX}`);
  check('holding Space fires bullets', await evaluate('__probe.maxBullets > 0'));
  check('enemies spawn', await evaluate('__probe.maxEnemies > 0'));

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(OUT, Buffer.from(shot.result.data, 'base64'));
  console.log(`screenshot: ${OUT}`);

  // Pause freezes the core; resume works.
  const frozenX = await evaluate('window.__raptor.state.player.x');
  await press('KeyP');
  check('P pauses', await waitFor(`window.__raptor.phase === 'paused'`, 'paused'));
  await sleep(600);
  check('paused core is frozen', (await evaluate('window.__raptor.state.player.x')) === frozenX);
  await press('KeyP');
  check('P resumes', await waitFor(`window.__raptor.phase === 'playing'`, 'resumed'));

  // Tab hidden auto-pauses (document.hidden is stubbed for the probe).
  await evaluate(`Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'))`);
  check('tab-hidden auto-pauses', await waitFor(`window.__raptor.phase === 'paused'`, 'auto-pause'));
  await evaluate(`Object.defineProperty(document, 'hidden', { get: () => false, configurable: true })`);
  await press('KeyP');
  check('resume after tab-hidden', await waitFor(`window.__raptor.phase === 'playing'`, 'resumed after hidden'));

  // Force a game over with a known score; hi-score must persist on reload.
  await evaluate(`const s = window.__raptor.state; s.score = 12345; s.lives = 1; s.player.invuln = 0; window.__raptor.damagePlayer()`);
  check('damage with 1 life ends the game', await waitFor(`window.__raptor.phase === 'gameover'`, 'gameover'));
  check('game-over overlay shows score', await evaluate(`!document.getElementById('overlay-gameover').hidden && document.getElementById('gameover-score').textContent === '12345'`));
  await press('KeyR');
  check('R restarts from game-over', await waitFor(`window.__raptor.phase === 'playing' && window.__raptor.state.lives === 3`, 'restart'));
  await load();
  check('hi-score persists across reload', await evaluate(`window.__raptor.hiScore === 12345 && document.getElementById('hud-hiscore').textContent === '12345'`));

  // Touch-emulated viewport: controls render and operate.
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await load();
  check('touch controls render on a touch viewport', await evaluate(`document.getElementById('game-shell').classList.contains('is-touch') && getComputedStyle(document.getElementById('touch-controls')).display !== 'none'`));
  await press('Enter');
  await waitFor(`window.__raptor.phase === 'playing'`, 'touch playing');
  await sleep(3500); // past the opening banner
  const touchStartX = await evaluate('window.__raptor.state.player.x');
  const zone = await evaluate(`(() => { const r = document.getElementById('joystick-zone').getBoundingClientRect(); return { x: r.x + 60, y: r.y + r.height / 2 }; })()`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: zone.x, y: zone.y, id: 1 }] });
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: zone.x + 60, y: zone.y, id: 1 }] });
  await sleep(700);
  const touchEndX = await evaluate('window.__raptor.state.player.x');
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  check('virtual joystick moves the jet', touchEndX > touchStartX + 20, `x ${touchStartX} -> ${touchEndX}`);

  const fireRect = await evaluate(`(() => { const r = document.getElementById('fire-button').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fireRect.x, y: fireRect.y, id: 2 }] });
  check('fire button raises fire', await evaluate('window.__raptor.router.snapshot().fire === true'));
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  check('fire button releases fire', await evaluate('window.__raptor.router.snapshot().fire === false'));

  console.log(`\n${results.filter((r) => r[1]).length}/${results.length} checks passed`);
} finally {
  ws?.close();
  chrome.kill();
  server.kill();
}
