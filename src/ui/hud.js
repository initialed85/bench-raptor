/**
 * DOM HUD: a pure view-model over core state plus a thin DOM writer.
 * Timers show whole seconds remaining (ceil) and hide at zero; shield and
 * bomb stock are plain indicators. No game rules here.
 */
export function hudView(state, hiScore = 0) {
  return {
    score: Math.max(0, Math.trunc(state?.score) || 0),
    hiScore: Math.max(0, Math.trunc(hiScore) || 0),
    lives: Math.max(0, Math.trunc(state?.lives) ?? 3),
    wave: Math.max(1, Math.trunc(state?.wave) || 1),
    spread: Math.ceil(Math.max(0, state?.spreadTimer) || 0),
    rapid: Math.ceil(Math.max(0, state?.rapidTimer) || 0),
    shield: Boolean(state?.shield),
    bombs: Math.max(0, Math.trunc(state?.bombs) || 0),
    combo: Math.max(0, Math.trunc(state?.comboCount) || 0),
  };
}

function setText(el, text) {
  if (el && el.textContent !== String(text)) el.textContent = String(text);
}

/** Render `view` into the elements found by `byId` (a Map or function). */
export function renderHud(byId, view) {
  const el = (id) => (typeof byId === 'function' ? byId(id) : byId.get(id));
  setText(el('hud-score'), view.score);
  setText(el('hud-hiscore'), view.hiScore);
  setText(el('hud-lives'), view.lives);
  setText(el('hud-wave'), view.wave);
  setText(el('hud-bombs'), view.bombs);

  const timers = el('hud-timers');
  if (timers) {
    const parts = [];
    if (view.spread > 0) parts.push(`SPREAD ${view.spread}s`);
    if (view.rapid > 0) parts.push(`RAPID ${view.rapid}s`);
    if (view.shield) parts.push('SHIELD');
    if (view.combo > 1) parts.push(`COMBO ×${view.combo}`);
    const text = parts.join('  ·  ');
    if (timers.textContent !== text) timers.textContent = text;
    timers.hidden = parts.length === 0;
  }
  const shield = el('hud-shield');
  if (shield) shield.hidden = !view.shield;
}

/** Wire renderHud to document.getElementById; returns an update(state, hi) fn. */
export function createHud(doc = typeof document !== 'undefined' ? document : null) {
  const byId = (id) => doc?.getElementById(id) ?? null;
  return (state, hiScore) => renderHud(byId, hudView(state, hiScore));
}
