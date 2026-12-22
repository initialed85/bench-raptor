/**
 * Pure-core tests: `node --test tools/*.test.mjs`.
 * Covers seeded determinism, wave scaling, collisions, power-up expiry,
 * combo decay, lives/respawn, and boss cadence. No DOM anywhere.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createRng } from '../src/game/rng.js';
import { createGame, damagePlayer } from '../src/game/state.js';
import { update, updatePlayer } from '../src/game/update.js';
import { waveParams, startWave } from '../src/game/waves.js';
import { createEnemy, ARCHETYPES, availableArchetypes, damageEnemy, isBossWave } from '../src/game/enemies.js';
import {
  applyPowerUp, useBomb, dropPowerUp, updatePowerups,
  isSpreadActive, isRapidActive, fireInterval,
} from '../src/game/powerups.js';
import { addKillScore, comboMultiplier, updateCombo } from '../src/game/score.js';
import { createBullet, createEnemyBullet, createHazard, createPowerUp, clampToPlayfield } from '../src/game/entities.js';
import { resolveCollisions } from '../src/game/collisions.js';
import { EXTRA_LIFE, PLAYER, POWERUP, WAVE, GAME_CONFIG } from '../src/game/config.js';

const DT = 1 / 60;
const ROOT = fileURLToPath(new URL('..', import.meta.url));

function run(state, ticks, input = {}) {
  for (let i = 0; i < ticks; i += 1) update(state, input, DT);
  return state;
}

/* ---- purity gate -------------------------------------------------------- */

