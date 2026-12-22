/**
 * Demo harness for ticket 14: drives the renderer with a synthetic, seeded
 * state — no game core required. Used for headless screenshots / fps probes
 * (`demo.html?quality=low`, `?reduced=1`, `?seed=7`).
 *
 * This is a demo only: the main game loop (ticket 15) replaces it with the
 * real core. It deliberately exercises every juice path: engine trail,
 * muzzle flashes, bullet trails, explosions, debris, hit-flash, pickups,
 * popups, shake, boss fireworks and wave banners.
 */
import { Renderer } from './renderer.js';
import { mulberry32, randRange, pick } from './pure.js';

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 1337);
const rng = mulberry32(seed);
const W = 960, H = 720;

const canvas = document.getElementById('game');
const renderer = new Renderer(canvas, {
  width: W, height: H, seed,
  reducedMotion: params.get('reduced') === '1',
  quality: { high: 0, medium: 1, low: 2, minimal: 3 }[params.get('quality')] ?? 0,
});

const state = {
  player: { x: W / 2, y: H - 120, vx: 0, vy: 0, bank: 0, alive: true, invulnerable: false, shield: false, firing: true },
  enemies: [], bullets: [], enemyBullets: [], powerUps: [], hazards: [],
  scrollY: 0, score: 0, combo: 1, wave: 1, lives: 3, events: [],
};

function spawnEnemy() {
  const kind = pick(rng, ['drone', 'weaver', 'gunship', 'tank', 'drone', 'weaver']);
  state.enemies.push({
    kind, x: randRange(rng, 60, W - 60), y: -40,
    vx: 0, vy: randRange(rng, 60, 130), hp: kind === 'tank' ? 6 : 3, maxHp: kind === 'tank' ? 6 : 3,
    bank: 0, phase: rng() * Math.PI * 2, hitFlash: 0, variant: rng() < 0.5 ? 0 : 1,
  });
}
for (let i = 0; i < 6; i++) { spawnEnemy(); state.enemies[i].y = randRange(rng, 40, H - 200); }
state.hazards.push({ kind: 'rock', x: 180, y: 200, vx: 0, vy: 40 }, { kind: 'crystal', x: 760, y: 420, vx: 0, vy: 40 });
state.powerUps.push({ kind: 'spread', x: 300, y: 260, vx: 0, vy: 50 }, { kind: 'rapid', x: 640, y: 380, vx: 0, vy: 50 });

let nextShot = 0, nextSpawn = 0, nextKill = 0, nextPickup = 0, nextBoss = 8;
let t = 0;

function step(dt) {
  t += dt;
  state.scrollY += 140 * dt;
  const p = state.player;
  p.x = W / 2 + Math.sin(t * 0.9) * 220;
  p.bank = Math.cos(t * 0.9) * 0.9;
  p.y = H - 120 + Math.sin(t * 1.7) * 18;

  if (t > nextShot) {
    nextShot = t + 0.16;
    state.bullets.push({ x: p.x, y: p.y - 32, vx: 0, vy: -620 });
    state.bullets.push({ x: p.x - 10, y: p.y - 20, vx: -40, vy: -600 });
    state.bullets.push({ x: p.x + 10, y: p.y - 20, vx: 40, vy: -600 });
  }
  if (t > nextSpawn) { nextSpawn = t + 1.1; spawnEnemy(); }
  for (const e of state.enemies) {
    e.y += e.vy * dt;
    if (e.kind === 'weaver') e.x += Math.sin(t * 2.4 + e.phase) * 90 * dt;
    e.bank = e.kind === 'weaver' ? Math.cos(t * 2.4 + e.phase) * 0.6 : 0;
    if (rng() < dt * 0.25) state.enemyBullets.push({ x: e.x, y: e.y + 16, vx: (p.x - e.x) * 0.7, vy: 260 });
    if (rng() < dt * 0.12) e.hitFlash = Math.max(e.hitFlash, 0.12);
  }
  for (const b of state.bullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
  for (const b of state.enemyBullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
  for (const pu of state.powerUps) pu.y += pu.vy * dt;
  for (const h of state.hazards) { h.y += h.vy * dt; if (h.y > H + 40) { h.y = -40; h.x = randRange(rng, 60, W - 60); } }
  state.bullets = state.bullets.filter((b) => b.y > -30);
  state.enemyBullets = state.enemyBullets.filter((b) => b.y < H + 30 && b.y > -30);
  state.enemies = state.enemies.filter((e) => e.y < H + 60);
  state.powerUps = state.powerUps.filter((pu) => pu.y < H + 40);

  if (t > nextKill) {
    nextKill = t + 1.4;
    const e = state.enemies[0];
    if (e) {
      state.events.push({ type: 'kill', x: e.x, y: e.y, score: 100, combo: 2 + Math.floor(rng() * 3), kind: e.kind });
      state.enemies.splice(0, 1);
      state.score += 100;
    }
  }
  if (t > nextPickup) {
    nextPickup = t + 5;
    const pu = state.powerUps[0];
    if (pu) { state.events.push({ type: 'pickup', x: pu.x, y: pu.y, powerUp: pu.kind }); state.powerUps.splice(0, 1); }
    else state.powerUps.push({ kind: pick(rng, ['spread', 'rapid', 'shield', 'bomb']), x: randRange(rng, 100, W - 100), y: -30, vx: 0, vy: 55 });
  }
  if (t > nextBoss) {
    nextBoss = t + 14;
    state.events.push({ type: 'boss', x: W / 2, y: 140 });
    state.enemies.push({ kind: 'boss', x: W / 2, y: 120, vx: 0, vy: 12, hp: 30, maxHp: 30, bank: 0, phase: 0, hitFlash: 0 });
    setTimeout(() => {
      state.events.push({ type: 'bossDeath', x: W / 2, y: 130 });
      state.enemies = state.enemies.filter((e) => e.kind !== 'boss');
    }, 2600);
  }
  if (t > 4 && state.wave < 3 && rng() < dt * 0.1) {
    state.wave += 1;
    state.events.push({ type: 'wave', wave: state.wave });
  }
}

let last = 0;
function frame(now) {
  if (!last) last = now;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  step(dt);
  renderer.render(state, now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Debug handle for headless probes: fps / quality / particle counts.
window.__raptor = {
  renderer,
  state,
  snapshot: () => renderer.snapshot(),
  forceQuality: (level) => renderer.setQuality(level),
  emit: (event) => renderer.emit(event),
};
