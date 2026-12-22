/**
 * Input router: normalises keyboard, mouse and touch into the core's input
 * shape ({left, right, up, down, fire, useBomb}) plus a drained-once action
 * queue ('toggle-pause' | 'confirm' | 'restart' | 'mute').
 *
 * Pure and DOM-free: `dom.js` feeds it events, `main.js` polls it once per
 * rendered frame. Held state (keys / pointer / joystick) persists until
 * released, so a snapshot reflects the current frame; edge triggers
 * (bomb, pause, restart, mute) are consumed by the next `poll()`, giving
 * one-frame latency and no double-fire when a fixed-step frame runs
 * several core steps.
 *
 * Forward-fire only: there is no aim input. Fire is Space, a held mouse
 * button, or the touch fire button.
 */
export const KEY_BINDINGS = Object.freeze({
  left: Object.freeze(['ArrowLeft', 'KeyA']),
  right: Object.freeze(['ArrowRight', 'KeyD']),
  up: Object.freeze(['ArrowUp', 'KeyW']),
  down: Object.freeze(['ArrowDown', 'KeyS']),
  fire: Object.freeze(['Space']),
});

export const GAME_KEYS = new Set([
  ...Object.values(KEY_BINDINGS).flat(),
  'KeyP', 'Escape', 'KeyM', 'Enter', 'KeyR', 'KeyB',
]);

/** Joystick axis dead-zone: |component| below this reads as centred. */
export const JOYSTICK_DEAD_ZONE = 0.35;

export function createInput() {
  const pressed = new Set(); // KeyboardEvent.code values currently down
  let pointerFire = false;
  let touchFire = false;
  let touchVector = { x: 0, y: 0 }; // normalised -1..1, from the joystick
  let bombQueued = false;
  const actions = [];

  function pushAction(action) {
    if (!actions.includes(action)) actions.push(action);
  }

  return {
    /** Feed a key press. `repeat` (held-key auto-repeat) never re-queues edges. */
    keyDown(code, { repeat = false } = {}) {
      if (!repeat && !pressed.has(code)) {
        if (code === 'KeyP' || code === 'Escape') pushAction('toggle-pause');
        else if (code === 'KeyM') pushAction('mute');
        else if (code === 'Enter' || code === 'Space') pushAction('confirm');
        else if (code === 'KeyR') pushAction('restart');
        else if (code === 'KeyB') bombQueued = true;
      }
      pressed.add(code);
    },

    keyUp(code) {
      pressed.delete(code);
    },

    /** Clear every held source (window blur / pointer cancel). */
    releaseAll() {
      pressed.clear();
      pointerFire = false;
      touchFire = false;
      touchVector = { x: 0, y: 0 };
    },

    setPointerFire(active) { pointerFire = Boolean(active); },
    setTouchFire(active) { touchFire = Boolean(active); },

    /** Joystick deflection, clamped to -1..1 per axis. */
    setTouchVector(x, y) {
      touchVector = {
        x: Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0,
        y: Number.isFinite(y) ? Math.max(-1, Math.min(1, y)) : 0,
      };
    },

    /** Current held-state snapshot, without consuming edge triggers. */
    snapshot() {
      const held = (codes) => codes.some((c) => pressed.has(c));
      const dz = JOYSTICK_DEAD_ZONE;
      return {
        left: held(KEY_BINDINGS.left) || touchVector.x < -dz,
        right: held(KEY_BINDINGS.right) || touchVector.x > dz,
        up: held(KEY_BINDINGS.up) || touchVector.y < -dz,
        down: held(KEY_BINDINGS.down) || touchVector.y > dz,
        fire: held(KEY_BINDINGS.fire) || pointerFire || touchFire,
        useBomb: false,
      };
    },

    /**
     * Frame snapshot: the held state plus any queued edge triggers, then
     * drain them. Call once per rAF; reuse the result for every fixed
     * step in that frame so a bomb/pause fires exactly once.
     */
    poll() {
      const input = this.snapshot();
      input.useBomb = bombQueued;
      bombQueued = false;
      return { input, actions: actions.splice(0, actions.length) };
    },
  };
}
