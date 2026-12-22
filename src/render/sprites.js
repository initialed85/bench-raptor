/**
 * Procedural sprite factory: every sprite in the game is drawn once to an
 * offscreen canvas here — no PNG/asset files anywhere in the repo. Tint
 * variants are pre-rendered per palette; flipped copies (weavers) are
 * pre-rendered too, so the hot draw path is a single drawImage.
 *
 * Browser-only (document.createElement('canvas')). The catalogue of what to
 * draw lives in pure.js so node tests can assert it without a DOM.
 */
import { SPRITE_CATALOGUE, mulberry32, randRange, pick } from './pure.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function ctxOf(canvas) { return canvas.getContext('2d'); }

function poly(ctx, pts, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
}

function circle(ctx, x, y, r, fill, stroke) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
}

function linear(ctx, x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [pos, color] of stops) g.addColorStop(pos, color);
  return g;
}

const OUTLINE = 'rgba(4,8,16,0.65)';

/* ------------------------------ units ---------------------------------- */

function drawPlayer(ctx, w, h, variant) {
  const cx = w / 2;
  // Swept wings + tail fins.
  poly(ctx, [[cx - 6, h * 0.42], [8, h * 0.86], [cx - 8, h * 0.86], [cx - 10, h * 0.62]], '#3d6ea8', OUTLINE);
  poly(ctx, [[cx + 6, h * 0.42], [w - 8, h * 0.86], [cx + 8, h * 0.86], [cx + 10, h * 0.62]], '#3d6ea8', OUTLINE);
  poly(ctx, [[cx - 5, h * 0.78], [cx - 12, h - 4], [cx - 4, h - 4]], '#2c5282', OUTLINE);
  poly(ctx, [[cx + 5, h * 0.78], [cx + 12, h - 4], [cx + 4, h - 4]], '#2c5282', OUTLINE);
  // Fuselage.
  poly(ctx, [[cx, 4], [cx + 9, h * 0.34], [cx + 7, h * 0.82], [cx, h - 5], [cx - 7, h * 0.82], [cx - 9, h * 0.34]],
    linear(ctx, cx - 9, 0, cx + 9, 0, [[0, '#7fb2e8'], [0.5, '#dbeafe'], [1, '#5b93d6']]), OUTLINE);
  // Canopy.
  poly(ctx, [[cx, h * 0.12], [cx + 5, h * 0.3], [cx - 5, h * 0.3]], linear(ctx, cx, h * 0.1, cx, h * 0.32, [[0, '#bff3ff'], [1, '#1d7fa3']]), OUTLINE);
  // Panel line + nose tip.
  ctx.strokeStyle = 'rgba(10,20,40,0.5)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx - 7, h * 0.55); ctx.lineTo(cx + 7, h * 0.55); ctx.stroke();
  circle(ctx, cx, 5, 2.2, '#ffe9a8', OUTLINE);
  // Engine glows.
  circle(ctx, cx - 4.5, h - 7, 2.6, '#ffb347', null);
  circle(ctx, cx + 4.5, h - 7, 2.6, '#ffb347', null);
  if (variant === 'shield') {
    ctx.strokeStyle = 'rgba(66,232,255,0.9)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(cx, h / 2, Math.min(w, h) * 0.48, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(66,232,255,0.35)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(cx, h / 2, Math.min(w, h) * 0.48, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawDrone(ctx, w, h, variant) {
  const cx = w / 2, cy = h / 2;
  const main = variant === 'orange' ? '#f97316' : '#ef4444';
  const dark = variant === 'orange' ? '#9a3412' : '#991b1b';
  poly(ctx, [[cx, 4], [cx + 12, cy - 4], [cx + 9, h - 6], [cx, h - 4], [cx - 9, h - 6], [cx - 12, cy - 4]],
    linear(ctx, cx - 12, 0, cx + 12, 0, [[0, dark], [0.5, main], [1, dark]]), OUTLINE);
  circle(ctx, cx, cy - 4, 6, '#fecaca', OUTLINE);
  circle(ctx, cx, cy - 4, 3, '#7f1d1d', null);
  // Rotor pods.
  circle(ctx, cx - 15, cy + 6, 4, main, OUTLINE);
  circle(ctx, cx + 15, cy + 6, 4, main, OUTLINE);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx - 19, cy + 6); ctx.lineTo(cx - 11, cy + 6); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + 11, cy + 6); ctx.lineTo(cx + 19, cy + 6); ctx.stroke();
}

