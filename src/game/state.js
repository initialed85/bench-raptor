/**
 * Game state: one plain object the whole core mutates. `createGame(seed)`
 * builds a fresh state in the wave-banner phase; `update` (update.js)
 * advances it. Player damage / respawn live here because every hit source
 * (enemy bullets, ramming, hazards) funnels through `damagePlayer`.
 */
import { EXTRA_LIFE, PLAYER, POWERUP, WAVE } from './config.js';
import { createRng } from './rng.js';
import { createPlayer, playfield } from './entities.js';
import { resetCombo } from './score.js';
import { pushEvent } from './events.js';

export function createGame(seed) {
  const state = {
    rng: createRng(seed),
    phase: 'banner', // 'banner' | 'playing' | 'gameover'
    tick: 0,
    wave: 0, // startWave() increments to 1
    bannerTimer: WAVE.bannerTime,
    bannerText: 'WAVE 1',
    spawned: 0, // enemies spawned this wave
    budget: 0, // enemies to spawn this wave
    spawnTimer: 0,
    hazardTimer: 0,
    worldSpeed: 0,
    hpMultiplier: 1,
    fireRateMultiplier: 1,
    spawnInterval: WAVE.baseSpawnInterval,
    player: createPlayer(),
    lives: PLAYER.startLives,
    nextExtraLife: EXTRA_LIFE.every, // next score milestone that grants a life
    score: 0,
    comboCount: 0,
    comboTimer: 0,
    bullets: [], // player (friendly) bullets
    enemyBullets: [],
    enemies: [],
    powerups: [],
    hazards: [],
    shield: false,
    events: [], // shell-facing queue (renderer/audio), drained per frame
    spreadTimer: 0, // seconds remaining
    rapidTimer: 0,
    bombs: POWERUP.startBombStock,
  };
  return state;
}

/** True while the player cannot be damaged (respawn grace period). */
export function isInvulnerable(state) {
  return state.player.invuln > 0;
}

/**
 * Apply a hit to the player. A shield absorbs exactly one hit; otherwise a
 * life is lost and the player respawns invulnerable. Returns what happened:
 * 'invulnerable' | 'shield' | 'hit' | 'gameover'. Combo resets on any hit
 * that reaches the player, including a shield-absorbed one.
 */
export function damagePlayer(state) {
  const player = state.player;
  if (!player.alive || player.invuln > 0) return 'invulnerable';
  if (state.shield) {
    state.shield = false;
    resetCombo(state);
    pushEvent(state, 'playerHit', { x: player.x, y: player.y, shield: true });
    return 'shield';
  }
  state.lives -= 1;
  resetCombo(state);
  state.enemyBullets.length = 0; // clear incoming fire on respawn
  if (state.lives <= 0) {
    player.alive = false;
    state.phase = 'gameover';
    pushEvent(state, 'playerHit', { x: player.x, y: player.y, gameover: true });
    return 'gameover';
  }
  respawnPlayer(state);
  pushEvent(state, 'playerHit', { x: player.x, y: player.y });
  return 'hit';
}

export function respawnPlayer(state) {
  const { width, height } = playfield();
  const player = state.player;
  player.x = width / 2;
  player.y = height - 60;
  player.vx = 0;
  player.vy = 0;
  player.bank = 0;
  player.fireCooldown = 0;
  player.invuln = PLAYER.invulnTime;
  player.alive = true;
}
