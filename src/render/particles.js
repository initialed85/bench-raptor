/**
 * Particle system: sparks, smoke, shockwave rings, debris, engine trail,
 * muzzle flashes, pickup bursts and boss fireworks. Render-only — particles
 * are spawned from renderer events, never from game rules.
 *
 * Additive (`lighter`) for sparks/glows/rings; normal blending for smoke and
 * debris so they read as matter, not light. Caps come from pure.js so the
 * adaptive-quality ladder and reduced-motion budgets are testable in node.
 */
import { mulberry32, randRange, budgetCount, particleCap } from './pure.js';

const TAU = Math.PI * 2;

export class ParticleSystem {
  constructor({ seed = 1337, onCapDrop } = {}) {
    this.particles = [];
    this.rng = mulberry32(seed);
    this.onCapDrop = onCapDrop;
  }

  get count() { return this.particles.length; }

  clear() { this.particles.length = 0; }

  /** Spawn helper enforcing the live-particle cap. */
  #add(particle, level, reducedMotion) {
    const cap = particleCap(level, reducedMotion);
    if (this.particles.length >= cap) {
      if (this.onCapDrop) this.onCapDrop(cap);
      return false;
    }
    this.particles.push(particle);
    return true;
  }

  #burst(x, y, { count, speed, life, size, colors, gravity = 0, drag = 0, additive = true, shape = 'dot', level = 0, reducedMotion = false, angle = null, spread = TAU }) {
    const n = budgetCount(count, level, reducedMotion);
    for (let i = 0; i < n; i++) {
      const a = angle === null ? this.rng() * TAU : angle + (this.rng() - 0.5) * spread;
      const v = randRange(this.rng, speed * 0.35, speed);
      this.#add({
        x, y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: randRange(this.rng, life * 0.6, life),
        age: 0,
        size: randRange(this.rng, size * 0.5, size * 1.4),
        color: colors[Math.floor(this.rng() * colors.length) % colors.length],
        gravity, drag, additive, shape,
      }, level, reducedMotion);
    }
  }

  /** Explosion: sparks + smoke + shockwave ring. `scale` ~ enemy size. */
  explosion(x, y, { scale = 1, level = 0, reducedMotion = false } = {}) {
    this.#burst(x, y, {
      count: Math.round(26 * scale), speed: 260 * scale, life: 0.55, size: 3.2,
      colors: ['#fff7ed', '#fde68a', '#f59e0b', '#f97316', '#ef4444'],
      drag: 3.2, level, reducedMotion,
    });
    this.#burst(x, y, {
      count: Math.round(10 * scale), speed: 70 * scale, life: 1.1, size: 9,
      colors: ['rgba(90,90,100,0.5)', 'rgba(60,60,70,0.45)', 'rgba(120,120,130,0.4)'],
      gravity: -30, drag: 1.2, additive: false, shape: 'smoke', level, reducedMotion,
    });
    this.ring(x, y, { radius: 42 * scale, life: 0.45, level, reducedMotion });
  }

  ring(x, y, { radius = 40, life = 0.4, level = 0, reducedMotion = false } = {}) {
    this.#add({
      x, y, vx: 0, vy: 0, age: 0, life, size: radius,
      color: '#ffd166', additive: true, shape: 'ring', drag: 0, gravity: 0,
    }, level, reducedMotion);
  }

  /** Small hit sparks at a point (bullet impact). */
  sparks(x, y, { level = 0, reducedMotion = false } = {}) {
    this.#burst(x, y, {
      count: 6, speed: 180, life: 0.3, size: 2.2,
      colors: ['#ffffff', '#fde68a', '#f59e0b'], drag: 4, level, reducedMotion,
    });
  }

  /** Debris chunks that tumble away (enemy wreckage). */
  debris(x, y, { level = 0, reducedMotion = false } = {}) {
    this.#burst(x, y, {
      count: 8, speed: 130, life: 0.9, size: 4.5,
      colors: ['#78716c', '#a8a29e', '#44403c', '#f97316'],
      gravity: 140, drag: 0.8, additive: false, shape: 'chunk', level, reducedMotion,
    });
  }

  /** One engine-trail puff behind the jet (called per frame while flying). */
  trail(x, y, { level = 0, reducedMotion = false } = {}) {
    this.#add({
      x: x + randRange(this.rng, -2, 2), y,
      vx: randRange(this.rng, -12, 12), vy: randRange(this.rng, 60, 110),
      age: 0, life: randRange(this.rng, 0.25, 0.45), size: randRange(this.rng, 3, 6),
      color: this.rng() < 0.5 ? '#f59e0b' : '#38bdf8', additive: true, shape: 'dot', drag: 1, gravity: 0,
    }, level, reducedMotion);
  }

  /** Bright flash at the gun muzzle. */
  muzzle(x, y, { level = 0, reducedMotion = false } = {}) {
    this.#burst(x, y, {
      count: 4, speed: 120, life: 0.12, size: 3,
      colors: ['#ffffff', '#fde68a'], drag: 6, level, reducedMotion, angle: -Math.PI / 2, spread: 0.5,
    });
    this.#add({
      x, y, vx: 0, vy: 0, age: 0, life: 0.09, size: 14,
      color: '#ffd166', additive: true, shape: 'flash', drag: 0, gravity: 0,
    }, level, reducedMotion);
  }

  /** Radial burst when a power-up is picked up. */
  pickupBurst(x, y, color = '#22d3ee', { level = 0, reducedMotion = false } = {}) {
    this.#burst(x, y, {
      count: 18, speed: 170, life: 0.6, size: 3,
      colors: ['#ffffff', color, '#fde68a'], drag: 2.5, level, reducedMotion,
    });
    this.ring(x, y, { radius: 30, life: 0.35, level, reducedMotion });
  }

  /** Boss death: staggered multi-colour fireworks over ~1.2s. */
  fireworks(x, y, { level = 0, reducedMotion = false } = {}) {
    const palette = ['#f59e0b', '#22d3ee', '#a78bfa', '#f472b6', '#4ade80', '#facc15'];
    for (let i = 0; i < 5; i++) {
      this.#burst(
        x + randRange(this.rng, -50, 50), y + randRange(this.rng, -30, 30),
        {
          count: 16, speed: 220, life: 0.8, size: 3.4,
          colors: [palette[i % palette.length], '#ffffff', '#fde68a'],
          drag: 2.2, level, reducedMotion,
        });
    }
    this.ring(x, y, { radius: 90, life: 0.7, level, reducedMotion });
    this.explosion(x, y, { scale: 2.2, level, reducedMotion });
  }

  update(dt) {
    if (!dt || dt <= 0) return;
    const alive = [];
    for (const p of this.particles) {
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vy += (p.gravity || 0) * dt;
      const d = 1 - Math.min(0.9, (p.drag || 0) * dt);
      p.vx *= d; p.vy *= d;
      p.x += p.vx * dt; p.y += p.vy * dt;
      alive.push(p);
    }
    this.particles = alive;
  }

  draw(ctx) {
    if (!this.particles.length) return;
    // Smoke/debris first (normal blending), then additive light.
    for (const pass of [false, true]) {
      if (pass) ctx.globalCompositeOperation = 'lighter';
      for (const p of this.particles) {
        if (p.additive !== pass) continue;
        const t = 1 - p.age / p.life;
        if (p.shape === 'ring') {
          const r = p.size * (1 - t * 0.15) * (0.3 + 0.7 * (1 - t));
          ctx.globalAlpha = Math.min(1, t * 1.6);
          ctx.strokeStyle = p.color; ctx.lineWidth = 2.5 * t + 0.5;
          ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1, r), 0, TAU); ctx.stroke();
        } else if (p.shape === 'smoke') {
          ctx.globalAlpha = 0.55 * t;
          ctx.fillStyle = p.color;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.6 - t * 0.6), 0, TAU); ctx.fill();
        } else if (p.shape === 'chunk') {
          ctx.globalAlpha = Math.min(1, t * 2);
          ctx.fillStyle = p.color;
          const s = p.size * t + 1;
          ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s * 0.7);
        } else if (p.shape === 'flash') {
          ctx.globalAlpha = t;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - p.size); ctx.lineTo(p.x + p.size * 0.35, p.y); ctx.lineTo(p.x, p.y + p.size); ctx.lineTo(p.x - p.size * 0.35, p.y);
          ctx.closePath(); ctx.fill();
        } else {
          ctx.globalAlpha = Math.min(1, t * 1.8);
          ctx.fillStyle = p.color;
          ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.6, p.size * t), 0, TAU); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}
