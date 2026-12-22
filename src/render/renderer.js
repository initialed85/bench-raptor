/**
 * Renderer: draws one normalized core state per frame. Render-only — it
 * consumes `normalize()`d state, spawns juice from events, and never
 * advances game rules or mutates core state.
 *
 * Juice inventory: parallax terrain, additive glows, engine trail, muzzle
 * flash, bullet trails, hit-flash (white silhouette), screen shake, kill
 * popups (+score / combo), pickup bursts, explosions (sparks+smoke+ring),
 * boss fireworks, vignette, wave banner, invulnerability blink (<=3/s).
 *
 * Adaptive quality: an fps EMA drives the pure.js ladder; each step down
 * logs `[raptor] quality downgraded …` and fires `onQualityChange`.
 * `prefers-reduced-motion` (or opts.reducedMotion) cuts shake, flash and
 * particle counts and caps blinking.
 */
import { normalize, eventKind } from './adapter.js';
import { buildSpriteFactory } from './sprites.js';
import { ParticleSystem } from './particles.js';
import { Parallax } from './parallax.js';
import {
  clampDpr, qualityAt, qualityForFps, downgrade, upgrade, clampQualityLevel,
  shakeDecay, blinkVisible, killPopupText,
} from './pure.js';

const ENEMY_VARIANT = {
  drone: ['red', 'orange'], weaver: ['cyan', 'violet'],
  gunship: ['green', 'amber'], tank: ['steel', 'rust'], boss: ['default'],
};
const POWERUP_COLOR = { spread: '#38bdf8', rapid: '#f59e0b', shield: '#4ade80', bomb: '#f87171' };

export class Renderer {
  constructor(canvas, {
    width = 960, height = 720, seed = 1337,
    reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    quality = 0, onQualityChange = null,
  } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = width; this.height = height;
    this.reducedMotion = Boolean(reducedMotion);
    this.factory = buildSpriteFactory(seed);
    this.particles = new ParticleSystem({ seed: seed ^ 0x51ab });
    this.parallax = new Parallax(this.factory, { width, height, seed: seed ^ 0x77 });
    this.onQualityChange = onQualityChange;
    this.qualityLevel = clampQualityLevel(quality);
    this.dpr = 1;
    this.fps = 60;
    this._fpsEma = 60;
    this._qualityTimer = 0;
    this._goodStreak = 0;
    this.shake = 0;
    this.popups = [];
    this.banner = null; // { text, until }
    this._lastTime = 0;
    this._elapsed = 0;
    this._lastBulletCount = 0;
    this._scroll = 0; // accumulated from worldSpeed when the core has no scrollY
    this._prev = null; // last normalized snapshot, for state-delta juice
    this._bannerKey = null;
    this._vignette = null;
    this._hitFlashRed = 0;
    this.resize();
  }

  /* ------------------------------ sizing -------------------------------- */

  resize(cssWidth = this.width, cssHeight = this.height) {
    this.width = cssWidth; this.height = cssHeight;
    this.dpr = clampDpr(window.devicePixelRatio || 1, this.qualityLevel);
    this.canvas.width = Math.round(cssWidth * this.dpr);
    this.canvas.height = Math.round(cssHeight * this.dpr);
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = `${cssHeight}px`;
    this.parallax.resize(cssWidth, cssHeight);
    this._vignette = null; // rebuilt lazily at the new size
  }

  get quality() {
    const q = qualityAt(this.qualityLevel);
    return { level: q.level, name: q.name, dpr: this.dpr, particleScale: q.particleScale, glow: q.glow, trails: q.trails };
  }

  /** Observable snapshot for tests / the demo's `window.__raptor`. */
  snapshot() {
    return {
      fps: Math.round(this.fps), quality: this.quality,
      particles: this.particles.count, popups: this.popups.length,
      shake: Number(this.shake.toFixed(2)), reducedMotion: this.reducedMotion,
      sprites: this.factory.count(), dpr: this.dpr,
    };
  }

  /** Force a quality level (demo `?quality=low`, headless probes). */
  setQuality(level) {
    const next = clampQualityLevel(level);
    if (next === this.qualityLevel) return;
    this._setQuality(next, 'forced');
  }

  _setQuality(next, why) {
    const prev = this.qualityLevel;
    this.qualityLevel = next;
    this.resize(this.width, this.height); // re-apply DPR cap for the new level
    console.warn(`[raptor] quality ${why}: ${qualityAt(prev).name} -> ${qualityAt(next).name} (fps ${Math.round(this.fps)})`);
    if (this.onQualityChange) this.onQualityChange(this.quality, { from: prev, to: next, why });
  }

