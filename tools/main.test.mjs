/**
 * Main-loop helpers (ticket 15): fixed-step accumulator, phase
 * transitions, HUD view-model and hi-score/mute persistence. The DOM
 * wiring itself is exercised by tools/play-probe.mjs in a real browser.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFixedStep, nextPhase } from '../src/main.js';
import { hudView, renderHud } from '../src/ui/hud.js';
import { loadHiScore, saveHiScore, loadMuted, saveMuted, HI_SCORE_KEY, MUTED_KEY } from '../src/ui/storage.js';
import { createGame } from '../src/game/state.js';
import { update } from '../src/game/update.js';
import { GAME_CONFIG } from '../src/game/config.js';

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
    _map: map,
  };
}

test('fixed step: first call baselines, then counts whole steps', () => {
  const step = createFixedStep({ stepMs: 100, maxSteps: 5 });
  assert.equal(step.advance(0), 0);
  assert.equal(step.advance(99), 0);
  assert.equal(step.advance(100), 1);
  assert.equal(step.advance(350), 2); // 250ms elapsed -> 2 steps, 50ms carried
  assert.equal(step.advance(351), 0);
});

test('fixed step drops backlog beyond maxSteps instead of spiralling', () => {
  const step = createFixedStep({ stepMs: 100, maxSteps: 3 });
  step.advance(0);
  assert.equal(step.advance(10_000), 3);
  assert.equal(step.advance(10_100), 1); // no catch-up burst
});

test('fixed step defaults to the core tick rate', () => {
  const step = createFixedStep();
  step.advance(0);
  assert.equal(step.advance(1000 / GAME_CONFIG.tickHz), 1);
});

test('phase transitions: pause toggles, confirm starts/restarts, restart only from gameover', () => {
  assert.equal(nextPhase('playing', 'toggle-pause'), 'paused');
  assert.equal(nextPhase('paused', 'toggle-pause'), 'playing');
  assert.equal(nextPhase('title', 'toggle-pause'), 'title');
  assert.equal(nextPhase('title', 'confirm'), 'playing');
  assert.equal(nextPhase('gameover', 'confirm'), 'playing');
  assert.equal(nextPhase('gameover', 'restart'), 'playing');
  assert.equal(nextPhase('playing', 'restart'), 'playing');
  assert.equal(nextPhase('playing', 'mute'), 'playing'); // mute handled separately
});

test('hudView maps core state, ceilings timers, floors wave at 1', () => {
  const view = hudView({
    score: 1250, lives: 2, wave: 0, spreadTimer: 7.2, rapidTimer: 0,
    shield: true, bombs: 2, comboCount: 3,
  }, 5000);
  assert.deepEqual(view, {
    score: 1250, hiScore: 5000, lives: 2, wave: 1,
    spread: 8, rapid: 0, shield: true, bombs: 2, combo: 3,
  });
});

test('renderHud writes text, shows active timers, hides the rest', () => {
  const elements = new Map();
  const get = (id) => {
    if (!elements.has(id)) elements.set(id, { textContent: '', hidden: false });
    return elements.get(id);
  };
  renderHud(get, hudView({ score: 10, lives: 3, wave: 1, spreadTimer: 4.1, rapidTimer: 0, shield: false, bombs: 1 }, 0));
  assert.equal(get('hud-score').textContent, '10');
  assert.equal(get('hud-timers').textContent, 'SPREAD 5s');
  assert.equal(get('hud-timers').hidden, false);
  renderHud(get, hudView({ score: 10, lives: 3, wave: 1, spreadTimer: 0, rapidTimer: 0, shield: false, bombs: 1 }, 0));
  assert.equal(get('hud-timers').hidden, true);
});

test('hi-score persists, only ever rises; mute flag round-trips', () => {
  const storage = fakeStorage();
  assert.equal(loadHiScore(storage), 0);
  assert.equal(saveHiScore(storage, 100), 100);
  assert.equal(saveHiScore(storage, 50), 100);
  assert.equal(loadHiScore(storage), 100);
  assert.equal(storage._map.get(HI_SCORE_KEY), '100');
  assert.equal(loadMuted(storage), false);
  saveMuted(storage, true);
  assert.equal(loadMuted(storage), true);
  assert.equal(storage._map.get(MUTED_KEY), '1');
});

test('storage tolerates a throwing backend', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(loadHiScore(broken), 0);
  assert.equal(saveHiScore(broken, 42), 42); // falls back to the passed score
  assert.equal(loadMuted(broken), false);
});

test('score increases when a fired bullet kills an enemy', () => {
  const state = createGame(7);
  // Skip the opening banner and put a drone straight ahead of the jet.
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
  assert.ok(state.score > before, `expected score to rise from ${before}`);
});
