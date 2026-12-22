/**
 * Parallax terrain: three scrolling layers at different rates, built from
 * factory tiles with seeded variation so the pattern never obviously
 * repeats. Far = transparent mountain silhouettes, mid = ground tiles
 * (grass/desert/water/crater), near = road/grass detail strip.
 *
 * Layers are tile *strips*: a sequence of tile names chosen by a seeded
 * RNG and cycled by scroll offset. Drawing is drawImage only.
 */
import { mulberry32, pick, randInt } from './pure.js';

export const PARALLAX_LAYERS = Object.freeze([
  // Perspective bands: distant peaks drift slowly in the top band, ground
  // fills the rest. Bands overlap so the transition is a ground edge, not a seam.
  Object.freeze({ name: 'far', rate: 0.22, tile: 'tile-mountain', tileH: 96, top: 0, bottom: 0.38, alpha: 0.9 }),
  Object.freeze({ name: 'mid', rate: 0.55, tile: 'tile-grass', tiles: ['tile-grass', 'tile-grass', 'tile-desert', 'tile-water', 'tile-crater'], tileH: 128, top: 0.30, bottom: 1, alpha: 1 }),
  Object.freeze({ name: 'near', rate: 1.0, tile: 'tile-road', tiles: ['tile-road', 'tile-grass', 'tile-crater'], tileH: 128, top: 0.62, bottom: 1, alpha: 1 }),
]);

export class Parallax {
  /** @param factory sprite factory; @param width/height logical playfield */
  constructor(factory, { width = 960, height = 720, seed = 4242 } = {}) {
    this.factory = factory;
    this.width = width; this.height = height;
    this.layers = PARALLAX_LAYERS.map((spec, i) => {
      const rng = mulberry32((seed ^ (0x9e3779b9 * (i + 1))) >>> 0);
      // Enough tiles to cover the playfield width at any scroll phase.
      const cols = Math.ceil(width / 128) + 2;
      const rows = Math.ceil(height / 128) + 2;
      const strip = [];
      for (let r = 0; r < rows; r++) {
        const row = [];
        for (let c = 0; c < cols; c++) {
          const base = spec.tiles ? pick(rng, spec.tiles) : spec.tile;
          row.push(randInt(rng, 0, 1) ? `${base}:alt` : base);
        }
        strip.push(row);
      }
      return { ...spec, strip, tileW: 128 };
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
      const bandTop = (layer.top ?? 0) * this.height;
      const bandBottom = (layer.bottom ?? 1) * this.height;
      const offset = ((scrollY * layer.rate) % layer.tileH + layer.tileH) % layer.tileH;
      const baseRow = Math.floor((scrollY * layer.rate) / layer.tileH);
      ctx.save();
      ctx.beginPath(); ctx.rect(0, bandTop, this.width, bandBottom - bandTop); ctx.clip();
      ctx.globalAlpha = layer.alpha;
      for (let row = -1; row * layer.tileH - offset < bandBottom; row++) {
        const y = row * layer.tileH - offset;
        const stripRow = layer.strip[(((baseRow + row) % layer.strip.length) + layer.strip.length) % layer.strip.length];
        for (let col = 0; col * layer.tileW < this.width; col++) {
          // Fall back to the base variant if a `:alt` tile was never built.
          const sprite = this.factory.get(stripRow[col]) || this.factory.get(stripRow[col].split(':')[0]);
          if (sprite) ctx.drawImage(sprite, col * layer.tileW, y);
        }
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
}
