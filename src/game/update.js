/**
 * The fixed-step core update. `update(state, input, dt)` advances one tick
 * and returns the state. Input is plain data: {left, right, up, down,
 * fire, useBomb}. The renderer drives this from rAF at GAME_CONFIG.tickHz;
 * tests drive it directly. All randomness comes from state.rng.
 */
import { PLAYER } from './config.js';
import { clampToPlayfield } from './entities.js';
import { tryFire, updateBullets } from './bullets.js';
import { updateEnemies } from './enemies.js';
import { updateSpawning, startWave, startBanner } from './waves.js';
import { updateHazards } from './hazards.js';
import { resolveCollisions } from './collisions.js';
import { updatePowerups, updatePowerupTimers, useBomb } from './powerups.js';
import { updateCombo } from './score.js';

/** 8-way movement, clamped to the playfield; bank derives from vx. */
export function updatePlayer(state, input, dt) {
  const player = state.player;
  if (!player.alive) return;
  let dx = 0;
  let dy = 0;
  if (input.left) dx -= 1;
  if (input.right) dx += 1;
  if (input.up) dy -= 1;
  if (input.down) dy += 1;
  const len = Math.hypot(dx, dy) || 1;
  player.vx = (dx / len) * PLAYER.speed;
  player.vy = (dy / len) * PLAYER.speed;
  player.x += player.vx * dt;
  player.y += player.vy * dt;
  clampToPlayfield(player);
  player.bank = Math.max(-PLAYER.maxBank, Math.min(PLAYER.maxBank, (player.vx / PLAYER.speed) * PLAYER.maxBank));
  if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);
}

export function update(state, input = {}, dt = 1 / 60) {
  state.tick += 1;
  if (state.phase === 'gameover') return state;

  if (state.phase === 'banner') {
    state.bannerTimer -= dt;
    updatePlayer(state, input, dt);
    updateHazards(state, dt);
    if (state.bannerTimer <= 0) startWave(state);
    return state;
  }

  if (input.useBomb) useBomb(state);
  updatePlayer(state, input, dt);
  if (input.fire) tryFire(state, dt);
  const waveDone = updateSpawning(state, dt);
  updateHazards(state, dt);
  updateBullets(state, dt);
  updateEnemies(state, dt);
  resolveCollisions(state);
  updatePowerups(state, dt);
  updatePowerupTimers(state, dt);
  updateCombo(state, dt);

  if (waveDone && state.phase === 'playing') startBanner(state);
  return state;
}
