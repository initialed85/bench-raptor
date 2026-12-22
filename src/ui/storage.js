/**
 * Persistence for the shell: hi-score and the mute flag. Injected-storage
 * shape (getItem/setItem) so it is testable without a browser; main.js
 * passes `localStorage`. A throwing/absent storage (private mode) degrades
 * to in-memory and never breaks the loop.
 */
export const HI_SCORE_KEY = 'raptor.hiScore';
export const MUTED_KEY = 'raptor.muted';

function safeGet(storage, key) {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}
function safeSet(storage, key, value) {
  try { storage?.setItem(key, value); } catch { /* persistence is best-effort */ }
}

export function loadHiScore(storage) {
  const value = Number(safeGet(storage, HI_SCORE_KEY));
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

/** Store `score` when it beats the saved best; returns the best to show. */
export function saveHiScore(storage, score) {
  const best = Math.max(loadHiScore(storage), Math.max(0, Math.trunc(score) || 0));
  safeSet(storage, HI_SCORE_KEY, String(best));
  return best;
}

export function loadMuted(storage) {
  return safeGet(storage, MUTED_KEY) === '1';
}

export function saveMuted(storage, muted) {
  safeSet(storage, MUTED_KEY, muted ? '1' : '0');
  return Boolean(muted);
}