function drawWeaver(ctx, w, h, variant) {
  const cx = w / 2, cy = h / 2;
  const main = variant === 'violet' ? '#a78bfa' : '#22d3ee';
  const dark = variant === 'violet' ? '#5b21b6' : '#155e75';
  // Asymmetric swept wings — flipped copies are pre-rendered for the sine path.
  poly(ctx, [[cx, 6], [cx + 16, cy - 8], [w - 4, cy + 8], [cx + 12, cy + 10]], main, OUTLINE);
  poly(ctx, [[cx, 6], [cx - 16, cy - 8], [4, cy + 8], [cx - 12, cy + 10]], main, OUTLINE);
  poly(ctx, [[cx - 7, cy + 6], [cx, h - 4], [cx + 7, cy + 6]], dark, OUTLINE);
  poly(ctx, [[cx - 4, 6], [cx + 4, 6], [cx + 3, cy + 12], [cx - 3, cy + 12]], '#e0f2fe', OUTLINE);
  circle(ctx, cx, cy, 4.5, '#ffffff', OUTLINE);
  circle(ctx, cx, cy, 2, main, null);
}

function drawGunship(ctx, w, h, variant) {
  const cx = w / 2, cy = h / 2;
  const main = variant === 'amber' ? '#f59e0b' : '#22c55e';
  const dark = variant === 'amber' ? '#92400e' : '#14532d';
  poly(ctx, [[cx - 10, 8], [cx + 10, 8], [cx + 14, cy + 6], [cx + 10, h - 8], [cx - 10, h - 8], [cx - 14, cy + 6]],
    linear(ctx, cx - 14, 0, cx + 14, 0, [[0, dark], [0.5, main], [1, dark]]), OUTLINE);
  // Twin forward cannons.
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(cx - 13, 2, 5, 16); ctx.fillRect(cx + 8, 2, 5, 16);
  ctx.fillStyle = '#fbbf24'; ctx.fillRect(cx - 12, 2, 3, 4); ctx.fillRect(cx + 9, 2, 3, 4);
  // Side pods + eye.
  circle(ctx, cx - 20, cy + 8, 6, dark, OUTLINE);
  circle(ctx, cx + 20, cy + 8, 6, dark, OUTLINE);
  circle(ctx, cx, cy - 4, 6, '#fef08a', OUTLINE);
  circle(ctx, cx, cy - 4, 3, '#111827', null);
}

function drawTank(ctx, w, h, variant) {
  const cx = w / 2, cy = h / 2;
  const main = variant === 'rust' ? '#b45309' : '#64748b';
  const dark = variant === 'rust' ? '#78350f' : '#334155';
  // Treads.
  ctx.fillStyle = dark;
  ctx.fillRect(6, cy - 12, 10, 26); ctx.fillRect(w - 16, cy - 12, 10, 26);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  for (let y = cy - 10; y < cy + 12; y += 6) { ctx.fillRect(7, y, 8, 2); ctx.fillRect(w - 15, y, 8, 2); }
  // Armoured hull.
  poly(ctx, [[cx, 6], [cx + 20, cy - 8], [cx + 22, cy + 14], [cx, h - 6], [cx - 22, cy + 14], [cx - 20, cy - 8]],
    linear(ctx, cx - 22, 0, cx + 22, 0, [[0, dark], [0.5, main], [1, dark]]), OUTLINE);
  circle(ctx, cx, cy, 11, dark, OUTLINE);
  circle(ctx, cx, cy, 6.5, main, OUTLINE);
  circle(ctx, cx, cy, 3, '#fde68a', OUTLINE);
  // Top gun barrel.
  ctx.fillStyle = '#1f2937'; ctx.fillRect(cx - 2.5, 2, 5, 18);
}

