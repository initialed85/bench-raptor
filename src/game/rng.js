/**
 * Seeded deterministic RNG (mulberry32). All randomness in the core flows
 * through an instance of this, held on the game state as `state.rng`, so a
 * given seed always reproduces the same spawn sequence.
 */

export function createRng(seed) {
  let a = (seed >>> 0) || 1;
  const rng = {
    next() {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    /** Uniform float in [min, max). */
    range(min, max) {
      return min + (max - min) * rng.next();
    },
    /** Uniform integer in [min, max] inclusive. */
    int(min, max) {
      return Math.floor(rng.range(min, max + 1));
    },
    /** Uniform element of a non-empty array. */
    pick(items) {
      return items[Math.floor(rng.next() * items.length)];
    },
    /** True with probability p (0..1). */
    chance(p) {
      return rng.next() < p;
    },
    /** Weighted pick: [[value, weight], ...] -> value. Zero total weight -> first value. */
    weighted(entries) {
      let total = 0;
      for (const [, weight] of entries) total += weight;
      if (total <= 0) return entries[0][0];
      let roll = rng.next() * total;
      for (const [value, weight] of entries) {
        roll -= weight;
        if (roll < 0) return value;
      }
      return entries[entries.length - 1][0];
    },
  };
  return rng;
}