  _adaptQuality(dt) {
    this._qualityTimer += dt;
    if (this._qualityTimer < 0.5) return;
    this._qualityTimer = 0;
    const next = qualityForFps(this.qualityLevel, this._fpsEma);
    if (next === this.qualityLevel) { this._goodStreak = 0; return; }
    if (next === downgrade(this.qualityLevel) && this.qualityLevel < 3) {
      this._goodStreak = 0;
      this._setQuality(next, 'downgraded (fps < 45)');
    } else if (next === upgrade(this.qualityLevel)) {
      // Only climb back after sustained good fps, so we don't thrash.
      if (++this._goodStreak >= 4) { this._goodStreak = 0; this._setQuality(next, 'upgraded (sustained fps > 57)'); }
    } else {
      this._goodStreak = 0;
    }
  }

  /* ------------------------------ juice API ------------------------------ */

  addShake(magnitude) {
    const scale = this.reducedMotion ? 0.3 : 1;
    this.shake = Math.min(24, this.shake + magnitude * scale);
  }

  popup(x, y, text, color = '#fde68a') {
    this.popups.push({ x, y, text, color, age: 0, life: this.reducedMotion ? 0.9 : 1.2 });
  }

  showBanner(text, duration = 2.2) {
    this.banner = { text, until: this._elapsed + duration };
  }

  /** Feed a core/demo event in; returns the juice kind handled, or null. */
  emit(event) {
    const kind = eventKind(event);
    if (!kind) return null;
    const x = Number.isFinite(event.x) ? event.x : this.width / 2;
    const y = Number.isFinite(event.y) ? event.y : this.height / 2;
    const q = this.qualityLevel, rm = this.reducedMotion;
    switch (kind) {
      case 'kill': {
        const scale = event.kind === 'boss' || event.boss ? 2 : 1;
        this.particles.explosion(x, y, { scale, level: q, reducedMotion: rm });
        this.particles.debris(x, y, { level: q, reducedMotion: rm });
        this.popup(x, y - 12, killPopupText(event.score ?? event.value ?? 100, event.combo ?? 0));
        if (!rm) this.addShake(2.5 * scale);
        break;
      }
      case 'hit':
        this.particles.sparks(x, y, { level: q, reducedMotion: rm });
        break;
      case 'playerHit':
        this.addShake(10);
        this._hitFlashRed = rm ? 0.15 : 0.35;
        this.particles.explosion(x, y, { scale: 0.8, level: q, reducedMotion: rm });
        break;
      case 'pickup': {
        const type = String(event.powerUp ?? event.type ?? 'spread').replace('powerup-', '');
        this.particles.pickupBurst(x, y, POWERUP_COLOR[type] || '#22d3ee', { level: q, reducedMotion: rm });
        this.popup(x, y - 14, `${type.toUpperCase()}!`, POWERUP_COLOR[type] || '#fde68a');
        break;
      }
      case 'bossDeath':
        this.particles.fireworks(x, y, { level: q, reducedMotion: rm });
        this.addShake(16);
        this.popup(x, y - 20, 'BOSS DOWN!', '#fde68a');
        break;
      case 'boss':
        this.showBanner('⚠ BOSS ⚠');
        break;
      case 'wave':
        if (event.wave) this.showBanner(`WAVE ${event.wave}`);
        break;
      case 'muzzle':
        this.particles.muzzle(x, y, { level: q, reducedMotion: rm });
        break;
    }
    return kind;
  }

  /**
   * Juice inferred from the previous frame's normalized state. Purely
   * positional disappearance: an enemy/power-up that was on-screen and is
   * gone (and not just moved a little) is treated as killed/collected.
   * Capped per frame so wave resets don't detonate the whole field.
   */
  _diffJuice(s) {
    const prev = this._prev;
    if (!prev || s.paused || (s.phase && s.phase !== 'playing')) return;
    const q = this.qualityLevel, rm = this.reducedMotion;
    let explosions = 0;
    for (const e of prev.enemies) {
      if (e.y < 0 || e.y > this.height || e.x < 0 || e.x > this.width) continue;
      const survived = s.enemies.some((c) => Math.abs(c.x - e.x) < 40 && Math.abs(c.y - e.y) < 40);
      if (survived || explosions >= 3) continue;
      explosions++;
      if (e.kind === 'boss') {
        this.particles.fireworks(e.x, e.y, { level: q, reducedMotion: rm });
        this.addShake(16);
        this.popup(e.x, e.y - 20, 'BOSS DOWN!', '#fde68a');
      } else {
        this.particles.explosion(e.x, e.y, { level: q, reducedMotion: rm });
        this.popup(e.x, e.y - 12, killPopupText(e.score ?? 100, s.combo));
        if (!rm) this.addShake(2);
      }
    }
    for (const p of prev.powerUps) {
      if (p.y < 0 || p.y > this.height) continue;
      const survived = s.powerUps.some((c) => Math.abs(c.x - p.x) < 40 && Math.abs(c.y - p.y) < 40);
      if (!survived) this.emit({ type: 'pickup', x: p.x, y: p.y, powerUp: String(p.kind).replace('powerup-', '') });
    }
    if (s.lives < prev.lives && s.player) {
      this.emit({ type: 'playerHit', x: s.player.x, y: s.player.y });
    }
  }

