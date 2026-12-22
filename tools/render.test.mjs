/**
 * Renderer tests (ticket 14): pure helpers, quality ladder, particle
 * budgets, the tolerant core-state adapter and repo-level invariants
 * (zero binary assets, DOM-free pure modules).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, extname } from 'node:path';

import {
  mulberry32, randInt, randRange, pick, QUALITY_LADDER, MAX_DPR, clampDpr,
  clampQualityLevel, qualityAt, downgrade, upgrade, qualityForFps,
  particleCap, particleScale, budgetCount, shakeDecay, blinkVisible,
  killPopupText, SPRITE_CATALOGUE, spriteByName, spriteNames,
  ENEMY_TYPES, POWERUP_TYPES,
} from '../src/render/pure.js';
import { normalize, eventKind } from '../src/render/adapter.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

function listFiles(dir, out = []) {
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) listFiles(p, out);
    else out.push(p);
  }
  return out;
}

/* ---- seeded RNG --------------------------------------------------------- */

test('mulberry32 is deterministic per seed and in [0, 1)', () => {
  const a = mulberry32(42), b = mulberry32(42), c = mulberry32(43);
  const seqA = Array.from({ length: 10 }, () => a());
  const seqB = Array.from({ length: 10 }, () => b());
  assert.deepEqual(seqA, seqB);
  assert.notEqual(seqA[0], c());
  for (const v of seqA) assert.ok(v >= 0 && v < 1);
});

test('randInt / randRange / pick stay in bounds', () => {
  const rng = mulberry32(7);
  for (let i = 0; i < 200; i++) {
    const v = randInt(rng, 3, 9); assert.ok(v >= 3 && v <= 9);
    const f = randRange(rng, -1.5, 2.5); assert.ok(f >= -1.5 && f < 2.5);
  }
  assert.equal(pick(mulberry32(1), []), undefined);
  assert.ok(['x', 'y'].includes(pick(mulberry32(1), ['x', 'y'])));
});

/* ---- adaptive quality --------------------------------------------------- */

test('quality ladder is ordered best -> worst and clamps DPR at 2', () => {
  assert.equal(QUALITY_LADDER.length, 4);
  assert.equal(MAX_DPR, 2);
  assert.ok(QUALITY_LADDER[0].particleScale >= QUALITY_LADDER[3].particleScale);
  assert.equal(clampDpr(3, 0), 2);
  assert.equal(clampDpr(3, 1), 1.5);
  assert.equal(clampDpr(1, 0), 1);
  assert.equal(clampDpr(undefined, 0), 1);
  assert.equal(clampQualityLevel(99), 3);
  assert.equal(clampQualityLevel(-5), 0);
  assert.equal(downgrade(3), 3);
  assert.equal(upgrade(0), 0);
  assert.equal(qualityAt(1).name, 'medium');
});

test('qualityForFps downgrades below 45, upgrades above 57, holds between', () => {
  assert.equal(qualityForFps(0, 30), 1);
  assert.equal(qualityForFps(0, 44.9), 1);
  assert.equal(qualityForFps(1, 50), 1);
  assert.equal(qualityForFps(1, 58), 0);
  assert.equal(qualityForFps(3, 10), 3);
  assert.equal(qualityForFps(1, NaN), 1);
});

test('particle budgets shrink with quality and reduced motion', () => {
  assert.ok(particleCap(0) > particleCap(3));
  assert.equal(particleCap(0, true), Math.floor(particleCap(0) / 2));
  assert.ok(particleScale(0, true) < particleScale(0, false));
  assert.equal(budgetCount(0, 0), 0);
  assert.ok(budgetCount(100, 0) > budgetCount(100, 3));
  assert.ok(budgetCount(100, 3, true) >= 1); // never rounds a spawn to zero
});

/* ---- juice helpers ------------------------------------------------------ */

test('shake decays exponentially and blink never strobes above 3/s', () => {
  assert.ok(shakeDecay(10, 0.1) < 10);
  assert.ok(shakeDecay(10, 1) < shakeDecay(10, 0.1));
  assert.equal(shakeDecay(0, 1), 0);
  // period is clamped to >= 1/3s
  assert.equal(blinkVisible(0.05, 0.05), blinkVisible(0.05, 1 / 3));
  assert.ok([true, false].includes(blinkVisible(0.1)));
  assert.equal(killPopupText(100, 1), '+100');
  assert.equal(killPopupText(250, 3), '+250  x3 COMBO');
});

