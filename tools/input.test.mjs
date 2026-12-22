/**
 * Input router tests (ticket 15): WASD/arrows 8-way, Space/mouse/touch
 * fire, one-frame bomb edge, action queue draining, joystick dead-zone.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInput } from '../src/input/router.js';

test('WASD and arrows both drive 8-way movement, released cleanly', () => {
  const input = createInput();
  input.keyDown('KeyA'); input.keyDown('ArrowUp');
  assert.deepEqual(input.snapshot(), {
    left: true, right: false, up: true, down: false, fire: false, useBomb: false,
  });
  input.keyUp('KeyA');
  assert.equal(input.snapshot().left, false);
  input.keyDown('KeyD'); input.keyDown('ArrowDown');
  const s = input.snapshot();
  assert.equal(s.right, true);
  assert.equal(s.down, true);
  assert.equal(s.up, true);
});

test('Space, held mouse and touch fire all raise fire', () => {
  const input = createInput();
  assert.equal(input.snapshot().fire, false);
  input.keyDown('Space');
  assert.equal(input.snapshot().fire, true);
  input.keyUp('Space');
  input.setPointerFire(true);
  assert.equal(input.snapshot().fire, true);
  input.setPointerFire(false);
  input.setTouchFire(true);
  assert.equal(input.snapshot().fire, true);
  input.setTouchFire(false);
  assert.equal(input.snapshot().fire, false);
});

test('bomb is a one-frame edge: queued once, consumed by one poll', () => {
  const input = createInput();
  input.keyDown('KeyB');
  assert.equal(input.poll().input.useBomb, true);
  assert.equal(input.poll().input.useBomb, false);
  // Holding B (auto-repeat) must not re-queue it.
  input.keyDown('KeyB', { repeat: true });
  assert.equal(input.poll().input.useBomb, false);
});

test('edge actions drain once per poll and ignore key repeat', () => {
  const input = createInput();
  input.keyDown('KeyP');
  input.keyDown('KeyP', { repeat: true });
  input.keyDown('Enter');
  assert.deepEqual(input.poll().actions, ['toggle-pause', 'confirm']);
  assert.deepEqual(input.poll().actions, []);
  input.keyDown('Escape');
  assert.deepEqual(input.poll().actions, ['toggle-pause']);
});

test('joystick uses a dead-zone and clamps to -1..1', () => {
  const input = createInput();
  input.setTouchVector(0.2, -0.1);
  assert.deepEqual([input.snapshot().left, input.snapshot().right, input.snapshot().up, input.snapshot().down], [false, false, false, false]);
  input.setTouchVector(-0.8, -0.9);
  assert.equal(input.snapshot().left, true);
  assert.equal(input.snapshot().up, true);
  input.setTouchVector(2, 2); // clamped
  assert.equal(input.snapshot().right, true);
  assert.equal(input.snapshot().down, true);
});

test('releaseAll clears held keys, pointer, touch and joystick', () => {
  const input = createInput();
  input.keyDown('KeyA'); input.setPointerFire(true);
  input.setTouchFire(true); input.setTouchVector(-1, -1);
  input.releaseAll();
  assert.deepEqual(input.snapshot(), {
    left: false, right: false, up: false, down: false, fire: false, useBomb: false,
  });
});

test('synthetic input drives the core: jet moves, fires, enemies spawn', async () => {
  const { createGame } = await import('../src/game/state.js');
  const { update } = await import('../src/game/update.js');
  const { GAME_CONFIG } = await import('../src/game/config.js');
  const input = createInput();
  const state = createGame(42);
  const startX = state.player.x;

  input.keyDown('ArrowRight');
  input.keyDown('Space');
  // 240 steps = 4s: past the 3s opening banner, where input is live.
  for (let i = 0; i < 240; i++) {
    const { input: snapshot } = input.poll();
    update(state, snapshot, 1 / GAME_CONFIG.tickHz);
  }
  assert.ok(state.player.x > startX + 50, 'jet should move right under ArrowRight');
  assert.ok(state.bullets.length > 0, 'holding Space should keep firing');
  // Past the opening banner, waves spawn enemies.
  for (let i = 0; i < 300; i++) {
    const { input: snapshot } = input.poll();
    update(state, snapshot, 1 / GAME_CONFIG.tickHz);
  }
  assert.ok(state.enemies.length > 0 || state.score > 0, 'enemies should spawn or be shot');
});
