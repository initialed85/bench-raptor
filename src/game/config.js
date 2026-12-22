/**
 * Tuning constants for the pure game core. No DOM, Canvas, or audio imports.
 *
 * GAME_CONFIG pins the shell's logical playfield size and tick rate; the
 * remaining constants tune gameplay. Modules read these instead of
 * hard-coding numbers, so balance changes stay in one place.
 */
export const GAME_CONFIG = Object.freeze({
  title: 'RAPTOR',
  canvasWidth: 960,
  canvasHeight: 720,
  tickHz: 60,
});

export function isValidConfig(config) {
  return (
    config !== null &&
    typeof config === 'object' &&
    Number.isInteger(config.canvasWidth) &&
    config.canvasWidth > 0 &&
    Number.isInteger(config.canvasHeight) &&
    config.canvasHeight > 0 &&
    Number.isInteger(config.tickHz) &&
    config.tickHz > 0
  );
}

export const PLAYER = Object.freeze({
  speed: 300, // px/s, 8-way (diagonals normalised)
  radius: 14,
  fireInterval: 0.18, // seconds between volleys
  bulletSpeed: 620,
  bulletDamage: 1,
  bulletRadius: 4,
  maxBank: 0.6, // banking value exposed to the renderer, -1..1 scaled
  invulnTime: 2.5, // respawn invulnerability period, seconds
  startLives: 3,
  maxLives: 5, // cap on lives from score milestones (see EXTRA_LIFE)
});

export const RAPID_MULTIPLIER = 0.55; // fire interval while Rapid is active
export const SPREAD_ANGLE = 0.18; // radians either side of forward for Spread

export const POWERUP = Object.freeze({
  spreadDuration: 12, // seconds
  rapidDuration: 10, // seconds
  magnetRadius: 110, // px: power-ups drift to the player inside this
  magnetSpeed: 340, // px/s while magnetised
  fallSpeed: 85, // px/s drifting down otherwise
  radius: 12,
  pickupScore: 50,
  maxBombStock: 3,
  startBombStock: 1,
});

export const WAVE = Object.freeze({
  baseSpawnInterval: 1.4, // seconds between spawns in wave 1
  minSpawnInterval: 0.35,
  spawnIntervalDecay: 0.07, // per wave
  baseWorldSpeed: 70, // px/s scroll speed in wave 1
  worldSpeedPerWave: 9,
  maxWorldSpeed: 220,
  budgetBase: 6, // enemies per wave in wave 1
  budgetPerWave: 3,
  bossBudget: 6, // total spawns on a boss wave (boss + 5 escorts)
  bannerTime: 2.5, // seconds the wave banner is shown
  bossEvery: 5,
  hpGrowth: 0.12, // +12% enemy HP per wave
  fireGrowth: 0.08, // +8% enemy fire rate per wave
  maxFireMultiplier: 2.5,
});

// Every EXTRA_LIFE.every points of score earns a life (up to
// PLAYER.maxLives). Keeps long runs recoverable without making lives free.
export const EXTRA_LIFE = Object.freeze({
  every: 10000,
});

export const COMBO = Object.freeze({
  grace: 3, // seconds of grace before the combo decays
  step: 5, // kills per +1 multiplier
  maxMultiplier: 5,
});

export const HAZARD = Object.freeze({
  baseSpawnInterval: 3.2, // seconds between hazard spawns in wave 1
  minSpawnInterval: 1.2,
  spawnIntervalDecay: 0.12,
  hp: 3,
  minRadius: 16,
  maxRadius: 30,
});