/* ---- sprite catalogue --------------------------------------------------- */

test('catalogue covers player, 4+ enemies, boss, terrain, power-ups, glows', () => {
  assert.ok(spriteByName('player'));
  for (const enemy of ENEMY_TYPES) assert.ok(spriteByName(enemy), `missing enemy ${enemy}`);
  assert.ok(spriteByName('boss'));
  for (const type of POWERUP_TYPES) assert.ok(spriteByName(`powerup-${type}`), `missing powerup ${type}`);
  assert.ok(spriteNames('terrain').length >= 5);
  assert.ok(spriteByName('glow').variants.length >= 4);
  for (const spec of SPRITE_CATALOGUE) {
    assert.ok(spec.w > 0 && spec.h > 0, `${spec.name} needs positive size`);
    assert.ok(spec.variants.length >= 1, `${spec.name} needs a variant`);
  }
  assert.equal(new Set(SPRITE_CATALOGUE.map((s) => s.name)).size, SPRITE_CATALOGUE.length);
});

test('parallax has 2+ layers at distinct scroll rates', async () => {
  const { PARALLAX_LAYERS: layers } = await import('../src/render/parallax.js');
  assert.ok(layers.length >= 2);
  const rates = layers.map((l) => l.rate);
  assert.equal(new Set(rates).size, rates.length);
  assert.ok(rates.every((r) => r > 0 && r <= 1));
});

/* ---- adapter ------------------------------------------------------------ */

test('normalize(null) renders an empty state instead of throwing', () => {
  const s = normalize(null);
  assert.equal(s.player, null);
  assert.deepEqual(s.enemies, []);
  assert.equal(s.wave, 1);
  assert.equal(s.scrollY, 0);
});

test('adapter accepts alias field names and never mutates input state', () => {
  const raw = {
    jet: { x: 10, y: 20, bank: 0.5, alive: true },
    hostiles: [{ x: 1, y: 2, archetype: 'weaver', hitFlash: 0.1 }],
    shots: [{ x: 3, y: 4, dx: 0, dy: -10 }],
    powerups: [{ kind: 'rapid', x: 5, y: 6 }],
    world: { scrollY: 42 },
    score: { value: 900, combo: 2 },
    lastEvents: [{ type: 'kill', x: 1, y: 2, score: 100 }],
  };
  const s = normalize(raw);
  assert.equal(s.player.x, 10);
  assert.equal(s.enemies[0].kind, 'weaver');
  assert.equal(s.enemies[0].flash, 0.1);
  assert.equal(s.bullets[0].vy, -10);
  assert.equal(s.powerUps[0].kind, 'rapid');
  assert.equal(s.scrollY, 42);
  assert.equal(s.score, 900);
  assert.equal(s.combo, 2);
  assert.equal(s.events[0].type, 'kill');
  assert.equal(raw.lastEvents.length, 1, 'input events must not be drained by default');
});

test('eventKind maps core event names to juice kinds', () => {
  assert.equal(eventKind({ type: 'kill' }), 'kill');
  assert.equal(eventKind({ type: 'playerHit' }), 'playerHit');
  assert.equal(eventKind({ type: 'powerup' }), 'pickup');
  assert.equal(eventKind({ type: 'bossDeath' }), 'bossDeath');
  assert.equal(eventKind({ type: 'waveStart' }), 'wave');
  assert.equal(eventKind({ type: 'nonsense' }), null);
  assert.equal(eventKind(null), null);
});

/* ---- reviewer regressions (PR #4) --------------------------------------- */

test('power-up icons are keyed by catalogue name, not variant (all were spread)', () => {
  const body = read('src/render/sprites.js');
  assert.match(body, /drawPowerup\(ctx, spec\.w, spec\.h, spec\.name\.replace\('powerup-', ''\)\)/);
  for (const type of POWERUP_TYPES) {
    assert.ok(spriteByName(`powerup-${type}`), `missing powerup-${type}`);
  }
  // Every power-up spec name parses back to a distinct POWERUP_TYPES entry.
  const parsed = spriteNames('powerup').map((n) => n.replace('powerup-', ''));
  assert.deepEqual([...parsed].sort(), [...POWERUP_TYPES].sort());
});

