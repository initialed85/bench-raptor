/**
 * DOM-free render helpers: seeded RNG, the adaptive-quality ladder, particle
 * budgets and the sprite catalogue metadata. Browser modules (sprites.js,
 * renderer.js) import these; node --test covers this file directly, so the
 * quality/particle rules stay verifiable without a canvas.
 *
 * Render-only: nothing here reads or writes game state.
 */

/** mulberry32: small deterministic PRNG. Same seed -> same sequence. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Inclusive integer in [min, max] from an rng function returning [0, 1). */
export function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

/** Float in [min, max) from an rng function returning [0, 1). */
export function randRange(rng, min, max) {
  return min + rng() * (max - min);
}

/** Pick one element using rng; returns undefined for an empty list. */
export function pick(rng, list) {
  if (!list || list.length === 0) return undefined;
  return list[Math.floor(rng() * list.length) % list.length];
}

/**
 * Adaptive-quality ladder, best -> worst. `dpr` is the devicePixelRatio cap
 * applied at resize; `particleScale` multiplies spawn counts; `glow` gates the
 * additive glow pass; `trails` gates bullet-trail lines. Level 0 is the
 * default on a decent desktop; downgrades are stepped, never cliff-edged.
 */
export const QUALITY_LADDER = Object.freeze([
  Object.freeze({ level: 0, name: 'high', dpr: 2, particleScale: 1, glow: true, trails: true }),
  Object.freeze({ level: 1, name: 'medium', dpr: 1.5, particleScale: 0.65, glow: true, trails: true }),
  Object.freeze({ level: 2, name: 'low', dpr: 1, particleScale: 0.4, glow: false, trails: false }),
  Object.freeze({ level: 3, name: 'minimal', dpr: 1, particleScale: 0.2, glow: false, trails: false }),
]);

export const MAX_DPR = 2;

/** Clamp a requested DPR to [1, min(MAX_DPR, quality dpr cap)]. */
export function clampDpr(requested, qualityLevel = 0) {
  const cap = QUALITY_LADDER[clampQualityLevel(qualityLevel)].dpr;
  const dpr = Number.isFinite(requested) && requested > 0 ? requested : 1;
  return Math.min(MAX_DPR, cap, dpr);
}

export function clampQualityLevel(level) {
  const n = Math.trunc(Number(level) || 0);
  return Math.min(QUALITY_LADDER.length - 1, Math.max(0, n));
}

export function qualityAt(level) {
  return QUALITY_LADDER[clampQualityLevel(level)];
}

/** One step worse than `level`, or the worst level if already there. */
export function downgrade(level) {
  return Math.min(QUALITY_LADDER.length - 1, clampQualityLevel(level) + 1);
}

/** One step better than `level`, or the best level if already there. */
export function upgrade(level) {
  return Math.max(0, clampQualityLevel(level) - 1);
}

/**
 * Decide the next quality level from a smoothed fps reading.
 * Below 45 fps -> downgrade; above 57 fps -> upgrade; in between, hold.
 * Returns the input level unchanged when no change is warranted.
 */
export function qualityForFps(level, fps) {
  if (!Number.isFinite(fps) || fps <= 0) return clampQualityLevel(level);
  if (fps < 45) return downgrade(level);
  if (fps > 57) return upgrade(level);
  return clampQualityLevel(level);
}

/** Hard cap on live particles per quality level (reduced motion halves it). */
export const PARTICLE_CAPS = Object.freeze([420, 280, 160, 80]);

export function particleCap(level, reducedMotion = false) {
  const cap = PARTICLE_CAPS[clampQualityLevel(level)];
  return reducedMotion ? Math.floor(cap / 2) : cap;
}

/** Effective spawn multiplier: quality scale, reduced-motion cut. */
export function particleScale(level, reducedMotion = false) {
  const scale = qualityAt(level).particleScale;
  return reducedMotion ? scale * 0.35 : scale;
}

/** Scale a requested spawn count by quality/reduced-motion, floor at 1 (unless 0). */
export function budgetCount(count, level, reducedMotion = false) {
  if (!count || count <= 0) return 0;
  return Math.max(1, Math.round(count * particleScale(level, reducedMotion)));
}

/**
 * Screen-shake magnitude after `dt` seconds of decay, exponential.
 * `decay` is the per-second falloff rate (higher = settles faster).
 */