  /* ------------------------------ drawing -------------------------------- */

  _drawSprite(name, x, y, { flip = false, bank = 0, alpha = 1, scale = 1, flash = 0 } = {}) {
    const key = flip ? `${name}:flip` : name;
    let sprite = this.factory.get(key) || this.factory.get(name);
    if (!sprite) return;
    if (flash > 0) {
      const white = this.factory.white(key) || this.factory.white(name);
      if (white) sprite = white;
    }
    const w = sprite.width * scale, h = sprite.height * scale;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    if (bank) ctx.rotate(bank * 0.22);
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  _glow(x, y, variant, radius, alpha) {
    if (!qualityAt(this.qualityLevel).glow || this.reducedMotion && alpha < 0.4) return;
    const sprite = this.factory.get(`glow:${variant}`) || this.factory.get('glow:orange');
    if (!sprite) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
    ctx.restore();
  }

  _drawEnemy(e) {
    const name = ENEMY_VARIANT[e.kind] ? e.kind : 'drone';
    const variant = ENEMY_VARIANT[name][(e.raw?.variant ?? 0) % ENEMY_VARIANT[name].length];
    const flash = e.flash > 0 ? 1 : 0;
    // Weaver flips with its sine phase; core may also set `flip` directly.
    const flip = e.flip || (name === 'weaver' && Math.sin((e.raw?.phase ?? 0) + this._elapsed * 3) < 0);
    this._drawSprite(`${name}:${variant}`, e.x, e.y, { flip, bank: e.bank, flash });
    if (e.maxHp && e.hp !== undefined && e.hp < e.maxHp) {
      const frac = Math.max(0, Math.min(1, e.hp / e.maxHp));
      const w = 36;
      this.ctx.fillStyle = 'rgba(0,0,0,0.55)'; this.ctx.fillRect(e.x - w / 2, e.y - 26, w, 4);
      this.ctx.fillStyle = frac > 0.4 ? '#4ade80' : '#f87171'; this.ctx.fillRect(e.x - w / 2, e.y - 26, w * frac, 4);
    }
    if (flash) this._glow(e.x, e.y, 'white', 26, 0.35);
  }

  _vignetteCanvas() {
    if (this._vignette) return this._vignette;
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.round(this.width / 2)); c.height = Math.max(2, Math.round(this.height / 2));
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(c.width / 2, c.height / 2, Math.min(c.width, c.height) * 0.42, c.width / 2, c.height / 2, Math.max(c.width, c.height) * 0.72);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(2,4,10,0.55)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
    this._vignette = c;
    return c;
  }

  /**
   * Render one frame. `state` is raw core state (normalized here); `nowMs`
   * is a performance.now()-style timestamp. Returns the normalized state.
   */
  render(state, nowMs = 0) {
    const dt = this._lastTime ? Math.min(0.1, Math.max(0, (nowMs - this._lastTime) / 1000)) : 1 / 60;
    this._lastTime = nowMs;
    this._elapsed += dt;
    if (dt > 0) {
      const fps = 1 / dt;
      this._fpsEma = this._fpsEma * 0.92 + fps * 0.08;
      this.fps = this._fpsEma;
    }
    this._adaptQuality(dt);

    const s = normalize(state, { drainEvents: true });
    for (const event of s.events) this.emit(event);
    // Ticket-13 core has no events queue: infer juice from state deltas
    // (enemy/power-up disappearing, lives dropping) when no events arrived.
    if (!s.events.length) this._diffJuice(s);
    this._prev = {
      enemies: s.enemies.map((e) => ({ x: e.x, y: e.y, kind: e.kind, score: e.raw?.score })),
      powerUps: s.powerUps.map((p) => ({ x: p.x, y: p.y, kind: p.kind })),
      lives: s.lives,
    };
    // Core exposes worldSpeed, not a scroll offset: accumulate it here.
    if (s.scrollY > 0) this._scroll = s.scrollY;
    else this._scroll += (s.worldSpeed || 0) * dt;

    // Muzzle flash when the bullet count rises (no event needed from core).
    if (s.bullets.length > this._lastBulletCount && s.player) {
      this.particles.muzzle(s.player.x, s.player.y - 30, { level: this.qualityLevel, reducedMotion: this.reducedMotion });
    }
    this._lastBulletCount = s.bullets.length;

    // Engine trail while the player is alive.
    if (s.player && s.player.alive && !s.paused) {
      this.particles.trail(s.player.x, s.player.y + 30, { level: this.qualityLevel, reducedMotion: this.reducedMotion });
    }

    this.shake = shakeDecay(this.shake, dt, 6);
    this.particles.update(dt);
    this._hitFlashRed = Math.max(0, this._hitFlashRed - dt);

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }

