/**
 * Main loop: wires the pure core (src/game/), the renderer (src/render/)
 * and the input router (src/input/) into a playable game.
 *
 * rAF drives rendering; the core advances on a fixed step
 * (GAME_CONFIG.tickHz) through an accumulator, capped so a long frame
 * drops time instead of spiralling. Input is polled once per frame and
 * reused for every step in that frame (one-frame latency, bomb fires
 * once). Shell phases: 'title' | 'playing' | 'paused' | 'gameover' —
 * the core only steps while 'playing'.
 *
 * Importable from node --test for the pure helpers (createFixedStep,
 * nextPhase); DOM wiring only runs when a document exists.
 */
import { GAME_CONFIG } from './game/config.js';
import { createGame, damagePlayer } from './game/state.js';
import { update } from './game/update.js';
import { Renderer } from './render/renderer.js';
import { createInput } from './input/router.js';
import { bindInput, isTouchDevice } from './input/dom.js';
import { createHud } from './ui/hud.js';
import { loadHiScore, saveHiScore } from './ui/storage.js';
import { createAudioEngine } from './audio/audio.js';

/**
 * Fixed-step accumulator. `advance(nowMs)` returns how many whole steps
 * fit since the last call, dropping backlog beyond `maxSteps` so a
 * backgrounded tab cannot cause a burst of catch-up steps on return.
 */
export function createFixedStep({ stepMs = 1000 / GAME_CONFIG.tickHz, maxSteps = 5 } = {}) {
  let last = null;
  let remainder = 0;
  return {
    advance(nowMs) {
      if (last === null) { last = nowMs; return 0; }
      let elapsed = nowMs - last;
      last = nowMs;
      if (elapsed <= 0) return 0;
      if (elapsed > maxSteps * stepMs) elapsed = maxSteps * stepMs; // drop the backlog
      remainder += elapsed;
      const steps = Math.floor(remainder / stepMs);
      remainder -= steps * stepMs;
      return Math.min(steps, maxSteps);
    },
    reset() { last = null; remainder = 0; },
  };
}

/** Pure phase transitions for the action queue; returns the next phase. */
export function nextPhase(phase, action) {
  switch (action) {
    case 'toggle-pause':
      if (phase === 'playing') return 'paused';
      if (phase === 'paused') return 'playing';
      return phase;
    case 'confirm':
      if (phase === 'title') return 'playing';
      if (phase === 'paused') return 'playing';
      if (phase === 'gameover') return 'playing'; // restart
      return phase;
    case 'restart':
      return phase === 'gameover' ? 'playing' : phase;
    default:
      return phase;
  }
}

function freshSeed() {
  return ((Date.now() & 0xffffffff) ^ Math.floor(Math.random() * 0xffffffff)) >>> 0 || 1;
}