function drawBoss(ctx, w, h) {
  const cx = w / 2, cy = h / 2;
  // Wings.
  poly(ctx, [[cx - 20, cy - 14], [10, cy - 26], [8, cy + 20], [cx - 22, cy + 22]], '#7c3aed', OUTLINE);
  poly(ctx, [[cx + 20, cy - 14], [w - 10, cy - 26], [w - 8, cy + 20], [cx + 22, cy + 22]], '#7c3aed', OUTLINE);
  // Hull.
  poly(ctx, [[cx, 8], [cx + 34, cy - 16], [cx + 38, cy + 22], [cx, h - 10], [cx - 38, cy + 22], [cx - 34, cy - 16]],
    linear(ctx, cx - 38, 0, cx + 38, 0, [[0, '#4c1d95'], [0.5, '#c4b5fd'], [1, '#4c1d95']]), OUTLINE);
  // Turrets.
  for (const [tx, ty] of [[cx - 46, cy - 8], [cx + 46, cy - 8], [cx - 30, cy + 26], [cx + 30, cy + 26]]) {
    circle(ctx, tx, ty, 12, '#312e81', OUTLINE);
    circle(ctx, tx, ty, 6, '#818cf8', OUTLINE);
    ctx.fillStyle = '#111827'; ctx.fillRect(tx - 2.5, ty - 16, 5, 12);
  }
  // Glowing core.
  circle(ctx, cx, cy, 16, '#fde68a', OUTLINE);
  circle(ctx, cx, cy, 9, '#f59e0b', null);
  circle(ctx, cx, cy, 4.5, '#fff7ed', null);
  // Nose cannons.
  ctx.fillStyle = '#111827';
  ctx.fillRect(cx - 12, 2, 6, 18); ctx.fillRect(cx + 6, 2, 6, 18);
}

/* ------------------------------ projectiles / hazards ------------------- */

function drawBullet(ctx, w, h) {
  const g = linear(ctx, 0, 0, 0, h, [[0, '#ffffff'], [0.35, '#a5f3fc'], [1, '#0ea5e9']]);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(w / 2, 1); ctx.lineTo(w - 1.5, h * 0.45); ctx.lineTo(w / 2, h - 1); ctx.lineTo(1.5, h * 0.45);
  ctx.closePath(); ctx.fill();
}

function drawEnemyBullet(ctx, w, h) {
  const cx = w / 2, cy = h / 2;
  const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, cx);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.4, '#fda4af'); g.addColorStop(1, '#e11d48');
  circle(ctx, cx, cy, cx - 1, g, OUTLINE);
}

function drawHazard(ctx, w, h, variant) {
  const cx = w / 2, cy = h / 2;
  if (variant === 'crystal') {
    for (const [x, hh, lean] of [[cx - 14, 26, -4], [cx, 38, 0], [cx + 14, 26, 4]]) {
      poly(ctx, [[x - 7, cy + 16], [x + lean, cy - hh], [x + 7, cy + 16]],
        linear(ctx, x - 7, 0, x + 7, 0, [[0, '#7c3aed'], [0.5, '#d8b4fe'], [1, '#7c3aed']]), OUTLINE);
    }
    return;
  }
  // Jagged rock.
  poly(ctx, [[cx - 24, cy + 16], [cx - 18, cy - 14], [cx - 4, cy - 20], [cx + 10, cy - 12], [cx + 22, cy - 6], [cx + 24, cy + 12], [cx + 10, cy + 18], [cx - 8, cy + 18]],
    linear(ctx, cx - 24, 0, cx + 24, 0, [[0, '#78716c'], [0.5, '#d6d3d1'], [1, '#57534e']]), OUTLINE);
  circle(ctx, cx - 6, cy - 4, 3, '#a8a29e', null);
  circle(ctx, cx + 9, cy + 6, 2.5, '#78716c', null);
}

/* ------------------------------ power-ups ------------------------------- */

const POWERUP_STYLE = {
  spread: { bg: '#0ea5e9', ring: '#bae6fd', draw(ctx, cx, cy) {
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4;
    for (const dx of [-7, 0, 7]) { ctx.beginPath(); ctx.moveTo(cx + dx * 0.4, cy + 7); ctx.lineTo(cx + dx, cy - 7); ctx.stroke(); }
  } },
  rapid: { bg: '#f59e0b', ring: '#fde68a', draw(ctx, cx, cy) {
    poly(ctx, [[cx + 2, cy - 9], [cx - 5, cy + 2], [cx - 1, cy + 2], [cx - 3, cy + 9], [cx + 5, cy - 2], [cx + 1, cy - 2]], '#ffffff', null);
  } },
  shield: { bg: '#22c55e', ring: '#bbf7d0', draw(ctx, cx, cy) {
    poly(ctx, [[cx - 8, cy - 8], [cx + 8, cy - 8], [cx + 8, cy + 2], [cx, cy + 10], [cx - 8, cy + 2]], '#ffffff', OUTLINE);
  } },
  bomb: { bg: '#ef4444', ring: '#fecaca', draw(ctx, cx, cy) {
    circle(ctx, cx, cy + 2, 8, '#1f2937', OUTLINE);
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx + 4, cy - 5); ctx.quadraticCurveTo(cx + 9, cy - 11, cx + 6, cy - 12); ctx.stroke();
    circle(ctx, cx + 6, cy - 12, 2, '#fbbf24', null);
  } },
};

