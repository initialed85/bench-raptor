/**
 * Audio tests (ticket 16): a recording fake AudioContext drives the synth
 * engine without a browser, and the pure core is checked for the events
 * the engine consumes. Zero binary audio assets is already guarded by
 * tools/render.test.mjs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { createAudioEngine, MAX_VOICES } from '../src/audio/audio.js';
import { MUTED_KEY } from '../src/ui/storage.js';
import { createGame, damagePlayer } from '../src/game/state.js';
import { update } from '../src/game/update.js';
import { GAME_CONFIG } from '../src/game/config.js';
import { startWave } from '../src/game/waves.js';
import { applyPowerUp, useBomb } from '../src/game/powerups.js';
import { damageEnemy } from '../src/game/enemies.js';

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
    _map: map,
  };
}

class FakeParam {
  constructor() { this.value = 0; this.calls = []; }
  setValueAtTime(v, t) { this.value = v; this.calls.push(['set', v, t]); }
  exponentialRampToValueAtTime(v, t) { this.calls.push(['exp', v, t]); }
  linearRampToValueAtTime(v, t) { this.calls.push(['lin', v, t]); }
}

class FakeNode {
  constructor() { this.connections = []; this.started = []; this.stopped = []; this.onended = null; }
  connect(dest) { this.connections.push(dest); }
  disconnect() {}
  start(when) { this.started.push(when); }
  stop(when) { this.stopped.push(when); }
}

class FakeAudioContext {
  constructor() {
    this.currentTime = 1;
    this.sampleRate = 44100;
    this.state = 'running';
    this.destination = { kind: 'destination' };
    this.resumeCalls = 0;
    this.oscillators = []; this.gains = []; this.sources = []; this.filters = []; this.buffers = [];
  }
  resume() { this.resumeCalls++; this.state = 'running'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
  createOscillator() {
    const node = new FakeNode();
    node.type = 'sine'; node.frequency = new FakeParam();
    this.oscillators.push(node); return node;
  }
  createGain() {
    const node = new FakeNode();
    node.gain = new FakeParam();
    this.gains.push(node); return node;
  }
  createBiquadFilter() {
    const node = new FakeNode();
    node.type = 'lowpass'; node.frequency = new FakeParam(); node.Q = new FakeParam();
    this.filters.push(node); return node;
  }
  createBufferSource() {
    const node = new FakeNode();
    node.buffer = null;
    this.sources.push(node); return node;
  }
  createBuffer(channels, length, sampleRate) {
    const buffer = { channels, length, sampleRate, getChannelData: () => new Float32Array(length) };
    this.buffers.push(buffer); return buffer;
  }
}

function makeEngine({ storage = fakeStorage(), muted } = {}) {
  const contexts = [];
  const engine = createAudioEngine({
    storage, muted,
    contextFactory: () => { const ctx = new FakeAudioContext(); contexts.push(ctx); return ctx; },
  });
  return { engine, contexts, storage };
}

/* ---- lazy context / unlock ---------------------------------------------- */

test('no AudioContext is created until unlock(); play() before unlock is a silent no-op', () => {
  const { engine, contexts } = makeEngine();
  assert.equal(engine.isUnlocked(), false);
  assert.equal(engine.play({ type: 'shoot' }), false);
  assert.equal(engine.play('shoot'), false);
  assert.equal(contexts.length, 0);
  assert.equal(engine.unlock(), true);
  assert.equal(contexts.length, 1);
  assert.equal(engine.isUnlocked(), true);
  assert.equal(engine.unlock(), true, 'second unlock reuses the context');
  assert.equal(contexts.length, 1);
});

test('a throwing context factory degrades silently', () => {
  const engine = createAudioEngine({
    storage: fakeStorage(),
    contextFactory: () => { throw new Error('no audio'); },
  });
  assert.equal(engine.unlock(), false);
  assert.equal(engine.play({ type: 'shoot' }), false);
});

test('unlock wires a master gain to the destination', () => {
  const { engine, contexts } = makeEngine();
  engine.unlock();
  const [ctx] = contexts;
  assert.equal(ctx.gains.length, 1);
  assert.equal(ctx.gains[0].connections[0], ctx.destination);
  assert.equal(ctx.gains[0].gain.value, 1);
});

/* ---- voices -------------------------------------------------------------- */

test('shoot is a falling square tone; pickup is two ascending sines; boss alarm is four tones', () => {
  const { engine, contexts } = makeEngine();
  engine.unlock();
  const [ctx] = contexts;

  assert.equal(engine.play({ type: 'shoot' }), true);
  assert.equal(ctx.oscillators.length, 1);
  assert.equal(ctx.oscillators[0].type, 'square');
  assert.ok(ctx.oscillators[0].frequency.calls.some(([kind]) => kind === 'exp'), 'frequency sweeps down');
  assert.equal(ctx.oscillators[0].started.length, 1);

  assert.equal(engine.play({ type: 'pickup' }), true);
  assert.equal(ctx.oscillators.length, 3, 'pickup adds two notes');

  assert.equal(engine.play({ type: 'boss' }), true);
  assert.equal(ctx.oscillators.length, 7, 'boss alarm adds four tones');
  assert.equal(engine.play({ type: 'nonsense' }), false);
});

test('explosion uses a filtered noise burst, bigger for a boss; bomb and playerHit also fire', () => {
  const { engine, contexts } = makeEngine();
  engine.unlock();
  const [ctx] = contexts;

  engine.play({ type: 'explosion', kind: 'drone' });
  assert.equal(ctx.sources.length, 1);
  assert.equal(ctx.filters.length, 1);
  assert.equal(ctx.buffers.length, 1, 'noise buffer generated once and reused');

  engine.play({ type: 'explosion', boss: true });
  assert.equal(ctx.sources.length, 2);
  assert.equal(ctx.buffers.length, 1, 'still reusing the noise buffer');
  assert.equal(engine.play({ type: 'bomb' }), true);
  assert.equal(engine.play({ type: 'playerHit' }), true);
});

