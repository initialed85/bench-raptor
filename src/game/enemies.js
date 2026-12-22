/**
 * Enemy archetypes and their AI. Movement patterns are pure functions of
 * the enemy's age `t` (set in updateEnemies), so behaviour is
 * deterministic given the state. Gunships fire aimed bursts; the mini-boss
 * (every 5th wave) alternates radial and aimed patterns. Tanks are
 * armoured: each hit deals at least 1 damage, armour shaves the rest.
 */
import { addKillScore } from './score.js';
import { createEnemyBullet, directionTo, offPlayfield, playfield } from './entities.js';
import { dropPowerUp } from './powerups.js';
import { pushEvent } from './events.js';

export const ARCHETYPES = Object.freeze({
  drone: { hp: 2, speed: 95, radius: 13, score: 100, dropChance: 0.16 },
  weaver: { hp: 3, speed: 120, radius: 14, score: 150, dropChance: 0.22 },
  gunship: { hp: 5, speed: 70, radius: 16, score: 250, dropChance: 0.30, fireInterval: 1.6, burst: 3 },
  tank: { hp: 14, speed: 45, radius: 24, score: 400, dropChance: 1, armour: 1 },
  // Boss patterns: radial ring, then aimed triple (spread ±aimedSpread).
  // fireInterval delays the first volley until the boss has settled.
  boss: {
    hp: 48, speed: 55, radius: 38, score: 2000, dropChance: 1, fireInterval: 1.2,
    radialCount: 10, radialSpeed: 185, radialInterval: 2.6,
    aimedSpeed: 300, aimedSpread: 0.14, aimedInterval: 1.3,
  },
});

/** Archetypes unlocked by wave (tank is the guaranteed power-up dropper). */
export function availableArchetypes(wave) {
  const list = ['drone'];
  if (wave >= 2) list.push('weaver');
  if (wave >= 3) list.push('gunship');
  if (wave >= 4) list.push('tank');
  return list;
}

export function createEnemy(type, x, wave, rng, hpMultiplier = 1) {
  const base = ARCHETYPES[type];
  if (!base) throw new Error(`unknown enemy type: ${type}`);
  const { width } = playfield();
  return {
    type,
    x,
    y: -base.radius,
    baseX: x,
    vx: 0,
    vy: base.speed + Math.min(40, wave * 3),
    radius: base.radius,
    hp: Math.max(1, Math.round(base.hp * hpMultiplier)),
    maxHp: Math.max(1, Math.round(base.hp * hpMultiplier)),
    armour: base.armour || 0,
    score: base.score,
    dropChance: base.dropChance,
    t: 0,
    phase: rng.range(0, Math.PI * 2),
    fireTimer: base.fireInterval ? base.fireInterval * rng.range(0.8, 1.2) : 0,
    burstLeft: 0,
    burstTimer: 0,
    patternIndex: 0,
    hoverY: type === 'gunship' ? 170 : type === 'boss' ? 110 : 0,
    spawnedX: x,
    width,
  };
}

export function isBossWave(wave) {
  return wave > 0 && wave % 5 === 0;
}

function moveEnemy(state, enemy, dt) {
  enemy.t += dt;
  switch (enemy.type) {
    case 'drone':
      enemy.y += enemy.vy * dt;
      break;
    case 'weaver':
      enemy.y += enemy.vy * dt;
      enemy.x = enemy.baseX + Math.sin(enemy.t * 3 + enemy.phase) * 55;
      break;
    case 'gunship':
      if (enemy.y < enemy.hoverY) {
        enemy.y += enemy.vy * dt;
      } else {
        enemy.x = enemy.baseX + Math.sin(enemy.t * 1.4 + enemy.phase) * 40;
      }
      break;
    case 'tank':
      enemy.y += enemy.vy * dt;
      break;
    case 'boss':
      if (enemy.y < enemy.hoverY) {
        enemy.y += enemy.vy * dt;
      } else {
        enemy.x = enemy.width / 2 + Math.sin(enemy.t * 0.8) * 220;
      }
      break;
  }
}

function aimBullet(state, enemy, speed) {
  const dir = directionTo(enemy, state.player);
  state.enemyBullets.push(
    createEnemyBullet(enemy.x, enemy.y + enemy.radius, dir.x * speed, dir.y * speed),
  );
}

function fireEnemy(state, enemy, dt) {
  if (enemy.type === 'gunship') {
    if (enemy.burstLeft > 0) {
      enemy.burstTimer -= dt;
      if (enemy.burstTimer <= 0) {
        aimBullet(state, enemy, 260);
        enemy.burstLeft -= 1;
        enemy.burstTimer = 0.09;
      }
      return;
    }
    if (enemy.y > 0 && enemy.fireTimer <= 0) {
      enemy.burstLeft = ARCHETYPES.gunship.burst;
      enemy.burstTimer = 0;
      enemy.fireTimer = ARCHETYPES.gunship.fireInterval / state.fireRateMultiplier;
    }
  } else if (enemy.type === 'boss' && enemy.y > 0) {
    enemy.fireTimer -= dt;
    if (enemy.fireTimer <= 0) {
      const boss = ARCHETYPES.boss;
      enemy.patternIndex = (enemy.patternIndex + 1) % 2;
      if (enemy.patternIndex === 0) {
        // Radial ring, rotating with the boss's age.
        for (let i = 0; i < boss.radialCount; i += 1) {
          const angle = (i / boss.radialCount) * Math.PI * 2 + enemy.t;
          state.enemyBullets.push(
            createEnemyBullet(enemy.x, enemy.y, Math.cos(angle) * boss.radialSpeed, Math.sin(angle) * boss.radialSpeed),
          );
        }
        enemy.fireTimer = boss.radialInterval / state.fireRateMultiplier;
      } else {
        // Aimed triple, fanned so all three can be dodged, not stacked.
        const dir = directionTo(enemy, state.player);
        const baseAngle = Math.atan2(dir.y, dir.x);
        for (const offset of [-boss.aimedSpread, 0, boss.aimedSpread]) {
          const angle = baseAngle + offset;
          state.enemyBullets.push(
            createEnemyBullet(enemy.x, enemy.y + enemy.radius, Math.cos(angle) * boss.aimedSpeed, Math.sin(angle) * boss.aimedSpeed),
          );
        }
        enemy.fireTimer = boss.aimedInterval / state.fireRateMultiplier;
      }
    }
  }
  if (enemy.type === 'gunship' && enemy.burstLeft === 0) enemy.fireTimer -= dt;
}

/** Advance all enemies; drop those that have left the playfield. */
export function updateEnemies(state, dt) {
  state.enemies = state.enemies.filter((enemy) => {
    moveEnemy(state, enemy, dt);
    fireEnemy(state, enemy, dt);
    return !offPlayfield(enemy, 60);
  });
}

/**
 * Damage an enemy; returns true when it died. Kills award score (via the
 * combo) and may drop a power-up, chosen with the state's rng.
 */
export function damageEnemy(state, enemy, damage) {
  const dealt = Math.max(1, damage - enemy.armour);
  enemy.hp -= dealt;
  if (enemy.hp > 0) return false;
  pushEvent(state, 'explosion', {
    kind: enemy.type, boss: enemy.type === 'boss', x: enemy.x, y: enemy.y, score: enemy.score,
  });
  addKillScore(state, enemy.score);
  if (state.rng.chance(enemy.dropChance)) {
    const type = state.rng.pick(['spread', 'rapid', 'shield', 'bomb']);
    dropPowerUp(state, type, enemy.x, enemy.y);
  }
  return true;
}
