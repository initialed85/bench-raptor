#!/usr/bin/env node
/**
 * Headless gameplay playtest (ticket 17): drives the pure core with a
 * synthetic bot — real `update()` calls and plain input only, no DOM, no
 * cheats — and reports whether a run survives to the wave-5 mini-boss and
 * picks up all four power-up types. This is the balance instrument the
 * tuning pass was measured against; `node tools/playtest.mjs` tries seeds
 * until one run passes (exit non-zero if none do), and tools/playtest.test.mjs
 * pins one known-good seed.
 *
 *   node tools/playtest.mjs [--seed N] [--max-seeds N] [--json]
 */
import { createGame } from '../src/game/state.js';
import { update } from '../src/game/update.js';
import { GAME_CONFIG, POWERUP } from '../src/game/config.js';
import { fileURLToPath } from 'node:url';

const DT = 1 / GAME_CONFIG.tickHz;
export const POWERUP_TYPES = ['spread', 'rapid', 'shield', 'bomb'];

/**
 * Bot brain: aim under the nearest enemy (boss/tank first), dodge incoming
 * bullets and hazards horizontally, drift onto power-ups when safe, and
 * spend a bomb when the screen floods with enemy fire.
 */
export function botInput(state) {
  const player = state.player;
  const input = { fire: true, useBomb: false };
  if (!player.alive || state.phase !== 'playing') return input;

  // Dodge hazards first: they are slow and predictable, and a sidestep
  // now is cheaper than reacting to a bullet later.
  let dodgeX = 0;
  // Threshold must clear the collision distance (radius + player.radius)
  // by a wide margin, or the bot oscillates back into the hazard.
  for (const h of state.hazards) {
    if (Math.abs(h.x - player.x) < h.radius + 90 && h.y > player.y - 220 && h.y < player.y + 20) {
      dodgeX = player.x >= h.x ? 1 : -1;
      break;
    }
  }
  // Then steer away from any bullet predicted to reach the player soon.
  if (!dodgeX) {
    for (const b of state.enemyBullets) {
      if (b.vy <= 0) continue; // only bullets closing on the player row
      const px = b.x + b.vx * 0.45;
      const py = b.y + b.vy * 0.45;
      if (Math.abs(px - player.x) < 32 && Math.abs(py - player.y) < 32) {
        dodgeX = player.x >= px ? 1 : -1;
        break;
      }
    }
  }
  if (dodgeX) {
    if (dodgeX > 0) input.right = true; else input.left = true;
    return input;
  }

  // Sidestep an enemy about to cross the player's row: rams cost a life
  // and vertical shots need the enemy above, not on top of, the jet.
  const crosser = state.enemies.find((e) =>
    e.y > player.y - 60 && e.y < player.y + 30 && Math.abs(e.x - player.x) < e.radius + player.radius + 24);
  if (crosser) {
    if (player.x >= crosser.x) input.right = true; else input.left = true;
    return input;
  }

  // Collect the nearest power-up that is on screen and above the player.
  const pu = state.powerups
    .filter((p) => p.y < player.y && p.y > -20)
    .sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x))[0];
  if (pu && Math.abs(pu.x - player.x) > POWERUP.magnetRadius * 0.6) {
    if (pu.x > player.x) input.right = true; else input.left = true;
    return input;
  }

  // Hold the low row and aim under the highest-priority enemy above.
  if (player.y < 600) input.down = true;
  // Nearest enemy first: bullets connect before the target drifts away.
  const target = state.enemies
    .filter((e) => e.y < player.y)
    .sort((a, b) => (b.type === 'boss' || b.type === 'tank' ? 1 : 0) - (a.type === 'boss' || a.type === 'tank' ? 1 : 0) || b.y - a.y)[0];
  if (target && Math.abs(target.x - player.x) > 8) {
    if (target.x > player.x) input.right = true; else input.left = true;
  }
  if (state.enemyBullets.length >= 10 && state.bombs > 0) input.useBomb = true;
  return input;
}

function snapshotPowerups(state) {
  return state.powerups.map((p) => ({ type: p.type, x: p.x, y: p.y }));
}

