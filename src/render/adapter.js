/**
 * Tolerant adapter between the pure core's state and the renderer.
 *
 * Ticket 13's core (src/game/) lands separately; the renderer must not guess
 * field names in draw code. All aliasing lives here, and every lookup falls
 * back safely: `normalize(null)` returns an empty, renderable state. Events
 * are *copied* (see the drainEvents note below).
 *
 * The renderer never mutates core state on a plain normalize(); the only
 * exception is `drainEvents: true`, which empties *every* alias array that
 * supplied events (events/lastEvents/eventQueue/notifications) so the
 * renderer's once-per-frame consumption never re-emits.
 *
 * Accepted shapes (first hit wins):
 *   player: state.player | state.jet | state.ship
 *   enemies: state.enemies | state.hostiles
 *   bullets: state.bullets | state.playerBullets | state.shots
 *   enemyBullets: state.enemyBullets | state.hostileBullets
 *   powerUps: state.powerUps | state.powerups | state.pickups | state.drops
 *   hazards: state.hazards | state.obstacles | state.terrainHazards
 *   kind: e.type | e.kind | e.archetype | e.name
 *   flash: e.hitFlash | e.flash | e.flashTimer
 *   scroll: state.scrollY | state.worldScroll | state.scroll | state.world?.scrollY
 *   events: state.events | state.lastEvents | state.eventQueue
 *   combo: state.combo | state.comboCount | state.score?.combo
 */

function firstOf(obj, keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null) return obj[k];
  }
  return undefined;
}

function num(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function normEntity(e) {
  if (!e || typeof e !== 'object') return null;
  return {
    x: num(firstOf(e, ['x', 'px'])),
    y: num(firstOf(e, ['y', 'py'])),
    vx: num(firstOf(e, ['vx', 'dx'])),
    vy: num(firstOf(e, ['vy', 'dy'])),
    kind: firstOf(e, ['type', 'kind', 'archetype', 'name']) || 'drone',
    hp: num(firstOf(e, ['hp', 'health']), undefined),
    maxHp: num(firstOf(e, ['maxHp', 'maxHealth', 'hpMax']), undefined),
    flash: num(firstOf(e, ['hitFlash', 'flash', 'flashTimer']), 0),
    bank: num(firstOf(e, ['bank', 'tilt', 'bankAngle']), 0),
    flip: Boolean(firstOf(e, ['flip', 'facingLeft', 'mirrored'])),
    radius: num(firstOf(e, ['radius', 'r']), undefined),
    raw: e,
  };
}

function normPlayer(p) {
  if (!p || typeof p !== 'object') return null;
  const base = normEntity(p);
  return {
    ...base,
    alive: firstOf(p, ['alive', 'isAlive']) !== false,
    invulnerable: Boolean(firstOf(p, ['invulnerable', 'invuln', 'shielded'])),
    firing: Boolean(firstOf(p, ['firing', 'isFiring', 'shooting'])),
    shield: Boolean(firstOf(p, ['shield', 'hasShield'])),
  };
}

export function normalize(state, { drainEvents = false } = {}) {
  const s = state && typeof state === 'object' ? state : {};
  const rawEvents = list(firstOf(s, ['events', 'lastEvents', 'eventQueue', 'notifications']));
  const events = rawEvents.map((e) => (e && typeof e === 'object' ? { ...e } : { type: String(e) }));
  if (drainEvents) {
    for (const key of ['events', 'lastEvents', 'eventQueue', 'notifications']) {
      if (Array.isArray(s[key])) s[key].length = 0;
    }
  }

  const scoreObj = firstOf(s, ['score']) && typeof s.score === 'object' ? s.score : null;
  const player = normPlayer(firstOf(s, ['player', 'jet', 'ship']));
  // Ticket-13 core keeps the shield flag on the state, not the player.
  if (player && player.shield === false && firstOf(s, ['shield']) !== undefined) {
    player.shield = Boolean(firstOf(s, ['shield']));
  }
  const phase = firstOf(s, ['phase']) || null;
  const bannerText = firstOf(s, ['bannerText']);
  return {
    player,
    enemies: list(firstOf(s, ['enemies', 'hostiles'])).map(normEntity).filter(Boolean),
    bullets: list(firstOf(s, ['bullets', 'playerBullets', 'shots'])).map(normEntity).filter(Boolean),
    enemyBullets: list(firstOf(s, ['enemyBullets', 'hostileBullets', 'enemyShots'])).map(normEntity).filter(Boolean),
    powerUps: list(firstOf(s, ['powerUps', 'powerups', 'pickups', 'drops'])).map(normEntity).filter(Boolean),
    hazards: list(firstOf(s, ['hazards', 'obstacles', 'terrainHazards'])).map(normEntity).filter(Boolean),
    scrollY: num(firstOf(s, ['scrollY', 'worldScroll', 'scroll', 'worldY']) ?? (s.world && s.world.scrollY), 0),
    worldSpeed: num(firstOf(s, ['worldSpeed', 'scrollSpeed', 'speed']), 0),
    score: num(scoreObj?.value ?? firstOf(s, ['score', 'points']), 0),
    hiScore: num(firstOf(s, ['hiScore', 'highScore', 'best']), 0),
    lives: num(firstOf(s, ['lives']), 3),
    wave: num(firstOf(s, ['wave', 'waveNumber']), 1),
    combo: num(firstOf(s, ['combo', 'comboCount']) ?? scoreObj?.combo, 0),
    banner: firstOf(s, ['waveBanner', 'banner', 'announcement']) || (phase === 'banner' && bannerText ? bannerText : null),
    phase,
    bannerTimer: num(firstOf(s, ['bannerTimer']), 0),
    paused: Boolean(firstOf(s, ['paused', 'isPaused'])),
    gameOver: Boolean(firstOf(s, ['gameOver', 'isGameOver'])) || phase === 'gameover',
    events,
  };
}

/** Map an event (core or demo) to a juice kind, or null if unknown. */
export function eventKind(event) {
  if (!event || typeof event !== 'object') return null;
  const raw = String(firstOf(event, ['type', 'kind', 'name', 'event']) || '').toLowerCase();
  if (!raw) return null;
  if (raw.includes('boss') && (raw.includes('death') || raw.includes('kill') || raw.includes('destroy'))) return 'bossDeath';
  if (raw.includes('explosion')) return event.boss || event.kind === 'boss' ? 'bossDeath' : 'kill';
  if (raw.includes('bomb')) return 'kill';
  if (raw.includes('boss')) return 'boss';
  if (raw.includes('pickup') || raw.includes('powerup') || raw.includes('power-up') || raw.includes('collect')) return 'pickup';
  if (raw.includes('playerhit') || raw.includes('player_hit') || raw.includes('playerhurt') || raw.includes('damage') && raw.includes('player')) return 'playerHit';
  if (raw.includes('hit')) return 'hit';
  if (raw.includes('kill') || raw.includes('destroy') || raw.includes('explode') || raw.includes('death')) return 'kill';
  if (raw.includes('wave')) return 'wave';
  if (raw.includes('muzzle') || raw.includes('fire') || raw.includes('shoot')) return 'muzzle';
  return null;
}
