/**
 * WebAudio synth audio: every sound is synthesised at runtime, so there
 * are no audio files to ship. The engine owns one AudioContext, a master
 * gain (mute) and a small voice pool for one-shots; the engine hum is a
 * persistent oscillator pair started while the game is playing.
 *
 * No autoplay: the context is created only from `unlock()`, which main.js
 * calls on the first user gesture (keydown / pointerdown / touchstart).
 * Until then `play()` is a no-op, and if no AudioContext is available the
 * engine degrades silently instead of throwing.
 *
 * Mute lives here (persisted via ui/storage, same `raptor.muted` key the
 * HUD indicator reads) so the M key, the stored flag and the master gain
 * cannot drift apart. `prefers-reduced-motion` needs no handling here:
 * audio has no flashing, and the boss alarm is a steady two-tone, not a
 * strobe — motion preferences are honoured in the renderer.
 */
import { loadMuted, saveMuted } from '../ui/storage.js';

/** Maximum simultaneous one-shot voices; excess sounds are dropped. */
export const MAX_VOICES = 12;

export function createAudioEngine({ contextFactory, storage, muted } = {}) {
  const makeContext = contextFactory ?? defaultContextFactory;
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let hum = null;
  const active = new Set();
  let isMuted = muted !== undefined ? Boolean(muted) : loadMuted(storage);

  function defaultContextFactory() {
    if (typeof window === 'undefined') return undefined;
    const Ctor = window.AudioContext ?? window.webkitAudioContext;
    return Ctor ? new Ctor() : undefined;
  }

  function applyMute() {
    if (master) master.gain.value = isMuted ? 0 : 1;
  }

  /** Create (once) and resume the context. Safe to call repeatedly. */
  function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume?.();
      return true;
    }
    let created;
    try { created = makeContext(); } catch { return false; }
    if (!created) return false;
    ctx = created;
    master = ctx.createGain();
    master.gain.value = isMuted ? 0 : 1;
    master.connect(ctx.destination);
    return true;
  }

  function setMuted(value) {
    isMuted = saveMuted(storage, Boolean(value));
    applyMute();
    return isMuted;
  }

  function toggleMute() {
    return setMuted(!isMuted);
  }

  function getNoise() {
    if (!noiseBuffer) {
      const length = Math.max(1, Math.floor(ctx.sampleRate));
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    return noiseBuffer;
  }

  function register(node) {
    const entry = { stop: () => { try { node.stop(); } catch { /* already stopped */ } } };
    active.add(entry);
    node.onended = () => active.delete(entry);
    return entry;
  }

  function envelope(gainNode, peak, when, duration) {
    gainNode.gain.setValueAtTime(peak, when);
    gainNode.gain.exponentialRampToValueAtTime(0.001, when + duration);
  }

  function tone({ type = 'sine', from, to, duration, gain, delay = 0 }) {
    const when = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, when);
    if (to && to !== from) osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), when + duration);
    const out = ctx.createGain();
    envelope(out, gain, when, duration);
    osc.connect(out);
    out.connect(master);
    register(osc);
    osc.start(when);
    osc.stop(when + duration + 0.02);
  }

  function noise({ duration, gain, from, to, delay = 0 }) {
    const when = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = getNoise();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(from, when);
    if (to && to !== from) filter.frequency.exponentialRampToValueAtTime(Math.max(10, to), when + duration);
    const out = ctx.createGain();
    envelope(out, gain, when, duration);
    src.connect(filter);
    filter.connect(out);
    out.connect(master);
    register(src);
    src.start(when);
    src.stop(when + duration + 0.02);
  }

  function play(event) {
    if (!ctx || !master || isMuted) return false;
    if (ctx.state === 'suspended') ctx.resume?.();
    if (active.size >= MAX_VOICES) return false;
    const type = typeof event === 'string' ? event : event?.type;
    switch (type) {
      case 'shoot':
        tone({ type: 'square', from: 920, to: 180, duration: 0.09, gain: 0.1 });
        return true;
      case 'explosion':
        if (event?.boss || event?.kind === 'boss') {
          noise({ duration: 0.7, gain: 0.45, from: 900, to: 60 });
          tone({ type: 'sine', from: 110, to: 30, duration: 0.5, gain: 0.3 });
        } else {
          noise({ duration: 0.32, gain: 0.28, from: 1200, to: 120 });
          tone({ type: 'triangle', from: 160, to: 45, duration: 0.25, gain: 0.15 });
        }
        return true;
      case 'pickup':
        tone({ type: 'sine', from: 660, duration: 0.08, gain: 0.14 });
        tone({ type: 'sine', from: 990, duration: 0.12, gain: 0.14, delay: 0.07 });
        return true;
      case 'boss': // alarm: two steady tones, twice
        for (let i = 0; i < 2; i++) {
          tone({ type: 'square', from: 440, duration: 0.16, gain: 0.11, delay: i * 0.36 });
          tone({ type: 'square', from: 330, duration: 0.16, gain: 0.11, delay: i * 0.36 + 0.18 });
        }
        return true;
      case 'bomb':
        noise({ duration: 0.9, gain: 0.5, from: 1400, to: 50 });
        tone({ type: 'sine', from: 130, to: 28, duration: 0.8, gain: 0.4 });
        return true;
      case 'playerHit':
        noise({ duration: 0.2, gain: 0.3, from: 600, to: 100 });
        tone({ type: 'sine', from: 90, to: 40, duration: 0.25, gain: 0.35 });
        return true;
      default:
        return false;
    }
  }

  /** Play every event in a core `state.events` snapshot (non-destructive). */
  function handleEvents(events) {
    if (!Array.isArray(events)) return 0;
    let played = 0;
    for (const event of events) if (play(event)) played++;
    return played;
  }

  function startHum() {
    if (!ctx || !master || hum) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 220;
    const out = ctx.createGain();
    out.gain.value = 0.05;
    filter.connect(out);
    out.connect(master);
    const oscs = [55, 55.5].map((freq) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.connect(filter);
      osc.start();
      return osc;
    });
    hum = { oscs, filter, out };
  }

  function stopHum() {
    if (!hum) return;
    for (const osc of hum.oscs) { try { osc.stop(); } catch { /* already stopped */ } }
    hum.filter.disconnect?.();
    hum.out.disconnect?.();
    hum = null;
  }

  /** Engine hum follows the shell's playing phase; no-op before unlock. */
  function setPlaying(activeNow) {
    if (!ctx) return;
    if (activeNow) startHum(); else stopHum();
  }

  function dispose() {
    stopHum();
    for (const entry of [...active]) entry.stop();
    active.clear();
    try { ctx?.close?.(); } catch { /* already closed */ }
    ctx = null;
    master = null;
    noiseBuffer = null;
  }

  return {
    unlock,
    play,
    handleEvents,
    setMuted,
    toggleMute,
    setPlaying,
    dispose,
    isMuted: () => isMuted,
    isUnlocked: () => Boolean(ctx),
    get activeVoices() { return active.size; },
  };
}
