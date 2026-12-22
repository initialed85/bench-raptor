/**
 * Parallax terrain: three layers at different scroll rates over one
 * continuous ground, built from factory tiles with seeded variation.
 *
 * Seamlessness rules (ticket 21):
 * - Ground tiles are drawn with wrapped detail, so a tile's top/bottom
 *   (and left/right) edges match its neighbour: scrolling modulo tileH
 *   never shows a cut at the wrap point.
 * - The far ridge is one row anchored at the horizon and drifts
 *   *horizontally* (modulo tileW) instead of stacking rows of peaks.
 *   Its skyline is periodic, so the drift wraps seamlessly.
 * - Mid and near bands overlap and blend: mid is opaque ground (grass /
 *   crater only — no biome blocks), near is a *transparent* detail
 *   overlay, and a horizon haze gradient dissolves the ground's top
 *   edge into the sky instead of hard-clipping it. No band is cut.
 * - Scroll is phase-locked per layer: the row offset and the strip-row
 *   index both derive from the same `travelled = scrollY * rate`, so
 *   offset and strip can never drift apart.
 */
import { mulberry32, pick, randInt } from './pure.js';

const TILE_W = 128;
// Horizon haze: ground fades into sky over this many px at the mid band's
// top edge, dissolving the far/mid transition instead of hard-cutting it.
const HAZE_PX = 72;

export const PARALLAX_LAYERS = Object.freeze([
  Object.freeze({ name: 'far', rate: 0.22, drift: 'x', tile: 'tile-mountain', tileH: 96, top: 0, bottom: 0.40, alpha: 0.9 }),
  Object.freeze({ name: 'mid', rate: 0.55, drift: 'y', tile: 'tile-grass', tileH: 128, top: 0.32, bottom: 1, alpha: 1 }),
  Object.freeze({ name: 'near', rate: 1.0, drift: 'y', tiles: ['tile-detail'], tileH: 128, top: 0.62, bottom: 1, alpha: 1 }),
]);

const mod = (n, m) => ((n % m) + m) % m;

export class Parallax {
  /** @param factory sprite factory; @param width/height logical playfield */
  constructor(factory, { width = 960, height = 720, seed = 4242 } = {}) {
    this.factory = factory;
    this.width = width; this.height = height;
    this.layers = PARALLAX_LAYERS.map((spec, i) => {
      const rng = mulberry32((seed ^ (0x9e3779b9 * (i + 1))) >>> 0);
      // Enough tiles to cover the playfield at any scroll phase.
      const cols = Math.ceil(width / TILE_W) + 2;
      const rows = spec.drift === 'x' ? 1 : Math.ceil(height / spec.tileH) + 2;
      const strip = [];
      for (let r = 0; r < rows; r++) {
        const row = [];
        for (let c = 0; c < cols; c++) {
          const base = spec.tiles ? pick(rng, spec.tiles) : spec.tile;
          row.push(randInt(rng, 0, 1) ? `${base}:alt` : base);
        }
        strip.push(row);
      }
      return { ...spec, strip, tileW: TILE_W };
    });
  }

  resize(width, height) {
    this.width = width; this.height = height;
  }

  draw(ctx, scrollY) {
    // Sky gradient base (far layer sits over it).
    const g = ctx.createLinearGradient(0, 0, 0, this.height);
    g.addColorStop(0, '#0a1226'); g.addColorStop(0.55, '#13223f'); g.addColorStop(1, '#1c2f4d');
    ctx.fillStyle = g; ctx.fillRect(0, 0, this.width, this.height);

    for (const layer of this.layers) {
      if (layer.drift === 'x') this.#drawAnchoredRow(ctx, layer, scrollY);
      else this.#drawScrolling(ctx, layer, scrollY);
    }
    ctx.globalAlpha = 1;
  }

  /** Far ridge: one row, bottom-anchored at the horizon, drifting sideways.
   *  Phase-locked like the vertical layers: the strip index derives from
   *  the same `travelled` as the pixel offset, so at the drift wrap the
   *  same tile continues at the same screen position instead of snapping. */
  #drawAnchoredRow(ctx, layer, scrollY) {
    const horizon = layer.bottom * this.height;
    const travelled = scrollY * layer.rate * 0.6;
    const offset = mod(travelled, layer.tileW);
    const baseCol = Math.floor(travelled / layer.tileW);
    const y = horizon - layer.tileH;
    ctx.save();
    ctx.globalAlpha = layer.alpha;
    for (let col = -1; col * layer.tileW - offset < this.width; col++) {
      const name = layer.strip[0][mod(baseCol + col, layer.strip[0].length)];
      const sprite = this.factory.get(name) || this.factory.get(name.split(':')[0]);
      if (sprite) ctx.drawImage(sprite, col * layer.tileW - offset, y);
    }
    ctx.restore();
  }

  /** Mid / near: vertical scroll, phase-locked modulo tileH. */
  #drawScrolling(ctx, layer, scrollY) {
    const bandTop = layer.top * this.height;
    const bandBottom = layer.bottom * this.height;
    const travelled = scrollY * layer.rate;
    const offset = mod(travelled, layer.tileH);
    const baseRow = Math.floor(travelled / layer.tileH);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, bandTop, this.width, bandBottom - bandTop); ctx.clip();
    ctx.globalAlpha = layer.alpha;
    for (let row = -1; row * layer.tileH - offset < bandBottom; row++) {
      const y = row * layer.tileH - offset;
      const stripRow = layer.strip[mod(baseRow + row, layer.strip.length)];
      for (let col = 0; col * layer.tileW < this.width; col++) {
        // Fall back to the base variant if a `:alt` tile was never built.
        const sprite = this.factory.get(stripRow[col]) || this.factory.get(stripRow[col].split(':')[0]);
        if (sprite) ctx.drawImage(sprite, col * layer.tileW, y);
      }
    }
    ctx.restore();
    if (layer.name === 'mid') this.#haze(ctx, bandTop);
  }

  /** Dissolve the ground's top edge into the sky over HAZE_PX. */
  #haze(ctx, bandTop) {
    const h = Math.min(HAZE_PX, this.height - bandTop);
    const g = ctx.createLinearGradient(0, bandTop, 0, bandTop + h);
    g.addColorStop(0, 'rgba(19,34,63,0.55)');
    g.addColorStop(1, 'rgba(19,34,63,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, bandTop, this.width, h);
  }
}
