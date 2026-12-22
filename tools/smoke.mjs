#!/usr/bin/env node
/**
 * Headless smoke + performance verification for ticket 18: loads the
 * shipped index.html in headless Chrome via CDP and proves it boots,
 * plays, pauses and survives a tab-hidden event, then runs a perf
 * window sampling renderer fps / quality and heap growth.
 *
 *   node tools/smoke.mjs [--perf-seconds 60] [--quick]
 *                        [--out /tmp/raptor-smoke.png]
 *                        [--report /tmp/raptor-smoke.json]
 *
 * --perf-seconds defaults to 60 (the ticket's memory-growth window);
 * --quick uses 10s for a fast smoke-only pass. The perf gate passes
 * when median fps >= 45 OR the adaptive-quality ladder demonstrably
 * downgraded, and when heap growth stays within the perf-stats
 * thresholds. Verdict rules live in tools/perf-stats.mjs (unit-tested).
 *
 * Local only, like tools/play-probe.mjs: needs a local Chrome
 * ($CHROME, default google-chrome-stable), no npm dependencies.
 * Exits non-zero on any failed check. The JSON report + screenshot
 * are the ticket evidence.
 */
import { spawn, execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fpsVerdict, memoryVerdict, qualityTransitions, downgradeSeenFromSamples } from './perf-stats.mjs';
import { particleCap } from '../src/render/pure.js';

const args = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
};
const PERF_SECONDS = Number(flag('--perf-seconds', args.includes('--quick') ? 10 : 60));
const OUT = flag('--out', '/tmp/raptor-smoke.png');
const REPORT = flag('--report', '/tmp/raptor-smoke.json');
const PORT = Number(flag('--port', 8768));
const DEBUG_PORT = Number(flag('--debug-port', 9336));
const CHROME = process.env.CHROME || 'google-chrome-stable';

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, pass: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) process.exitCode = 1;
}

let commit = 'unknown';
try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { /* not a checkout */ }

const server = spawn('node', ['tools/serve.mjs', String(PORT)], { stdio: 'ignore' });
await sleep(600);
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu',
  `--user-data-dir=/tmp/raptor-smoke-${process.pid}`,
  `--remote-debugging-port=${DEBUG_PORT}`, '--window-size=1000,800', 'about:blank',
], { stdio: 'ignore' });