    this.parallax.draw(ctx, this._scroll);

    for (const h of s.hazards) {
      const name = h.kind === 'crystal' ? 'hazard:crystal' : 'hazard:rock';
      this._drawSprite(name, h.x, h.y, { bank: h.bank });
    }

    for (const p of s.powerUps) {
      const type = String(p.kind).replace('powerup-', '');
      const bob = Math.sin(this._elapsed * 3 + p.x * 0.05) * 3;
      this._glow(p.x, p.y + bob, 'cyan', 26, 0.35 + 0.15 * Math.sin(this._elapsed * 4));
      this._drawSprite(`powerup-${type}`, p.x, p.y + bob);
    }

    for (const e of s.enemies) this._drawEnemy(e);

    const showTrails = qualityAt(this.qualityLevel).trails;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const b of s.bullets) {
      if (showTrails) {
        ctx.strokeStyle = 'rgba(103,232,249,0.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.035, b.y - b.vy * 0.035); ctx.stroke();
      }
      this._drawSprite('bullet', b.x, b.y);
      this._glow(b.x, b.y, 'cyan', 12, 0.5);
    }
    for (const b of s.enemyBullets) {
      if (showTrails) {
        ctx.strokeStyle = 'rgba(251,113,133,0.5)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.035, b.y - b.vy * 0.035); ctx.stroke();
      }
      this._drawSprite('enemyBullet', b.x, b.y);
      this._glow(b.x, b.y, 'red', 13, 0.5);
    }
    ctx.restore();

    if (s.player && s.player.alive) {
      const blink = s.player.invulnerable && !blinkVisible(this._elapsed, this.reducedMotion ? 0.34 : 0.22);
      if (!blink) {
        const name = s.player.shield ? 'player:shield' : 'player';
        this._glow(s.player.x, s.player.y, 'orange', 30, 0.28);
        this._drawSprite(name, s.player.x, s.player.y, { bank: s.player.bank });
      }
    }

    this.particles.draw(ctx);

    // Kill popups rise and fade.
    this.popups = this.popups.filter((p) => (p.age += dt) < p.life);
    ctx.save();
    ctx.textAlign = 'center'; ctx.font = 'bold 16px system-ui, sans-serif';
    for (const p of this.popups) {
      const t = p.age / p.life;
      ctx.globalAlpha = 1 - t * t;
      ctx.fillStyle = '#000'; ctx.fillText(p.text, p.x + 1, p.y - p.age * 34 + 1);
      ctx.fillStyle = p.color; ctx.fillText(p.text, p.x, p.y - p.age * 34);
    }
    ctx.restore();

    ctx.drawImage(this._vignetteCanvas(), 0, 0, this.width, this.height);
    if (this._hitFlashRed > 0) {
      ctx.fillStyle = `rgba(220,38,38,${this._hitFlashRed})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    const bannerText = typeof s.banner === 'string' ? s.banner : s.banner?.text || null;
    const bannerKey = bannerText || (s.phase === 'gameover' ? 'GAME OVER' : null);
    if (bannerKey && bannerKey !== this._bannerKey) { this.showBanner(bannerKey, 2.2); this._bannerKey = bannerKey; }
    if (!bannerKey) this._bannerKey = null;
    if (this.banner && this._elapsed < this.banner.until) {
      const remain = this.banner.until - this._elapsed;
      ctx.save();
      ctx.globalAlpha = Math.min(1, remain);
      ctx.textAlign = 'center'; ctx.font = '900 44px system-ui, sans-serif';
      ctx.fillStyle = '#ffb300'; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 6;
      const y = this.height * 0.32;
      ctx.strokeText(this.banner.text, this.width / 2, y);
      ctx.fillText(this.banner.text, this.width / 2, y);
      ctx.restore();
    }

    ctx.restore();
    return s;
  }
}