test('src/game/ uses no Math.random, Date, or browser APIs', () => {
  for (const file of readdirSync(join(ROOT, 'src/game')).filter((f) => f.endsWith('.js'))) {
    const body = readFileSync(join(ROOT, 'src/game', file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/\b(Math\.random|Date\.now|performance\.now)\b/.test(body),
      `src/game/${file} uses a non-deterministic clock/random source`);
    assert.ok(!/^\s*import\s.*from\s+['"](?!node:|\.\/)['"]/.test(body),
      `src/game/${file} imports a non-relative module`);
  }
});

/* ---- rng ---------------------------------------------------------------- */

test('rng is deterministic and bounded', () => {
  const a = createRng(1234);
  const b = createRng(1234);
  for (let i = 0; i < 100; i += 1) assert.equal(a.next(), b.next());
  const c = createRng(1234);
  for (let i = 0; i < 1000; i += 1) {
    const v = c.next();
    assert.ok(v >= 0 && v < 1, `next() out of range: ${v}`);
  }
  const d = createRng(7);
  assert.ok(d.int(5, 5) === 5);
  assert.ok(d.range(10, 20) >= 10 && d.range(10, 20) < 20);
  assert.equal(d.pick(['only']), 'only');
  assert.ok(d.chance(1) === true && d.chance(0) === false);
  assert.notEqual(createRng(1).next(), createRng(2).next());
});

/* ---- determinism -------------------------------------------------------- */

test('same seed reproduces identical spawn sequence and score', () => {
  const a = run(createGame(99), 60 * 20, { fire: true });
  const b = run(createGame(99), 60 * 20, { fire: true });
  assert.equal(a.score, b.score);
  assert.equal(a.wave, b.wave);
  assert.equal(a.lives, b.lives);
  assert.deepEqual(a.enemies.map((e) => [e.type, e.x, e.y, e.hp]), b.enemies.map((e) => [e.type, e.x, e.y, e.hp]));
  assert.deepEqual(a.hazards.map((h) => [h.x, h.y, h.hp]), b.hazards.map((h) => [h.x, h.y, h.hp]));
  assert.deepEqual(a.powerups.map((p) => [p.type, p.x, p.y]), b.powerups.map((p) => [p.type, p.x, p.y]));
});

test('different seeds diverge', () => {
  const a = run(createGame(1), 60 * 10, { fire: true });
  const b = run(createGame(2), 60 * 10, { fire: true });
  assert.notDeepEqual(a.enemies.map((e) => [e.type, e.x]), b.enemies.map((e) => [e.type, e.x]));
});

/* ---- player ------------------------------------------------------------- */

test('player moves 8-way, clamps to playfield, and banks', () => {
  const state = createGame(1);
  updatePlayer(state, { right: true }, DT);
  assert.ok(state.player.x > GAME_CONFIG.canvasWidth / 2);
  assert.ok(state.player.bank > 0, 'banking should lean right');
  const x0 = state.player.x;
  updatePlayer(state, { right: true, down: true }, DT);
  assert.ok(state.player.x > x0 && state.player.y > GAME_CONFIG.canvasHeight - 60);
  // Diagonal is normalised: same step length as a cardinal move.
  const diag = Math.hypot(state.player.vx, state.player.vy);
  assert.ok(Math.abs(diag - PLAYER.speed) < 1e-9);
  // Clamp: drive into the corner.
  run(state, 600, { left: true, up: true });
  assert.equal(state.player.x, state.player.radius);
  assert.equal(state.player.y, state.player.radius);
  assert.ok(state.player.bank < 0);
});

test('player fires forward only when input.fire and cooldown allows', () => {
  const state = createGame(1);
  startWave(state);
  update(state, { fire: true }, DT);
  assert.equal(state.bullets.length, 1);
  assert.ok(state.bullets[0].vy < 0, 'bullets travel upward');
  update(state, { fire: true }, DT);
  assert.equal(state.bullets.length, 1, 'cooldown blocks immediate refire');
  run(state, 60, { fire: true });
  assert.ok(state.bullets.length >= 2, 'fire resumes after cooldown');
});

/* ---- waves -------------------------------------------------------------- */

test('wave params escalate: spawn rate, HP, fire rate, world speed, budget', () => {
  const w1 = waveParams(1);
  const w9 = waveParams(9);
  assert.ok(w9.spawnInterval < w1.spawnInterval);
  assert.ok(w9.hpMultiplier > w1.hpMultiplier);
  assert.ok(w9.fireRateMultiplier > w1.fireRateMultiplier);
  assert.ok(w9.worldSpeed > w1.worldSpeed);
  assert.ok(w9.budget > w1.budget);
  assert.equal(waveParams(0).budget, w1.budget, 'wave 0 clamps to wave 1');
  // Boss waves cap the budget at the boss plus a few escorts.
  assert.equal(waveParams(5).budget, WAVE.bossBudget);
  assert.equal(waveParams(10).budget, WAVE.bossBudget);
  assert.ok(waveParams(5).isBossWave && waveParams(10).isBossWave);
});

test('banner shows between waves, then the wave starts', () => {
  const state = createGame(1);
  assert.equal(state.phase, 'banner');
  assert.equal(state.bannerText, 'WAVE 1');
  run(state, Math.ceil(POWERUP.spreadDuration) * 0 + Math.ceil(2.5 / DT) + 1);
  assert.equal(state.phase, 'playing');
  assert.equal(state.wave, 1);
  assert.equal(state.spawnInterval, waveParams(1).spawnInterval);
  assert.equal(state.worldSpeed, waveParams(1).worldSpeed);
});

test('wave ends when budget spawned and enemies cleared, then banners next', () => {
  const state = createGame(3);
  startWave(state);
  state.spawned = state.budget; // simulate all spawned
  state.enemies.length = 0;
  update(state, {}, DT);
  assert.equal(state.phase, 'banner');
  assert.equal(state.bannerText, 'WAVE 2');
});

test('archetype unlocks grow with wave', () => {
  assert.deepEqual(availableArchetypes(1), ['drone']);
  assert.ok(availableArchetypes(2).includes('weaver'));
  assert.ok(availableArchetypes(3).includes('gunship'));
  assert.ok(availableArchetypes(4).includes('tank'));
  assert.ok(ARCHETYPES.tank.armour >= 1, 'tank is armoured');
  assert.ok(ARCHETYPES.boss.hp > ARCHETYPES.tank.hp, 'boss has high HP');
});

test('enemy archetypes move per pattern: weaver oscillates, gunship hovers', () => {
  const state = createGame(5);
  startWave(state);
  const weaver = createEnemy('weaver', 300, 2, state.rng);
  weaver.y = 200;
  state.enemies.push(weaver);
  run(state, 30, {});
  const xAfter = weaver.x;
  run(state, 60, {});
  assert.notEqual(xAfter, weaver.x, 'weaver x oscillates with age');
  const gunship = createEnemy('gunship', 300, 3, state.rng);
  state.enemies.push(gunship);
  run(state, 60 * 4, {});
  assert.ok(gunship.y <= gunship.hoverY + 1, 'gunship stops descending at hover height');
});

test('gunship fires aimed bursts; boss fires patterned volleys', () => {
  const state = createGame(5);
  startWave(state);
  const gunship = createEnemy('gunship', 300, 3, state.rng);
  gunship.y = 100;
  state.enemies.push(gunship);
  run(state, 60 * 3, {});
  assert.ok(state.enemyBullets.length > 0, 'gunship should have fired');
  assert.ok(state.enemyBullets.every((b) => b.friendly === false));

  const bossState = createGame(5);
  startWave(bossState);
  const boss = createEnemy('boss', 480, 5, bossState.rng);
  boss.y = 100;
  bossState.enemies.push(boss);
  run(bossState, 30, {});
  assert.equal(bossState.enemyBullets.length, 0, 'boss waits before its first volley (telegraphed entry)');
  run(bossState, 90, {});
  assert.ok(bossState.enemyBullets.length >= 3, 'boss should fire patterned volleys');
  // Aimed triple is fanned, not three identical bullets.
  const speeds = new Set(bossState.enemyBullets.slice(0, 3).map((b) => `${b.vx.toFixed(2)},${b.vy.toFixed(2)}`));
  assert.equal(speeds.size, 3, 'aimed triple bullets have distinct velocities');
});

test('boss cadence: every 5th wave spawns a boss, others do not', () => {
  for (const wave of [1, 2, 3, 4, 6, 7, 8, 9]) assert.equal(isBossWave(wave), false);
  for (const wave of [5, 10, 15]) assert.equal(isBossWave(wave), true);
  for (const wave of [1, 2, 3, 4, 5, 6]) {
    const state = createGame(wave);
    state.wave = wave - 1; // startWave increments
    startWave(state);
    const hasBoss = state.enemies.some((e) => e.type === 'boss');
    assert.equal(hasBoss, isBossWave(wave), `wave ${wave} boss presence`);
  }
});

/* ---- collisions --------------------------------------------------------- */

test('player bullet damages enemy and kills at zero HP, awarding score', () => {
  const state = createGame(1);
  const enemy = createEnemy('drone', 480, 1, state.rng);
  enemy.hp = 1;
  state.enemies.push(enemy);
  state.bullets.push(createBullet(480, enemy.y, 0, -600, 1, 4));
  const scoreBefore = state.score;
  resolveCollisions(state);
  assert.equal(state.enemies.length, 0);
  assert.equal(state.bullets.length, 0);
  assert.ok(state.score > scoreBefore);
});

test('score milestones grant extra lives, capped at PLAYER.maxLives', () => {
  const state = createGame(1);
  assert.equal(state.lives, PLAYER.startLives);
  addKillScore(state, EXTRA_LIFE.every); // x1: crosses the first milestone
  assert.equal(state.lives, PLAYER.startLives + 1);
  assert.equal(state.nextExtraLife, EXTRA_LIFE.every * 2);
  state.lives = PLAYER.maxLives;
  addKillScore(state, EXTRA_LIFE.every * 3); // crosses two more milestones at the cap
  assert.equal(state.lives, PLAYER.maxLives, 'lives never exceed the cap');
  assert.equal(state.nextExtraLife, EXTRA_LIFE.every * 5, 'milestones still advance at the cap');
});

test('enemy bullet hits player; hazards block enemy fire and hurt player', () => {
  const state = createGame(1);
  state.enemyBullets.push(createEnemyBullet(state.player.x, state.player.y, 0, 0));
  const lives = state.lives;
  resolveCollisions(state);
  assert.equal(state.lives, lives - 1, 'enemy bullet costs a life');
  assert.equal(state.enemyBullets.length, 0);

  const blocked = createGame(1);
  blocked.hazards.push(createHazard(blocked.player.x, blocked.player.y - 45, 20, 3));
  blocked.enemyBullets.push(createEnemyBullet(blocked.player.x, blocked.player.y - 45, 0, 0));
  resolveCollisions(blocked);
  assert.equal(blocked.enemyBullets.length, 0, 'hazard eats enemy bullet');
  assert.equal(blocked.hazards[0].hp, 2, 'hazard takes damage from the bullet');
  assert.equal(blocked.lives, 3, 'player unharmed behind hazard');
});

test('player bullet damages hazards; player contact with hazard costs a life', () => {
  const state = createGame(1);
  state.hazards.push(createHazard(480, 300, 20, 1));
  state.bullets.push(createBullet(480, 300, 0, -600, 1, 4));
  resolveCollisions(state);
  assert.equal(state.hazards.length, 0);

  const contact = createGame(1);
  contact.hazards.push(createHazard(contact.player.x, contact.player.y, 20, 3));
  resolveCollisions(contact);
  assert.equal(contact.lives, 2);
});

test('ramming damages both enemy and player', () => {
  const state = createGame(1);
  const enemy = createEnemy('drone', state.player.x, 1, state.rng);
  enemy.x = state.player.x;
  enemy.y = state.player.y;
  enemy.hp = 1;
  state.enemies.push(enemy);
  resolveCollisions(state);
  assert.equal(state.enemies.length, 0, 'ram kills a 1-HP enemy');
  assert.equal(state.lives, 2, 'ram also costs the player a life');
});

test('armour shaves damage: tank takes at least 1 per hit', () => {
  const state = createGame(1);
  const tank = createEnemy('tank', 480, 4, state.rng);
  const hpBefore = tank.hp;
  assert.equal(damageEnemy(state, tank, 5), false);
  assert.equal(tank.hp, hpBefore - 4, 'armour 1 shaves 1 off heavy damage');
  assert.equal(damageEnemy(state, tank, 1), false);
  assert.equal(tank.hp, hpBefore - 5, 'armour never reduces a hit below 1');
});

/* ---- power-ups ---------------------------------------------------------- */

test('spread fires triple shot and expires; rapid shortens fire interval', () => {
  const state = createGame(1);
  startWave(state);
  applyPowerUp(state, 'spread');
  assert.ok(isSpreadActive(state));
  update(state, { fire: true }, DT);
  assert.equal(state.bullets.length, 3, 'spread fires three bullets');
  state.spreadTimer = DT;
  update(state, {}, DT);
  assert.ok(!isSpreadActive(state), 'spread expires after its duration');

  applyPowerUp(state, 'rapid');
  assert.ok(isRapidActive(state));
  assert.ok(fireInterval(state) < PLAYER.fireInterval);
  state.rapidTimer = DT;
  update(state, {}, DT);
  assert.ok(!isRapidActive(state), 'rapid expires after its duration');
  assert.equal(fireInterval(state), PLAYER.fireInterval);
});

test('shield absorbs exactly one hit', () => {
  const state = createGame(1);
  applyPowerUp(state, 'shield');
  assert.equal(damagePlayer(state), 'shield');
  assert.equal(state.lives, 3, 'shielded hit costs no life');
  assert.equal(state.shield, false);
  assert.equal(damagePlayer(state), 'hit');
  assert.equal(state.lives, 2, 'second hit costs a life');
});

test('bomb stock is capped and useBomb clears the screen', () => {
  const state = createGame(1);
  applyPowerUp(state, 'bomb');
  applyPowerUp(state, 'bomb');
  assert.equal(state.bombs, POWERUP.maxBombStock, 'stock capped');
  state.enemies.push(createEnemy('drone', 100, 1, state.rng));
  state.enemyBullets.push(createEnemyBullet(100, 100, 0, 100));
  const scoreBefore = state.score;
  assert.equal(useBomb(state), true);
  assert.equal(state.enemies.length, 0);
  assert.equal(state.enemyBullets.length, 0);
  assert.ok(state.score > scoreBefore, 'bomb awards kill score');
  state.bombs = 0;
  assert.equal(useBomb(state), false, 'no bombs left to spend');
});

test('power-ups magnetise toward the player when close, fall otherwise', () => {
  const state = createGame(1);
  dropPowerUp(state, 'shield', state.player.x + 50, state.player.y);
  const near = state.powerups[0];
  updatePowerups(state, DT);
  assert.ok(near.vx < 0, 'magnetised power-up moves toward the player');

  const far = createGame(1);
  dropPowerUp(far, 'shield', 10, 10);
  updatePowerups(far, DT);
  assert.equal(far.powerups[0].vy, POWERUP.fallSpeed, 'distant power-up falls');
});

test('picking up a power-up applies it', () => {
  const state = createGame(1);
  state.powerups.push(createPowerUp('spread', state.player.x, state.player.y));
  resolveCollisions(state);
  assert.ok(isSpreadActive(state));
  assert.equal(state.powerups.length, 0);
});

/* ---- score / combo ------------------------------------------------------ */

test('combo multiplier steps up and decays; hit resets combo', () => {
  const state = createGame(1);
  for (let i = 0; i < 5; i += 1) addKillScore(state, 100);
  assert.equal(comboMultiplier(state), 2, '5 kills -> x2');
  assert.equal(state.score, 100 * 4 + 200, 'first 4 at x1, 5th at x2');
  updateCombo(state, 10);
  assert.equal(state.comboCount, 0, 'combo decays after the window');
  assert.equal(comboMultiplier(state), 1);

  for (let i = 0; i < 3; i += 1) addKillScore(state, 100);
  damagePlayer(state);
  assert.equal(state.comboCount, 0, 'hit resets the combo');
});

/* ---- lives / respawn ---------------------------------------------------- */

test('lives: 3, respawn invulnerable, game over on the last life', () => {
  const state = createGame(1);
  assert.equal(state.lives, 3);
  assert.equal(damagePlayer(state), 'hit');
  assert.ok(state.player.invuln > 0, 'respawn grants invulnerability');
  assert.equal(damagePlayer(state), 'invulnerable', 'invulnerable player takes no hit');
  assert.equal(state.lives, 2);

  state.player.invuln = 0;
  damagePlayer(state);
  state.player.invuln = 0;
  assert.equal(damagePlayer(state), 'gameover');
  assert.equal(state.lives, 0);
  assert.equal(state.phase, 'gameover');
  assert.equal(state.player.alive, false);
  const tick = state.tick;
  update(state, { fire: true }, DT);
  assert.equal(state.tick, tick + 1, 'gameover only advances the tick');
});

test('clampToPlayfield keeps entities inside', () => {
  const e = { x: -100, y: 9999, radius: 10 };
  clampToPlayfield(e);
  assert.equal(e.x, 10);
  assert.equal(e.y, GAME_CONFIG.canvasHeight - 10);
});
