/**
 * Terrain hazards: obstacles scrolling down at the wave's world speed.
 * They block both friendly and enemy fire (bullets hitting a hazard damage
 * it instead) and hurt the player on contact. Spawning is rng-driven, so
 * hazard placement is part of the seeded determinism.
 */
import { HAZARD, WAVE } from './config.js';
import { createHazard, offPlayfield, playfield } from './entities.js';

export function hazardSpawnInterval(wave) {
  const n = Math.max(1, wave);
  return Math.max(HAZARD.minSpawnInterval, HAZARD.baseSpawnInterval - HAZARD.spawnIntervalDecay * (n - 1));
}

export function spawnHazard(state) {
  const { width } = playfield();
  const radius = state.rng.range(HAZARD.minRadius, HAZARD.maxRadius);
  const x = state.rng.range(radius, width - radius);
  state.hazards.push(createHazard(x, -radius, radius, HAZARD.hp));
}

export function updateHazards(state, dt) {
  if (state.phase === 'playing') {
    state.hazardTimer -= dt;
    if (state.hazardTimer <= 0) {
      spawnHazard(state);
      state.hazardTimer = hazardSpawnInterval(state.wave);
    }
  }
  state.hazards = state.hazards.filter((hazard) => {
    hazard.t += dt;
    hazard.y += state.worldSpeed * dt;
    return !offPlayfield(hazard, 40);
  });
}

/** Damage a hazard; returns true when destroyed. */
export function damageHazard(hazard, damage) {
  hazard.hp -= damage;
  return hazard.hp <= 0;
}
