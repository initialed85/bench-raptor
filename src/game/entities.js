/**
 * Plain-object factories and small geometry helpers shared by the core.
 * Entities are data only; behaviour lives in the modules that update them.
 */
import { GAME_CONFIG, PLAYER, POWERUP } from './config.js';

export function playfield() {
  return { width: GAME_CONFIG.canvasWidth, height: GAME_CONFIG.canvasHeight };
}

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/** Keep a circle's centre inside the playfield, shrunk by its radius. */
export function clampToPlayfield(entity) {
  const { width, height } = playfield();
  entity.x = clamp(entity.x, entity.radius, width - entity.radius);
  entity.y = clamp(entity.y, entity.radius, height - entity.radius);
  return entity;
}

export function createPlayer() {
  const { width, height } = playfield();
  return {
    x: width / 2,
    y: height - 60,
    vx: 0,
    vy: 0,
    radius: PLAYER.radius,
    alive: true,
    bank: 0, // -maxBank..maxBank, derived from horizontal velocity
    fireCooldown: 0,
    invuln: 0, // seconds of invulnerability remaining
  };
}

export function createBullet(x, y, vx, vy, damage, radius) {
  return { x, y, vx, vy, radius, damage, friendly: true };
}

export function createEnemyBullet(x, y, vx, vy, radius = 5) {
  return { x, y, vx, vy, radius, damage: 1, friendly: false };
}

export function createPowerUp(type, x, y) {
  return { type, x, y, vx: 0, vy: POWERUP.fallSpeed, radius: POWERUP.radius, t: 0 };
}

export function createHazard(x, y, radius, hp) {
  return { x, y, radius, hp, maxHp: hp, t: 0 };
}

/** Circle-vs-circle overlap (centres + radii). */
export function circlesOverlap(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const r = a.radius + b.radius;
  return dx * dx + dy * dy <= r * r;
}

/** Unit vector from `from` to `to` (zero vector when coincident). */
export function directionTo(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  return len === 0 ? { x: 0, y: 0 } : { x: dx / len, y: dy / len };
}

export function offPlayfield(entity, margin = 40) {
  const { width, height } = playfield();
  return (
    entity.x < -margin || entity.x > width + margin ||
    entity.y < -margin || entity.y > height + margin
  );
}