export function shakeDecay(magnitude, dt, decay = 6) {
  if (!Number.isFinite(magnitude) || magnitude <= 0) return 0;
  return magnitude * Math.exp(-Math.max(0, dt) * decay);
}

/**
 * Invulnerability / hit-flash blink gate: visible only during the on-phase.
 * The blink period is never faster than 3 flashes per second (period >= 1/3s)
 * so `prefers-reduced-motion` users never see strobing above 3/s.
 */
export function blinkVisible(phaseSeconds, periodSeconds = 0.34) {
  const period = Math.max(1 / 3, periodSeconds || 0.34);
  const t = Number.isFinite(phaseSeconds) ? phaseSeconds : 0;
  return (t % period) < period / 2;
}

/** "+100" popup text for a kill; combo >= 2 appends "x2 COMBO" style text. */
export function killPopupText(scoreValue, combo) {
  const value = Number.isFinite(scoreValue) ? Math.trunc(scoreValue) : 0;
  const c = Number.isFinite(combo) ? Math.trunc(combo) : 0;
  return c >= 2 ? `+${value}  x${c} COMBO` : `+${value}`;
}

/**
 * Sprite catalogue: the single source of truth for what the factory draws.
 * `w`/`h` are offscreen-canvas pixel sizes (logical, pre-DPR — sprites are
 * drawn once and scaled by the renderer). `kind` groups draw routines;
 * `variants` lists tint names the factory pre-renders.
 */
export const SPRITE_CATALOGUE = Object.freeze([
  { name: 'player', kind: 'player', w: 56, h: 64, variants: ['default', 'shield'] },
  { name: 'drone', kind: 'enemy', w: 44, h: 40, variants: ['red', 'orange'] },
  { name: 'weaver', kind: 'enemy', w: 52, h: 36, variants: ['cyan', 'violet'] },
  { name: 'gunship', kind: 'enemy', w: 64, h: 48, variants: ['green', 'amber'] },
  { name: 'tank', kind: 'enemy', w: 72, h: 60, variants: ['steel', 'rust'] },
  { name: 'boss', kind: 'boss', w: 176, h: 128, variants: ['default'] },
  { name: 'bullet', kind: 'bullet', w: 10, h: 20, variants: ['default'] },
  { name: 'enemyBullet', kind: 'bullet', w: 14, h: 14, variants: ['default'] },
  { name: 'hazard', kind: 'hazard', w: 56, h: 48, variants: ['rock', 'crystal'] },
  { name: 'powerup-spread', kind: 'powerup', w: 36, h: 36, variants: ['default'] },
  { name: 'powerup-rapid', kind: 'powerup', w: 36, h: 36, variants: ['default'] },
  { name: 'powerup-shield', kind: 'powerup', w: 36, h: 36, variants: ['default'] },
  { name: 'powerup-bomb', kind: 'powerup', w: 36, h: 36, variants: ['default'] },
  { name: 'tile-grass', kind: 'terrain', w: 128, h: 128, variants: ['default', 'alt'] },
  { name: 'tile-desert', kind: 'terrain', w: 128, h: 128, variants: ['default', 'alt'] },
  { name: 'tile-water', kind: 'terrain', w: 128, h: 128, variants: ['default', 'alt'] },
  { name: 'tile-road', kind: 'terrain', w: 128, h: 128, variants: ['default', 'alt'] },
  { name: 'tile-crater', kind: 'terrain', w: 128, h: 128, variants: ['default', 'alt'] },
  { name: 'tile-detail', kind: 'terrain', w: 128, h: 128, variants: ['default', 'alt'] },
  { name: 'tile-mountain', kind: 'terrain', w: 128, h: 96, variants: ['default', 'alt'] },
  { name: 'glow', kind: 'glow', w: 64, h: 64, variants: ['orange', 'cyan', 'red', 'green', 'white', 'violet'] },
]);

export function spriteByName(name) {
  return SPRITE_CATALOGUE.find((s) => s.name === name);
}

export function spriteNames(kind) {
  return SPRITE_CATALOGUE.filter((s) => !kind || s.kind === kind).map((s) => s.name);
}

export const ENEMY_TYPES = Object.freeze(['drone', 'weaver', 'gunship', 'tank']);
export const POWERUP_TYPES = Object.freeze(['spread', 'rapid', 'shield', 'bomb']);