function drawPowerup(ctx, w, h, variant) {
  const cx = w / 2, cy = h / 2;
  const style = POWERUP_STYLE[variant] || POWERUP_STYLE.spread;
  circle(ctx, cx, cy, 15, style.bg, style.ring);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(cx, cy, 12, 0, Math.PI * 2); ctx.stroke();
  style.draw(ctx, cx, cy);
}

/* ------------------------------ terrain --------------------------------- */

/**
 * Draw `fn(x, y)` at every wrapped copy of a feature centred at (x, y)
 * that can intersect a w×h tile. Features near an edge are redrawn on
 * the opposite edge so the tile tiles seamlessly in both axes.
 */
function wrapDraw(ctx, w, h, x, y, margin, fn) {
  const xs = [0];
  if (x - margin < 0) xs.push(w);
  if (x + margin > w) xs.push(-w);
  const ys = [0];
  if (y - margin < 0) ys.push(h);
  if (y + margin > h) ys.push(-h);
  for (const dx of xs) for (const dy of ys) {
    ctx.save(); ctx.translate(dx, dy); fn(x, y); ctx.restore();
  }
}

function speckle(ctx, rng, w, h, count, colors, rMin, rMax) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = pick(rng, colors);
    ctx.globalAlpha = randRange(rng, 0.25, 0.7);
    const x = randRange(rng, 0, w), y = randRange(rng, 0, h), r = randRange(rng, rMin, rMax);
    wrapDraw(ctx, w, h, x, y, r, () => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); });
  }
  ctx.globalAlpha = 1;
}

function tuft(ctx, x, y) {
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 2, y - 5); ctx.moveTo(x, y); ctx.lineTo(x + 2, y - 5); ctx.stroke();
}