let ws;
const pageErrors = [];
let downgradeLogSeen = false;
try {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const page = (await res.json()).find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) { ws = new WebSocket(page.webSocketDebuggerUrl); break; }
    } catch { /* chrome still starting */ }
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
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'warn') {
      const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      if (text.includes('[raptor] quality') && text.includes('downgraded')) downgradeLogSeen = true;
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
  const KEY_CODES = { Enter: 13, KeyP: 80, ArrowLeft: 37, ArrowRight: 39, Space: 32 };
  const key = (code, type) => send('Input.dispatchKeyEvent', {
    type, code, key: code === 'Space' ? ' ' : code,
    windowsVirtualKeyCode: KEY_CODES[code], nativeVirtualKeyCode: KEY_CODES[code],
  });
  const press = async (code) => { await key(code, 'keyDown'); await key(code, 'keyUp'); };
  const waitFor = async (expr, timeout = 6000) => {
    for (let i = 0; i < timeout / 100; i++) {
      try { if (await evaluate(expr)) return true; } catch { /* page mid-navigation */ }
      await sleep(100);
    }
    return false;
  };
  const load = async () => {
    await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` });
    return waitFor(`typeof window.__raptor === 'object'`, 8000);
  };

  await send('Runtime.enable');
  await send('Page.enable');

  // ---- boot -------------------------------------------------------------
  check('boots: __raptor debug handle appears', await load());
  check('boot clean: no page exceptions', pageErrors.length === 0, pageErrors[0] || '');
  check('title overlay visible on load', await evaluate(`!document.getElementById('overlay-title').hidden && !!document.getElementById('game')`));

  // ---- synthetic input / spawn / kills ----------------------------------
  await press('Enter');
  check('Enter starts the game', await waitFor(`window.__raptor.phase === 'playing'`, 6000));
  await evaluate(`window.__probe = { maxBullets: 0, maxEnemies: 0, maxScore: 0, maxCombo: 0, maxParticles: 0, spawned: 0 };
    clearInterval(window.__probeTimer);
    window.__probeTimer = setInterval(() => {
      const s = window.__raptor.state;
      __probe.maxBullets = Math.max(__probe.maxBullets, s.bullets.length);
      __probe.maxEnemies = Math.max(__probe.maxEnemies, s.enemies.length);
      __probe.maxScore = Math.max(__probe.maxScore, s.score);
      __probe.maxCombo = Math.max(__probe.maxCombo, s.comboCount);
      __probe.spawned = Math.max(__probe.spawned, s.spawned);
      __probe.maxParticles = Math.max(__probe.maxParticles, window.__raptor.snapshot().particles);
    }, 50)`);

  const startX = await evaluate('window.__raptor.state.player.x');
  await key('ArrowRight', 'keyDown'); await key('Space', 'keyDown');
  await sleep(5000); // banner (2.5s) + first spawn interval (1.4s)
  const endX = await evaluate('window.__raptor.state.player.x');
  await key('ArrowRight', 'keyUp'); await key('Space', 'keyUp');
  check('synthetic input moves the jet', endX > startX + 40, `x ${startX} -> ${endX}`);
  check('holding Space fires bullets', await evaluate('__probe.maxBullets > 0'));
  check('enemies spawn', await evaluate('__probe.maxEnemies > 0 && __probe.spawned > 0'));

  // Sweep the full playfield width while firing until a kill lands:
  // score and combo only move on kills. (A narrow wiggle misses enemies
  // spawning on the far side; drones take 2 hits, so keep firing.)
  await key('ArrowLeft', 'keyDown'); // back from the right edge to centre
  await waitFor('window.__raptor.state.player.x <= 520', 3000);
  await key('ArrowLeft', 'keyUp');
  await key('Space', 'keyDown');
  let killed = false;
  for (let i = 0; i < 26 && !killed; i++) { // up to ~40s of sweeping
    const dir = i % 2 ? 'ArrowRight' : 'ArrowLeft';
    await key(dir, 'keyDown');
    await sleep(1500);
    await key(dir, 'keyUp');
    if (await evaluate(`window.__raptor.phase === 'gameover'`)) {
      await press('Enter');
      await waitFor(`window.__raptor.phase === 'playing'`, 6000);
    }
    killed = await evaluate('__probe.maxScore > 0 && __probe.maxCombo > 0');
  }
  await key('Space', 'keyUp');
  check('enemies die and score increases', killed,
    await evaluate(`'score=' + __probe.maxScore + ' combo=' + __probe.maxCombo + ' spawned=' + __probe.spawned`));

  // ---- pause -------------------------------------------------------------
  const frozenTick = await evaluate('window.__raptor.state.tick');
  await press('KeyP');
  check('P pauses', await waitFor(`window.__raptor.phase === 'paused'`, 6000));
  await sleep(600);
  check('paused core is frozen', (await evaluate('window.__raptor.state.tick')) === frozenTick, `tick ${frozenTick}`);
  await press('KeyP');
  check('P resumes', await waitFor(`window.__raptor.phase === 'playing'`, 6000));

  // ---- tab-hidden (document.hidden is stubbed: headless pages never occlude)
  await evaluate(`Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'))`);
  check('tab-hidden auto-pauses', await waitFor(`window.__raptor.phase === 'paused'`, 6000));
  await evaluate(`Object.defineProperty(document, 'hidden', { get: () => false, configurable: true })`);
  await press('KeyP');
  check('resume after tab-hidden', await waitFor(`window.__raptor.phase === 'playing'`, 6000));

  // ---- perf window -------------------------------------------------------
  // Reset the downgrade flag: it must only ever describe this window,
  // never a downgrade from an earlier phase of the run.
  downgradeLogSeen = false;
  check('perf: fresh run boots for perf window', await load());
  await press('Enter');
  check('perf: run starts', await waitFor(`window.__raptor.phase === 'playing'`, 6000));
  await evaluate(`window.__perf = [];
    window.__frames = 0;
    (function count() { window.__frames++; requestAnimationFrame(count); })();
    clearInterval(window.__perfTimer);
    window.__perfTimer = setInterval(() => {
      const snap = window.__raptor.snapshot();
      window.__perf.push({ t: performance.now(), fps: snap.fps, level: snap.quality.level,
        name: snap.quality.name, particles: snap.particles,
        heapBytes: performance.memory ? performance.memory.usedJSHeapSize : null });
    }, 250)`);

  await key('Space', 'keyDown');
  const perfStart = Date.now();
  let wiggleRight = true;
  while (Date.now() - perfStart < PERF_SECONDS * 1000) {
    const dir = wiggleRight ? 'ArrowRight' : 'ArrowLeft';
    await key(dir, 'keyDown');
    await sleep(1000);
    await key(dir, 'keyUp');
    wiggleRight = !wiggleRight;
  }
  await key('Space', 'keyUp');
  const samples = await evaluate('window.__perf');
  const frames = await evaluate('window.__frames');
  const finalSnapshot = await evaluate('window.__raptor.snapshot()');

  const fps = fpsVerdict(samples, { downgradeSeen: downgradeSeenFromSamples(samples) || downgradeLogSeen });
  const mem = memoryVerdict(samples);
  const transitions = qualityTransitions(samples);
  const maxParticles = Math.max(0, ...samples.map((s) => s.particles || 0));
  const perfReport = {
    seconds: PERF_SECONDS, samples: samples.length,
    fps, memory: mem, qualityTransitions: transitions,
    finalQuality: finalSnapshot?.quality ?? null, finalFps: finalSnapshot?.fps ?? null,
    downgradeLogSeen, maxParticles,
    particleCapAtFinalLevel: particleCap(finalSnapshot?.quality?.level ?? 0),
    rafFrames: frames, rafAvgFps: frames ? frames / (PERF_SECONDS) : 0,
  };
  // Note: staying at quality level 0 for the whole window is the
  // healthy case (fps gate above) — the ladder itself is proven by
  // the throttled phase below, not by transitions recorded here.
  check('perf: fps >= 45 or adaptive downgrade observed', fps.pass, fps.reason);
  if (mem.available) check('perf: no runaway heap growth', mem.pass, mem.reason);
  else console.log(`SKIP  perf: heap growth (performance.memory unavailable)`);

  // Adaptive downgrade: 6x CPU throttling must walk the quality ladder
  // down (the fps EMA drops below 45 and _adaptQuality steps the level).
  // Reset the flag again so adaptiveDowngrade.downgradeLogSeen is
  // attributable to this phase only.
  downgradeLogSeen = false;
  await send('Emulation.setCPUThrottlingRate', { rate: 6 });
  check('adaptive: throttled run boots', await load());
  await press('Enter');
  const downgraded = await waitFor(`window.__raptor.snapshot().quality.level > 0`, 15000);
  const throttledSnap = await evaluate('window.__raptor.snapshot()');
  check('adaptive: CPU throttling downgrades quality', downgraded,
    throttledSnap ? `level ${throttledSnap.quality.level} (${throttledSnap.quality.name}) at ${throttledSnap.fps} fps` : '');
  perfReport.adaptiveDowngrade = {
    throttleRate: 6, downgraded, finalLevel: throttledSnap?.quality?.level ?? null,
    finalName: throttledSnap?.quality?.name ?? null, fpsAtDowngrade: throttledSnap?.fps ?? null,
    downgradeLogSeen,
  };
  await send('Emulation.setCPUThrottlingRate', { rate: 1 });

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(OUT, Buffer.from(shot.result.data, 'base64'));
  console.log(`screenshot: ${OUT}`);

  const report = {
    ticket: 18, commit, chrome: CHROME, node: process.version,
    startedAt: new Date().toISOString(), perfSeconds: PERF_SECONDS,
    checks, perf: perfReport, screenshot: OUT,
    pageErrors,
  };
  writeFileSync(REPORT, JSON.stringify(report, null, 2));
  console.log(`report: ${REPORT}`);
  console.log(`\n${checks.filter((c) => c.pass).length}/${checks.length} checks passed`);
} finally {
  ws?.close();
  chrome.kill();
  server.kill();
}