/** Detect pickups between two ticks: vanished while overlapping the player. */
function detectPickups(before, state, picked) {
  const player = state.player;
  for (const p of before) {
    const stillThere = state.powerups.some((q) => Math.abs(q.x - p.x) < 2 && Math.abs(q.y - p.y) < 2);
    if (!stillThere && Math.hypot(p.x - player.x, p.y - player.y) < player.radius + POWERUP.radius + 6) {
      picked.add(p.type);
    }
  }
}

/**
 * Run one seeded bot game until wave 5 is cleared, game over, or the tick
 * cap. Returns a stats object; `ok` means the run reached the wave-5 boss
 * and picked up all four power-up types.
 */
export function runPlaytest(seed, { maxTicks = GAME_CONFIG.tickHz * 480 } = {}) {
  const state = createGame(seed);
  const stats = {
    seed,
    ticks: 0,
    wavesReached: 0,
    bossSpawned: false,
    bossKilled: false,
    powerupsPicked: [],
    deaths: 0,
    score: 0,
    maxCombo: 0,
    bombsUsed: 0,
    waveTicks: {},
    outcome: 'timeout',
  };
  const picked = new Set();
  let bossWasAlive = false;
  let waveStartedAt = 0;
  let prevLives = state.lives;

  for (let tick = 0; tick < maxTicks; tick += 1) {
    const before = snapshotPowerups(state);
    const input = botInput(state);
    if (input.useBomb && state.bombs > 0) stats.bombsUsed += 1;
    update(state, input, DT);
    stats.ticks = state.tick;
    detectPickups(before, state, picked);
    if (state.lives < prevLives) stats.deaths += 1;
    prevLives = state.lives;

    if (state.wave > stats.wavesReached) {
      stats.wavesReached = state.wave;
      if (stats.waveTicks[state.wave - 1] === undefined && state.wave > 1) {
        stats.waveTicks[state.wave - 1] = stats.ticks - waveStartedAt;
      }
      waveStartedAt = stats.ticks;
    }
    stats.maxCombo = Math.max(stats.maxCombo, state.comboCount);
    const bossAlive = state.enemies.some((e) => e.type === 'boss');
    if (bossAlive) { stats.bossSpawned = true; bossWasAlive = true; }
    if (bossWasAlive && !bossAlive && state.wave >= 5) stats.bossKilled = true;

    if (state.phase === 'gameover') { stats.outcome = 'gameover'; break; }
    if (state.wave >= 6) { stats.outcome = 'wave-6'; break; }
  }
  stats.score = state.score;
  stats.powerupsPicked = [...picked];
  if (state.wave >= 6) stats.waveTicks[5] = stats.ticks - waveStartedAt;
  stats.ok = stats.bossSpawned && POWERUP_TYPES.every((t) => picked.has(t));
  return stats;
}

function main() {
  const args = process.argv.slice(2);
  const seedArg = args.includes('--seed') ? Number(args[args.indexOf('--seed') + 1]) : null;
  const maxSeeds = args.includes('--max-seeds') ? Number(args[args.indexOf('--max-seeds') + 1]) : 8;
  const json = args.includes('--json');
  const seeds = seedArg === null
    ? Array.from({ length: maxSeeds }, (_, i) => i + 1)
    : [seedArg];
  const runs = [];
  for (const seed of seeds) {
    const run = runPlaytest(seed);
    runs.push(run);
    if (!json) {
      console.log(
        `seed ${run.seed}: ${run.outcome} wave=${run.wavesReached} boss=${run.bossSpawned ? 'spawned' : '—'}${run.bossKilled ? ' killed' : ''} ` +
        `powerups=[${run.powerupsPicked.join(',')}] deaths=${run.deaths} score=${run.score} maxCombo=${run.maxCombo} ticks=${run.ticks}`,
      );
    }
    if (run.ok) break;
  }
  if (json) console.log(JSON.stringify(runs, null, 2));
  const passed = runs.some((r) => r.ok);
  console.log(passed
    ? `PASS: a bot run reached the wave-5 mini-boss and exercised all four power-ups`
    : `FAIL: no seed in [${seeds.join(', ')}] reached the wave-5 boss with all four power-ups`);
  process.exitCode = passed ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