function drawTerrain(ctx, w, h, variant, rng) {
  const kind = variant; // 'grass' | 'desert' | 'water' | 'road' | 'crater' | 'mountain'
  if (kind === 'mountain') {
    ctx.clearRect(0, 0, w, h); // transparent: far parallax layer over the sky/ground
    // Periodic skyline: knots at x=0, w/3, 2w/3, w. The edge knot is a
    // constant shared by every mountain tile, so adjacent tiles (whatever
    // variant the strip picked) meet at the same height with no step.
    // Only the inner knots vary with the seed.
    const knots = [0.55, randRange(rng, 0.12, 0.45), randRange(rng, 0.3, 0.65)];
    const skyline = (x) => {
      const seg = x / (w / 3), i = Math.min(2, Math.floor(seg)), t = seg - i;
      return (knots[i] + (knots[(i + 1) % 3] - knots[i]) * t) * h;
    };
    const pts = [[0, h]];
    for (let x = 0; x <= w; x += 8) pts.push([x, skyline(x)]);
    pts.push([w, h]);
    poly(ctx, pts, linear(ctx, 0, 0, w, 0, [[0, '#475569'], [0.5, '#94a3b8'], [1, '#334155']]), OUTLINE);
    // Snowcap on the highest knot; draw at both edges when it is knot[0].
    const top = knots.indexOf(Math.max(...knots));
    const capX = top === 0 ? [0, w] : [top * w / 3];
    for (const cx of capX) {
      const cy = knots[top] * h, r = Math.min(w / 6, 16);
      poly(ctx, [[cx - r * 0.5, cy + r * 0.7], [cx, cy], [cx + r * 0.5, cy + r * 0.7]], '#e2e8f0', null);
    }
    return;
  }
  if (kind === 'detail') {
    // Transparent near-layer overlay: wrapped speckles/tufts, centre dashes
    // (period 32 divides 128, so dashes continue across wraps) and a
    // contained crater ring. No opaque fill, so it blends over the ground
    // instead of cutting a hard band.
    ctx.clearRect(0, 0, w, h);
    speckle(ctx, rng, w, h, 50, ['#65a30d', '#3f6212', '#a3a380'], 1, 3);
    ctx.strokeStyle = 'rgba(22,101,52,0.7)'; ctx.lineWidth = 1.2;
    for (let i = 0; i < 12; i++) {
      const x = randRange(rng, 4, w - 4), y = randRange(rng, 4, h - 4);
      wrapDraw(ctx, w, h, x, y, 6, (tx, ty) => tuft(ctx, tx, ty));
    }
    ctx.fillStyle = '#fbbf24';
    for (let y = 0; y < h; y += 32) ctx.fillRect(w / 2 - 2, y, 4, 12);
    // Seeded crater disc (contained, so it never crosses a tile edge).
    if (rng() < 0.5) {
      const g = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, 34);
      g.addColorStop(0, 'rgba(12,10,9,0.85)'); g.addColorStop(0.7, 'rgba(41,37,36,0.55)'); g.addColorStop(1, 'rgba(87,83,78,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(w / 2, h / 2, 34, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(214,211,209,0.55)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(w / 2, h / 2, 30, 0, Math.PI * 2); ctx.stroke();
    return;
  }
  const bases = {
    grass: ['#3f6212', '#4d7c0f', '#65a30d'],
    desert: ['#b45309', '#d97706', '#f59e0b'],
    water: ['#075985', '#0369a1', '#0ea5e9'],
    road: ['#292524', '#44403c', '#57534e'],
    crater: ['#57534e', '#78716c', '#44403c'],
  };
  ctx.fillStyle = bases[kind][0]; ctx.fillRect(0, 0, w, h);
  if (kind === 'grass') {
    speckle(ctx, rng, w, h, 90, bases.grass, 1, 3.5);
    ctx.strokeStyle = 'rgba(22,101,52,0.7)'; ctx.lineWidth = 1.2;
    for (let i = 0; i < 14; i++) {
      const x = randRange(rng, 4, w - 4), y = randRange(rng, 4, h - 4);
      wrapDraw(ctx, w, h, x, y, 6, (tx, ty) => tuft(ctx, tx, ty));
    }
  } else if (kind === 'desert') {
    speckle(ctx, rng, w, h, 60, bases.desert, 1.5, 4);
    ctx.strokeStyle = 'rgba(146,64,14,0.5)'; ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const x = randRange(rng, 10, w - 10), y = randRange(rng, 10, h - 10), r = randRange(rng, 8, 22);
      wrapDraw(ctx, w, h, x, y, r, () => { ctx.beginPath(); ctx.arc(x, y, r, 0.3, 2.4); ctx.stroke(); });
    }
  } else if (kind === 'water') {
    speckle(ctx, rng, w, h, 40, bases.water, 2, 5);
    ctx.strokeStyle = 'rgba(186,230,253,0.55)'; ctx.lineWidth = 1.5;
    for (let i = 0; i < 8; i++) {
      const x = randRange(rng, 6, w - 20), y = randRange(rng, 6, h - 6);
      wrapDraw(ctx, w, h, x, y, 16, () => {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 8, y - 3, x + 16, y); ctx.stroke();
      });
    }
  } else if (kind === 'road') {
    // No edge bands (they drew a hard line every tile) and a dash period
    // of 32 that divides the 128 tile height, so dashes continue across
    // tile wraps instead of restarting.
    ctx.fillStyle = '#3f3a36'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fbbf24';
    for (let y = 0; y < h; y += 32) ctx.fillRect(w / 2 - 2, y, 4, 12);
    speckle(ctx, rng, w, h, 24, ['#57534e', '#78716c'], 1, 2);
  } else if (kind === 'crater') {
    speckle(ctx, rng, w, h, 70, bases.crater, 1, 3.5);
    const cx = w / 2, cy = h / 2;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 46);
    g.addColorStop(0, '#0c0a09'); g.addColorStop(0.7, '#292524'); g.addColorStop(1, 'rgba(87,83,78,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 46, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(214,211,209,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, 30, 0, Math.PI * 2); ctx.stroke();
  }
}

/* ------------------------------ glow ------------------------------------ */

