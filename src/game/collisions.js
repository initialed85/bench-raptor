/**
 * Collision resolution, run once per tick after movement. Order matters:
 * bullets first (they can kill enemies before ramming), then enemy fire,
 * ramming, hazards, and finally power-up pickups. All hit handling goes
 * through damageEnemy / damagePlayer so score, combo, shield and respawn
 * rules live in exactly one place each.
 */
import { circlesOverlap } from './entities.js';
import { damageEnemy } from './enemies.js';
import { damagePlayer } from './state.js';
import { applyPowerUp } from './powerups.js';
import { damageHazard } from './hazards.js';

export function resolveCollisions(state) {
  resolvePlayerBullets(state);
  resolveEnemyBullets(state);
  resolveEnemyRam(state);
  resolveHazards(state);
  resolvePowerupPickups(state);
}

function resolvePlayerBullets(state) {
  state.bullets = state.bullets.filter((bullet) => {
    for (let i = state.enemies.length - 1; i >= 0; i -= 1) {
      const enemy = state.enemies[i];
      if (circlesOverlap(bullet, enemy)) {
        if (damageEnemy(state, enemy, bullet.damage)) state.enemies.splice(i, 1);
        return false;
      }
    }
    for (let i = state.hazards.length - 1; i >= 0; i -= 1) {
      if (circlesOverlap(bullet, state.hazards[i])) {
        if (damageHazard(state.hazards[i], bullet.damage)) state.hazards.splice(i, 1);
        return false;
      }
    }
    return true;
  });
}

function resolveEnemyBullets(state) {
  const player = state.player;
  state.enemyBullets = state.enemyBullets.filter((bullet) => {
    for (let i = state.hazards.length - 1; i >= 0; i -= 1) {
      if (circlesOverlap(bullet, state.hazards[i])) {
        if (damageHazard(state.hazards[i], bullet.damage)) state.hazards.splice(i, 1);
        return false;
      }
    }
    if (player.alive && circlesOverlap(bullet, player)) {
      damagePlayer(state);
      return false;
    }
    return true;
  });
}

function resolveEnemyRam(state) {
  const player = state.player;
  if (!player.alive) return;
  for (let i = state.enemies.length - 1; i >= 0; i -= 1) {
    const enemy = state.enemies[i];
    if (circlesOverlap(enemy, player)) {
      if (damageEnemy(state, enemy, 2)) state.enemies.splice(i, 1);
      damagePlayer(state);
      if (!player.alive) return;
    }
  }
}

function resolveHazards(state) {
  const player = state.player;
  if (!player.alive) return;
  for (let i = state.hazards.length - 1; i >= 0; i -= 1) {
    if (circlesOverlap(player, state.hazards[i])) {
      state.hazards.splice(i, 1);
      damagePlayer(state);
      if (!player.alive) return;
    }
  }
}

function resolvePowerupPickups(state) {
  const player = state.player;
  if (!player.alive) return;
  state.powerups = state.powerups.filter((pu) => {
    if (circlesOverlap(pu, player)) {
      applyPowerUp(state, pu.type);
      return false;
    }
    return true;
  });
}
