/**
 * Power-ups: Spread (triple shot), Rapid (faster fire), Shield (absorbs
 * one hit) and Bomb (clears the screen, limited stock). Spread and Rapid
 * are timed; Shield is consumed on the next hit; Bomb is inventory spent
 * via useBomb(). Dropped power-ups drift down and magnetise toward the
 * player when close.
 */
import { PLAYER, POWERUP, RAPID_MULTIPLIER } from './config.js';
import { addFlatScore } from './score.js';
import { createPowerUp, directionTo, offPlayfield } from './entities.js';
import { pushEvent } from './events.js';

export const POWERUP_TYPES = ['spread', 'rapid', 'shield', 'bomb'];

/** Apply a picked-up power-up. Bomb stock is capped at maxBombStock. */
export function applyPowerUp(state, type) {
  switch (type) {
    case 'spread':
      state.spreadTimer = POWERUP.spreadDuration;
      break;
    case 'rapid':
      state.rapidTimer = POWERUP.rapidDuration;
      break;
    case 'shield':
      state.shield = true;
      break;
    case 'bomb':
      if (state.bombs < POWERUP.maxBombStock) state.bombs += 1;
      break;
    default:
      throw new Error(`unknown power-up type: ${type}`);
  }
  pushEvent(state, 'pickup', { powerUp: type });
  addFlatScore(state, POWERUP.pickupScore);
}

export function isSpreadActive(state) {
  return state.spreadTimer > 0;
}

export function isRapidActive(state) {
  return state.rapidTimer > 0;
}

/** Effective player fire interval, halved-ish while Rapid is active. */
export function fireInterval(state) {
  return PLAYER.fireInterval * (isRapidActive(state) ? RAPID_MULTIPLIER : 1);
}

/** Spend one bomb: destroys every enemy and all enemy bullets. */
export function useBomb(state) {
  if (state.bombs <= 0 || state.phase === 'gameover') return false;
  state.bombs -= 1;
  for (const enemy of state.enemies) {
    addFlatScore(state, enemy.score); // flat: a bomb is not a combo kill
  }
  state.enemies.length = 0;
  state.enemyBullets.length = 0;
  pushEvent(state, 'bomb');
  return true;
}

/** Drop a power-up at a position (type chosen by the caller's rng). */
export function dropPowerUp(state, type, x, y) {
  state.powerups.push(createPowerUp(type, x, y));
}

/** Advance dropped power-ups: fall, magnetise when close, cull off-screen. */
export function updatePowerups(state, dt) {
  const player = state.player;
  state.powerups = state.powerups.filter((pu) => {
    pu.t += dt;
    const dx = player.x - pu.x;
    const dy = player.y - pu.y;
    if (player.alive && dx * dx + dy * dy <= POWERUP.magnetRadius ** 2) {
      const dir = directionTo(pu, player);
      pu.vx = dir.x * POWERUP.magnetSpeed;
      pu.vy = dir.y * POWERUP.magnetSpeed;
    } else {
      pu.vx = 0;
      pu.vy = POWERUP.fallSpeed;
    }
    pu.x += pu.vx * dt;
    pu.y += pu.vy * dt;
    return !offPlayfield(pu);
  });
}

/** Expire timed power-ups (Spread / Rapid). */
export function updatePowerupTimers(state, dt) {
  if (state.spreadTimer > 0) state.spreadTimer = Math.max(0, state.spreadTimer - dt);
  if (state.rapidTimer > 0) state.rapidTimer = Math.max(0, state.rapidTimer - dt);
}