const GLOW_COLORS = {
  orange: ['#ffffff', '#fde68a', '#f59e0b', 'rgba(245,158,11,0)'],
  cyan: ['#ffffff', '#a5f3fc', '#06b6d4', 'rgba(6,182,212,0)'],
  red: ['#ffffff', '#fca5a5', '#dc2626', 'rgba(220,38,38,0)'],
  green: ['#ffffff', '#bbf7d0', '#22c55e', 'rgba(34,197,94,0)'],
  white: ['#ffffff', '#ffffff', '#e2e8f0', 'rgba(226,232,240,0)'],
  violet: ['#ffffff', '#d8b4fe', '#9333ea', 'rgba(147,51,234,0)'],
};

function drawGlow(ctx, w, h, variant) {
  const stops = GLOW_COLORS[variant] || GLOW_COLORS.orange;
  const g = ctx.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
  g.addColorStop(0, stops[0]); g.addColorStop(0.35, stops[1]); g.addColorStop(0.7, stops[2]); g.addColorStop(1, stops[3]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}

/* ------------------------------ factory --------------------------------- */

const DRAWERS = {
  player: drawPlayer,
  drone: drawDrone,
  weaver: drawWeaver,
  gunship: drawGunship,
  tank: drawTank,
  boss: drawBoss,
  bullet: drawBullet,
  enemyBullet: drawEnemyBullet,
  hazard: drawHazard,
  powerup: drawPowerup,
  terrain: drawTerrain,
  glow: drawGlow,
};

/** Stable hash so a tile's seeded detail depends on its name, not call order. */
function seedFor(name, variant) {
  let h = 2166136261;
  const s = `${name}:${variant}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) + 1;
}

export function flipCanvas(source) {
  const c = makeCanvas(source.width, source.height);
  const ctx = ctxOf(c);
  ctx.translate(source.width, 0); ctx.scale(-1, 1);
  ctx.drawImage(source, 0, 0);
  return c;
}

/** White silhouette of a sprite, for hit-flash. Cached per source canvas. */
export function whiteVariant(source) {
  const c = makeCanvas(source.width, source.height);
  const ctx = ctxOf(c);
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/**
 * Build the whole sprite set. Returns a Map: `name` (first variant),
 * `name:variant` for every variant, plus `name:variant:flip` for enemy
 * kinds. Also returns `white(sprite)` lookup lazily via `factory.white(name)`.
 */
export function buildSpriteFactory(seed = 1337) {
  const sprites = new Map();
  const whiteCache = new Map();

  for (const spec of SPRITE_CATALOGUE) {
    const baseName = spec.name.startsWith('powerup-') ? 'powerup' : spec.name;
    const terrainKind = spec.name.replace(/^tile-/, '');
    for (const variant of spec.variants) {
      const canvas = makeCanvas(spec.w, spec.h);
      const ctx = ctxOf(canvas);
      const rng = mulberry32((seed ^ seedFor(spec.name, variant)) >>> 0);
      if (spec.kind === 'terrain') drawTerrain(ctx, spec.w, spec.h, terrainKind, rng);
      // Icon type comes from the catalogue name (powerup-spread, ...), not
      // the variant — every power-up declares variants: ['default'], so
      // keying on `variant` would render all four icons as `spread`.
      else if (spec.kind === 'powerup') drawPowerup(ctx, spec.w, spec.h, spec.name.replace('powerup-', ''));
      else DRAWERS[spec.kind] ? DRAWERS[spec.kind](ctx, spec.w, spec.h, variant) : DRAWERS[baseName](ctx, spec.w, spec.h, variant);
      sprites.set(`${spec.name}:${variant}`, canvas);
      if (!sprites.has(spec.name)) sprites.set(spec.name, canvas);
      if (spec.kind === 'enemy' || spec.kind === 'boss') {
        sprites.set(`${spec.name}:${variant}:flip`, flipCanvas(canvas));
      }
    }
  }

  const factory = {
    sprites,
    get(name) { return sprites.get(name); },
    has(name) { return sprites.has(name); },
    /** White-silhouette variant of a sprite, generated once and cached. */
    white(name) {
      const src = sprites.get(name);
      if (!src) return undefined;
      if (!whiteCache.has(name)) whiteCache.set(name, whiteVariant(src));
      return whiteCache.get(name);
    },
    /** All names in the catalogue, in declaration order. */
    names() { return [...new Set(sprites.keys().map((k) => k.split(':')[0]))]; },
    /** Count of pre-rendered canvases (variants + flips). */
    count() { return sprites.size; },
  };
  return factory;
}
