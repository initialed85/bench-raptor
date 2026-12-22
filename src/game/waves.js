/**
 * Wave escalation and spawning. `waveParams` is pure: same wave in, same
 * numbers out, so tests can assert scaling directly. Spawning consumes
 * `state.rng`, keeping the whole game deterministic per seed. Every
 * WAVE.bossEvery-th wave starts with a mini-boss instead of a trickle.
 */
import { WAVE } from './config.js';
import { availableArchetypes, createEnemy, isBossWave } from './enemies.js';
import { playfield } from './entities.js';
import { pushEvent } from './events.js';

export function waveParams(wave) {
  const n = Math.max(1, wave);
  return {
    spawnInterval: Math.max(WAVE.minSpawnInterval, WAVE.baseSpawnInterval - WAVE.spawnIntervalDecay * (n - 1)),
    hpMultiplier: 1 + WAVE.hpGrowth * (n - 1),
    fireRateMultiplier: Math.min(WAVE.maxFireMultiplier, 1 + WAVE.fireGrowth * (n - 1)),
    worldSpeed: Math.min(WAVE.maxWorldSpeed, WAVE.baseWorldSpeed + WAVE.worldSpeedPerWave * (n - 1)),
    // Boss waves are the set-piece: the boss plus a handful of escorts,
    // not the full formula budget on top of it.
    budget: isBossWave(n) ? WAVE.bossBudget : WAVE.budgetBase + WAVE.budgetPerWave * (n - 1),
    isBossWave: isBossWave(n),
  };
}

/** Begin the next wave: banner timer has expired, apply scaling, maybe boss. */
export function startWave(state) {
  state.wave += 1;
  const params = waveParams(state.wave);
  state.spawnInterval = params.spawnInterval;
  state.hpMultiplier = params.hpMultiplier;
  state.fireRateMultiplier = params.fireRateMultiplier;
  state.worldSpeed = params.worldSpeed;
  state.budget = params.budget;
  state.spawned = 0;
  state.spawnTimer = params.spawnInterval;
  state.phase = 'playing';
  if (params.isBossWave) spawnBoss(state);
}

/** Show the banner for the upcoming wave (state.wave + 1). */
export function startBanner(state) {
  state.phase = 'banner';
  state.bannerTimer = WAVE.bannerTime;
  state.bannerText = `WAVE ${state.wave + 1}`;
  state.enemies.length = 0;
  state.enemyBullets.length = 0;
}

function spawnBoss(state) {
  const { width } = playfield();
  const boss = createEnemy('boss', width / 2, state.wave, state.rng, state.hpMultiplier);
  state.enemies.push(boss);
  pushEvent(state, 'boss', { x: boss.x, y: boss.y });
  state.spawned += 1;
}

/** Spawn one enemy of a wave-appropriate archetype at a random x. */
export function spawnEnemy(state) {
  const { width } = playfield();
  const types = availableArchetypes(state.wave);
  const type = state.rng.pick(types);
  const x = state.rng.range(40, width - 40);
  state.enemies.push(createEnemy(type, x, state.wave, state.rng, state.hpMultiplier));
  state.spawned += 1;
}

/** Advance spawning while a wave is playing; true when the wave is done. */
export function updateSpawning(state, dt) {
  if (state.spawned < state.budget) {
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnEnemy(state);
      state.spawnTimer = state.spawnInterval;
    }
  }
  return state.spawned >= state.budget && state.enemies.length === 0;
}
