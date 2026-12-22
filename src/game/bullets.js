/**
 * Player firing and bullet motion. Firing honours the cooldown (shortened
 * by Rapid) and, while Spread is active, fires a 3-way volley. Bullets are
 * moved and culled here; collisions are resolved in collisions.js.
 */
import { PLAYER, SPREAD_ANGLE } from './config.js';
import { createBullet, offPlayfield } from './entities.js';
import { fireInterval, isSpreadActive } from './powerups.js';
import { pushEvent } from './events.js';

export function tryFire(state, dt) {
  const player = state.player;
  if (!player.alive) return;
  player.fireCooldown -= dt;
  if (player.fireCooldown > 0) return;
  player.fireCooldown = fireInterval(state);
  pushEvent(state, 'shoot', { x: player.x, y: player.y });
  const angles = isSpreadActive(state) ? [-SPREAD_ANGLE, 0, SPREAD_ANGLE] : [0];
  for (const angle of angles) {
    state.bullets.push(
      createBullet(
        player.x,
        player.y - player.radius,
        Math.sin(angle) * PLAYER.bulletSpeed,
        -Math.cos(angle) * PLAYER.bulletSpeed,
        PLAYER.bulletDamage,
        PLAYER.bulletRadius,
      ),
    );
  }
}

export function updateBullets(state, dt) {
  state.bullets = state.bullets.filter((bullet) => {
    bullet.x += bullet.vx * dt;
    bullet.y += bullet.vy * dt;
    return !offPlayfield(bullet);
  });
  state.enemyBullets = state.enemyBullets.filter((bullet) => {
    bullet.x += bullet.vx * dt;
    bullet.y += bullet.vy * dt;
    return !offPlayfield(bullet);
  });
}