export function startGame(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) throw new Error('startGame needs a document');
  const canvas = doc.getElementById('game');
  const shell = doc.getElementById('game-shell');
  const overlays = {
    title: doc.getElementById('overlay-title'),
    pause: doc.getElementById('overlay-pause'),
    gameover: doc.getElementById('overlay-gameover'),
  };

  const storage = typeof localStorage !== 'undefined' ? localStorage : undefined;
  let hiScore = loadHiScore(storage);
  // Audio owns the mute flag (persisted in storage); the HUD reads it back
  // through showPhase(). The context is created lazily on first gesture.
  const audio = createAudioEngine({ storage });
  const onGesture = () => audio.unlock();
  window.addEventListener('keydown', onGesture);
  window.addEventListener('pointerdown', onGesture);
  window.addEventListener('touchstart', onGesture, { passive: true });
  let phase = 'title';
  let state = createGame(freshSeed());
  let wasGameOver = false;

  const renderer = new Renderer(canvas, {
    width: GAME_CONFIG.canvasWidth,
    height: GAME_CONFIG.canvasHeight,
    seed: 1337,
  });
  // Renderer.resize() sets inline px sizes; the shell owns layout via
  // CSS (100% of the 4:3 shell), so clear them and keep the logical
  // 960x720 backing store scaled by CSS.
  const fitRenderer = () => {
    renderer.resize(GAME_CONFIG.canvasWidth, GAME_CONFIG.canvasHeight);
    canvas.style.width = '';
    canvas.style.height = '';
  };
  fitRenderer();

  const router = createInput();
  const disposeInput = bindInput(router, {
    canvas,
    touchControls: doc.getElementById('touch-controls'),
    joystickZone: doc.getElementById('joystick-zone'),
    joystick: doc.getElementById('joystick'),
    knob: doc.getElementById('joystick-knob'),
    fireButton: doc.getElementById('fire-button'),
  });
  if (isTouchDevice()) shell?.classList.add('is-touch');
  const onFirstTouch = () => { shell?.classList.add('is-touch'); };
  window.addEventListener('touchstart', onFirstTouch, { once: true, passive: true });

  const renderHud = createHud(doc);

  function showPhase() {
    overlays.title.hidden = phase !== 'title';
    overlays.pause.hidden = phase !== 'paused';
    overlays.gameover.hidden = phase !== 'gameover';
    if (phase === 'gameover') {
      const scoreEl = doc.getElementById('gameover-score');
      const hiEl = doc.getElementById('gameover-hiscore');
      if (scoreEl) scoreEl.textContent = String(state.score);
      if (hiEl) hiEl.textContent = String(hiScore);
    }
    const muteEl = doc.getElementById('hud-mute');
    if (muteEl) muteEl.hidden = !audio.isMuted();
  }

  function startRun() {
    audio.unlock();
    state = createGame(freshSeed());
    wasGameOver = false;
    step.reset();
    phase = 'playing';
    showPhase();
  }

  function handleAction(action) {
    if (action === 'mute') {
      audio.toggleMute();
      showPhase(); // refresh the MUTED indicator
      return;
    }
    const next = nextPhase(phase, action);
    if (next === phase) return;
    if (next === 'playing' && phase !== 'paused') startRun();
    else { phase = next; showPhase(); }
  }

  const onVisibility = () => {
    if (doc.hidden && phase === 'playing') {
      phase = 'paused';
      router.releaseAll();
      showPhase();
    }
  };
  doc.addEventListener('visibilitychange', onVisibility);

  const onResize = () => fitRenderer();
  window.addEventListener('resize', onResize);

  const bindButton = (id, fn) => {
    const el = doc.getElementById(id);
    if (el) el.addEventListener('click', fn);
  };
  bindButton('btn-start', () => { if (phase === 'title') startRun(); });
  bindButton('btn-resume', () => { if (phase === 'paused') { phase = 'playing'; showPhase(); } });
  bindButton('btn-restart', () => { if (phase === 'gameover') startRun(); });

  const step = createFixedStep();
  let lastRenderMs = 0;

  function frame(nowMs) {
    requestAnimationFrame(frame);
    const { input, actions } = router.poll();
    for (const action of actions) handleAction(action);
    audio.setPlaying(phase === 'playing');

    if (phase === 'playing') {
      const steps = step.advance(nowMs);
      for (let i = 0; i < steps; i++) {
        // Bomb is an edge: only the first step of the frame may spend it.
        update(state, i === 0 ? input : { ...input, useBomb: false }, 1 / GAME_CONFIG.tickHz);
      }
      if (state.phase === 'gameover' && !wasGameOver) {
        wasGameOver = true;
        phase = 'gameover';
        audio.setPlaying(false);
        showPhase();
      }
      if (state.score > hiScore) hiScore = saveHiScore(storage, state.score);
    } else if (phase === 'paused') {
      // Frozen: no core steps, no render — the last frame stays on screen.
      return;
    } else {
      step.reset(); // title/gameover: drop any accumulated time
    }

    // Audio reads a copy of the event queue; renderer.render() below
    // drains it for juice, so both shells see the same events.
    audio.handleEvents(state.events);
    lastRenderMs = nowMs;
    renderer.render(state, lastRenderMs);
    renderHud(state, hiScore);
  }
  requestAnimationFrame(frame);
  showPhase();
  renderHud(state, hiScore);

  // Debug handle for headless probes (tools/play-probe.mjs) and console play.
  window.__raptor = {
    get state() { return state; },
    get phase() { return phase; },
    get hiScore() { return hiScore; },
    get muted() { return audio.isMuted(); },
    audio,
    renderer,
    router,
    start: startRun,
    damagePlayer: () => damagePlayer(state),
    snapshot: () => renderer.snapshot(),
  };

  return {
    stop() {
      disposeInput();
      doc.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('touchstart', onFirstTouch);
      window.removeEventListener('keydown', onGesture);
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('touchstart', onGesture);
      audio.dispose();
    },
  };
}

if (typeof document !== 'undefined') startGame();
