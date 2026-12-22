/**
 * Score and combo. Kills grow the combo; the multiplier steps up every
 * COMBO.step kills and decays back to x1 when the combo grace lapses.
 * Any hit on the player resets the combo (see state.damagePlayer).
 */
import { COMBO, EXTRA_LIFE, PLAYER } from './config.js';

export function comboMultiplier(state) {
  return Math.min(COMBO.maxMultiplier, 1 + Math.floor(state.comboCount / COMBO.step));
}

export function resetCombo(state) {
  state.comboCount = 0;
  state.comboTimer = 0;
}

/** Award a kill: grows the combo and scores base * current multiplier. */
export function addKillScore(state, baseScore) {
  state.comboCount += 1;
  state.comboTimer = COMBO.grace;
  const gained = baseScore * comboMultiplier(state);
  state.score += gained;
  awardExtraLife(state);
  return gained;
}

/** Flat bonus, e.g. power-up pickup. */
export function addFlatScore(state, amount) {
  state.score += amount;
  awardExtraLife(state);
  return amount;
}

/** Grant a life at each EXTRA_LIFE milestone, capped at PLAYER.maxLives. */
export function awardExtraLife(state) {
  while (state.score >= state.nextExtraLife) {
    if (state.lives < PLAYER.maxLives) state.lives += 1;
    state.nextExtraLife += EXTRA_LIFE.every;
  }
}

/** Decay the combo grace period; lapsing resets the combo to zero. */
export function updateCombo(state, dt) {
  if (state.comboCount > 0 && state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) resetCombo(state);
  }
}