test('every :alt tile parallax may generate exists in the catalogue', async () => {
  const { PARALLAX_LAYERS } = await import('../src/render/parallax.js');
  for (const layer of PARALLAX_LAYERS) {
    for (const base of layer.tiles || [layer.tile]) {
      const spec = spriteByName(base);
      assert.ok(spec, `parallax references unknown tile ${base}`);
      assert.ok(spec.variants.includes('alt'), `${base} needs an alt variant (parallax generates :alt)`);
    }
  }
});

test('parallax is one ground: mid is ground-only, near is a transparent detail overlay, far is an anchored ridge', async () => {
  const { PARALLAX_LAYERS } = await import('../src/render/parallax.js');
  const byName = Object.fromEntries(PARALLAX_LAYERS.map((l) => [l.name, l]));
  assert.deepEqual(Object.keys(byName).sort(), ['far', 'mid', 'near']);
  // No biome blocks in the ground layer: grass only (craters live in the
  // transparent detail overlay, never as opaque tiles).
  assert.equal(byName.mid.tile, 'tile-grass');
  assert.equal(byName.mid.tiles, undefined);
  // Near layer must be the transparent detail tile, never opaque ground.
  assert.deepEqual(byName.near.tiles, ['tile-detail']);
  // Far ridge is anchored at a horizon (not a full-height scrolling stack)
  // and drifts horizontally, so it never repeats peaks vertically.
  assert.equal(byName.far.drift, 'x');
  assert.ok(byName.far.bottom < 1);
  assert.equal(byName.mid.drift, 'y');
  assert.equal(byName.near.drift, 'y');
});

test('tile-detail exists as a 128x128 terrain tile with default + alt variants', () => {
  const spec = spriteByName('tile-detail');
  assert.ok(spec);
  assert.equal(spec.kind, 'terrain');
  assert.equal(spec.w, 128);
  assert.equal(spec.h, 128);
  assert.deepEqual(spec.variants, ['default', 'alt']);
});

test('ground tiles are drawn seam-free: wrapped detail, periodic ridge, no road edge bands', () => {
  const body = read('src/render/sprites.js');
  assert.match(body, /function wrapDraw/, 'wrapped-detail helper missing');
  assert.match(body, /knots\[\(i \+ 1\) % 3\]/, 'mountain skyline must be periodic (shared edge knot)');
  assert.match(body, /for \(let y = 0; y < h; y \+= 32\) ctx\.fillRect\(w \/ 2 - 2, y, 4, 12\)/, 'road/detail dash period 32 must divide the tile height');
  assert.doesNotMatch(body, /ctx\.fillRect\(0, 0, w, 8\)/, 'road edge bands drew a hard line every tile');
});

