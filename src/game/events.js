/**
 * Shell-facing event queue. Pure data: the core pushes small event objects
 * onto `state.events` at the moment something audible/visual happens, and
 * the shells (renderer juice, audio) consume them. The renderer drains
 * the queue once per frame (see render/adapter.js); the audio engine
 * reads a copy before the renderer drains so both see the same events.
 * No DOM, Canvas or audio imports — this stays part of the pure core.
 */
export function pushEvent(state, type, data = {}) {
  if (!Array.isArray(state.events)) state.events = [];
  state.events.push({ type, ...data });
}
