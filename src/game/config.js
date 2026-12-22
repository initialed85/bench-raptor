/**
 * Placeholder pure-logic module for the scaffold.
 *
 * The core ticket replaces this with the real game state, rng, entities,
 * bullets, enemies, waves, collisions, power-ups and score. Until then this
 * only pins the shell's logical playfield size and tick rate, so the smoke
 * test has something pure to assert on. No DOM, Canvas, or audio imports.
 */
export const GAME_CONFIG = Object.freeze({
  title: 'RAPTOR',
  canvasWidth: 960,
  canvasHeight: 720,
  tickHz: 60,
});

export function isValidConfig(config) {
  return (
    config !== null &&
    typeof config === 'object' &&
    Number.isInteger(config.canvasWidth) &&
    config.canvasWidth > 0 &&
    Number.isInteger(config.canvasHeight) &&
    config.canvasHeight > 0 &&
    Number.isInteger(config.tickHz) &&
    config.tickHz > 0
  );
}