test('voice pool caps simultaneous one-shots', () => {
  const { engine } = makeEngine();
  engine.unlock();
  for (let i = 0; i < MAX_VOICES; i++) assert.equal(engine.play({ type: 'shoot' }), true);
  assert.equal(engine.activeVoices, MAX_VOICES);
  assert.equal(engine.play({ type: 'shoot' }), false, 'excess voice is dropped, not queued');
});

test('handleEvents plays a core event snapshot without mutating it', () => {
  const { engine } = makeEngine();
  engine.unlock();
  const events = [{ type: 'shoot' }, { type: 'pickup' }, { type: 'unknown' }, { type: 'explosion', boss: true }];
  assert.equal(engine.handleEvents(events), 3);
  assert.equal(events.length, 4, 'renderer still drains the original queue');
  assert.equal(engine.handleEvents(null), 0);
});

/* ---- mute ---------------------------------------------------------------- */

test('mute persists in storage and silences play(); unmuting restores sound', () => {
  const { engine, contexts, storage } = makeEngine();
  engine.unlock();
  const [ctx] = contexts;

  assert.equal(engine.toggleMute(), true);
  assert.equal(storage._map.get(MUTED_KEY), '1');
  assert.equal(ctx.gains[0].gain.value, 0);
  assert.equal(engine.play({ type: 'shoot' }), false, 'muted engine schedules nothing');

  assert.equal(engine.toggleMute(), false);
  assert.equal(storage._map.get(MUTED_KEY), '0');
  assert.equal(ctx.gains[0].gain.value, 1);
  assert.equal(engine.play({ type: 'shoot' }), true, 'unmuting restores sound');
});

test('initial mute is read from storage before unlock', () => {
  const storage = fakeStorage();
  storage.setItem(MUTED_KEY, '1');
  const { engine, contexts } = makeEngine({ storage });
  assert.equal(engine.isMuted(), true);
  engine.unlock();
  assert.equal(contexts[0].gains[0].gain.value, 0);
});

test('setMuted works before the context exists (M on the title screen)', () => {
  const { engine, storage } = makeEngine();
  assert.equal(engine.setMuted(true), true);
  assert.equal(storage._map.get(MUTED_KEY), '1');
  assert.equal(engine.isUnlocked(), false);
});

/* ---- engine hum ---------------------------------------------------------- */

test('engine hum starts once while playing, stops on pause, no-op before unlock', () => {
  const { engine, contexts } = makeEngine();
  engine.setPlaying(true); // no context yet: must not throw
  engine.unlock();
  const [ctx] = contexts;

  engine.setPlaying(true);
  assert.equal(ctx.oscillators.length, 2);
  engine.setPlaying(true);
  assert.equal(ctx.oscillators.length, 2, 'second start does not double the hum');

  engine.setPlaying(false);
  assert.ok(ctx.oscillators.every((o) => o.stopped.length === 1), 'hum oscillators stopped');
  engine.setPlaying(false); // idempotent
});

test('dispose stops the hum, closes the context and silences play()', () => {
  const { engine, contexts } = makeEngine();
  engine.unlock();
  engine.setPlaying(true);
  engine.dispose();
  assert.equal(contexts[0].state, 'closed');
  assert.equal(engine.isUnlocked(), false);
  assert.equal(engine.play({ type: 'shoot' }), false);
});

/* ---- core events --------------------------------------------------------- */

test('core emits shoot and explosion events when a bullet kills an enemy', () => {
  const state = createGame(7);
  state.phase = 'playing';
  state.enemies.push({
    type: 'drone', x: state.player.x, y: state.player.y - 120,
    vx: 0, vy: 0, hp: 1, maxHp: 1, radius: 22, score: 100, fireTimer: 99,
    variant: 0, phase: 0,
  });
  const before = state.score;
  for (let i = 0; i < 90 && state.score === before; i++) {
    update(state, { left: false, right: false, up: false, down: false, fire: true, useBomb: false }, 1 / GAME_CONFIG.tickHz);
  }
  assert.ok(state.score > before);
  const types = state.events.map((e) => e.type);
  assert.ok(types.includes('shoot'), `expected shoot in ${types}`);
  assert.ok(types.includes('explosion'), `expected explosion in ${types}`);
});

test('core emits pickup, boss, bomb and playerHit events', () => {
  const state = createGame(3);
  applyPowerUp(state, 'rapid');
  assert.deepEqual(state.events.at(-1), { type: 'pickup', powerUp: 'rapid' });

  state.wave = 4;
  startWave(state); // wave 5: boss wave
  assert.equal(state.events.at(-1).type, 'boss');

  state.bombs = 1;
  assert.equal(useBomb(state), true);
  assert.equal(state.events.at(-1).type, 'bomb');

  state.events.length = 0;
  state.player.invuln = 0;
  state.shield = false;
  damagePlayer(state);
  assert.equal(state.events.at(-1).type, 'playerHit');
});

test('damageEnemy emits a boss explosion for a boss kill', () => {
  const state = createGame(5);
  const boss = { type: 'boss', x: 10, y: 20, hp: 1, armour: 0, score: 2000, dropChance: 0 };
  assert.equal(damageEnemy(state, boss, 1), true);
  assert.deepEqual(state.events.at(-1), {
    type: 'explosion', kind: 'boss', boss: true, x: 10, y: 20, score: 2000,
  });
});