test('parallax scroll is phase-locked and bands blend instead of hard-clipping', () => {
  const body = read('src/render/parallax.js');
  assert.match(body, /const travelled = scrollY \* layer\.rate/, 'offset and strip row must derive from one travelled value');
  assert.match(body, /mod\(baseRow \+ row, layer\.strip\.length\)/, 'strip row must be phase-locked to the scroll offset');
  assert.match(body, /#haze\(ctx, bandTop\)/, 'mid band must fade into the sky, not hard-cut');
});

test('far ridge is phase-locked across the drift wrap (no one-tile snap)', async () => {
  const { Parallax, PARALLAX_LAYERS } = await import('../src/render/parallax.js');
  const factory = { get: (name) => ({ name }) };
  const far = PARALLAX_LAYERS.find((l) => l.name === 'far');
  const farY = far.bottom * 720 - far.tileH;
  const farCalls = (scrollY) => {
    const calls = [];
    const ctx = {
      globalAlpha: 1,
      createLinearGradient: () => ({ addColorStop() {} }),
      fillRect() {}, save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
      drawImage(sprite, x, y) { calls.push({ sprite, x, y }); },
    };
    new Parallax(factory, { width: 960, height: 720, seed: 4242 }).draw(ctx, scrollY);
    return calls.filter((c) => c.y === farY).sort((a, b) => a.x - b.x);
  };
  // Drift wrap: travelled = scrollY * 0.22 * 0.6 crosses tileW (128) at ~969.7.
  const before = farCalls(969), after = farCalls(970);
  // The slot at the left edge: x≈0 on both sides (just below/above the wrap).
  const firstBefore = before.find((c) => c.x > -1.5 && c.x < 1.5);
  const firstAfter = after.find((c) => c.x > -1.5 && c.x < 1.5);
  assert.ok(firstBefore && firstAfter, 'far row drawn on both sides of the wrap');
  assert.equal(firstAfter.sprite.name, firstBefore.sprite.name,
    'same tile must continue across the wrap (strip index phase-locked to offset)');
  assert.ok(Math.abs(firstAfter.x - firstBefore.x) < 1.5, 'screen position must not snap at the wrap');
  for (const seq of [before, after]) {
    for (let i = 1; i < seq.length; i++) assert.ok(Math.abs(seq[i].x - seq[i - 1].x - 128) < 1e-6, 'far tiles must be evenly spaced');
  }
});

test('mountain edge knot is shared across variants (no step between adjacent tiles)', () => {
  const body = read('src/render/sprites.js');
  assert.match(body, /const knots = \[0\.55,/, 'edge knot must be a constant, not seeded per variant');
});

test('drainEvents clears every event alias, not just `events`', () => {
  const raw = { lastEvents: [{ type: 'kill', x: 1, y: 2 }], eventQueue: [{ type: 'hit' }] };
  const s = normalize(raw, { drainEvents: true });
  assert.equal(s.events.length, 1);
  assert.equal(raw.lastEvents.length, 0);
  assert.equal(raw.eventQueue.length, 0);
});

/* ---- ticket-13 core shape ----------------------------------------------- */

test('adapter reads the real core shape: powerups, invuln, top-level shield, phase/bannerText, worldSpeed', () => {
  const raw = {
    phase: 'banner', bannerText: 'WAVE 2', bannerTimer: 1.5,
    player: { x: 480, y: 600, vx: 10, vy: 0, radius: 16, alive: true, bank: 0.3, invuln: 0.8 },
    shield: true, worldSpeed: 140, lives: 2, score: 1200, comboCount: 3,
    enemies: [{ type: 'weaver', x: 100, y: 100, hp: 2, maxHp: 3, phase: 1.2 }],
    powerups: [{ type: 'rapid', x: 50, y: 60, vx: 0, vy: 20 }],
    bullets: [{ x: 1, y: 2, vx: 0, vy: -600, friendly: true }],
    enemyBullets: [{ x: 3, y: 4, vx: 0, vy: 300, friendly: false }],
  };
  const s = normalize(raw);
  assert.equal(s.player.invulnerable, true);
  assert.equal(s.player.shield, true);
  assert.equal(s.player.bank, 0.3);
  assert.equal(s.phase, 'banner');
  assert.equal(s.banner, 'WAVE 2');
  assert.equal(s.worldSpeed, 140);
  assert.equal(s.combo, 3);
  assert.equal(s.enemies[0].kind, 'weaver');
  assert.equal(s.powerUps[0].kind, 'rapid');
  assert.equal(s.bullets.length, 1);
  assert.equal(s.enemyBullets.length, 1);
});

/* ---- repo invariants ---------------------------------------------------- */

test('no binary asset files anywhere in the repo', () => {
  const binary = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.mp3', '.wav', '.ogg', '.woff', '.woff2', '.ttf']);
  for (const file of listFiles('.')) {
    if (file.startsWith('.git/') || file.startsWith('.pi/')) continue;
    assert.ok(!binary.has(extname(file).toLowerCase()), `binary asset found: ${file}`);
  }
});

test('pure render modules import no DOM APIs', () => {
  for (const file of ['src/render/pure.js', 'src/render/adapter.js']) {
    const body = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/\b(document|window|canvas|CanvasRenderingContext2D|AudioContext)\b/.test(body),
      `${file} references a browser API`);
  }
});

test('renderer + factory source wires the required juice features', () => {
  const renderer = read('src/render/renderer.js');
  const particles = read('src/render/particles.js');
  assert.match(renderer, /globalCompositeOperation = 'lighter'/, 'additive glow missing');
  assert.match(renderer, /prefers-reduced-motion|reducedMotion/, 'reduced-motion handling missing');
  assert.match(renderer, /MAX_DPR|clampDpr/, 'DPR cap missing');
  assert.match(renderer, /quality.*downgrad/, 'adaptive downgrade missing');
  for (const fx of ['explosion', 'muzzle', 'pickupBurst', 'fireworks', 'trail', 'debris']) {
    assert.match(particles, new RegExp(`${fx}\\(`), `particle effect ${fx} missing`);
  }
  assert.match(renderer, /vignette/i, 'vignette missing');
  assert.match(renderer, /killPopupText|popup\(/, 'kill popups missing');
  assert.ok(existsSync(join(ROOT, 'demo.html')), 'demo.html missing');
});
