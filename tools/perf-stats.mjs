/**
 * Pure verdict helpers for tools/smoke.mjs. No DOM, no CDP, no Chrome —
 * the smoke harness samples the page and feeds plain arrays here, so the
 * pass/fail rules for FPS, adaptive quality and heap growth are
 * unit-testable with `node --test` (see tools/perf-stats.test.mjs).
 *
 * Ticket 18 acceptance: >=45 fps sustained, OR a demonstrable adaptive
 * downgrade; and no runaway heap growth over the perf window.
 */

/** Median of a numeric array; 0 for an empty / non-finite-only input. */
export function median(values) {
  const nums = (Array.isArray(values) ? values : [])
    .filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return 0;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

/** Drop the first `warmupSeconds` of samples (timestamps in ms). */
export function afterWarmup(samples, warmupSeconds = 2) {
  const cutoff = warmupSeconds * 1000;
  return (Array.isArray(samples) ? samples : []).filter((s) => s && s.t >= cutoff);
}

/**
 * Summarise fps samples ({t, fps}) taken after warmup.
 * `downgradeSeen` is supplied by the caller (quality level rose above its
 * starting level, or a `[raptor] quality downgraded` console line arrived).
 */
export function fpsVerdict(samples, { warmupSeconds = 2, targetFps = 45, downgradeSeen = false } = {}) {
  const kept = afterWarmup(samples, warmupSeconds);
  const fps = kept.map((s) => s.fps).filter(Number.isFinite);
  const summary = {
    samples: fps.length,
    min: fps.length ? Math.min(...fps) : 0,
    median: median(fps),
    mean: fps.length ? fps.reduce((a, b) => a + b, 0) / fps.length : 0,
    max: fps.length ? Math.max(...fps) : 0,
    targetFps,
    downgradeSeen: Boolean(downgradeSeen),
  };
  summary.pass = fps.length > 0 && (summary.median >= targetFps || summary.downgradeSeen);
  summary.reason = !fps.length
    ? 'no fps samples after warmup'
    : summary.median >= targetFps
      ? `median fps ${summary.median.toFixed(1)} >= ${targetFps}`
      : summary.downgradeSeen
        ? `median fps ${summary.median.toFixed(1)} < ${targetFps} but adaptive downgrade observed`
        : `median fps ${summary.median.toFixed(1)} < ${targetFps} and no adaptive downgrade`;
  return summary;
}

/**
 * Heap-growth verdict from {t, heapBytes} samples. Compares the median of
 * the first `edgeSeconds` of the (post-warmup) window against the median
 * of the last `edgeSeconds`. `available: false` when the page has no
 * performance.memory (non-Chromium) — reported, not failed.
 */
export function memoryVerdict(samples, {
  warmupSeconds = 2, edgeSeconds = 5,
  maxGrowthPct = 20, maxGrowthBytes = 16 * 1024 * 1024,
  // Below this absolute growth, a % jump on a small heap is GC churn,
  // not a leak (the 60s smoke run grows ~0.4 MiB on a 1.6 MiB heap).
  noiseBytes = 1024 * 1024,
} = {}) {
  const kept = afterWarmup(samples, warmupSeconds).filter((s) => Number.isFinite(s?.heapBytes));
  if (!kept.length) return { available: false, pass: true, reason: 'performance.memory unavailable' };
  const edgeMs = edgeSeconds * 1000;
  const t0 = kept[0].t;
  const t1 = kept[kept.length - 1].t;
  const first = kept.filter((s) => s.t <= t0 + edgeMs).map((s) => s.heapBytes);
  const last = kept.filter((s) => s.t >= t1 - edgeMs).map((s) => s.heapBytes);
  const baseline = median(first);
  const recent = median(last);
  const growthBytes = recent - baseline;
  const growthPct = baseline > 0 ? (growthBytes / baseline) * 100 : (growthBytes > 0 ? Infinity : 0);
  const verdict = {
    available: true, samples: kept.length, edgeSeconds,
    baselineBytes: baseline, recentBytes: recent,
    growthBytes, growthPct, maxGrowthPct, maxGrowthBytes,
  };
  verdict.pass = growthBytes <= maxGrowthBytes && (growthPct <= maxGrowthPct || growthBytes <= noiseBytes);
  verdict.reason = verdict.pass
    ? `heap ${formatBytes(baseline)} -> ${formatBytes(recent)} (+${growthPct.toFixed(1)}%, ${formatBytes(growthBytes)})`
    : `heap grew ${formatBytes(baseline)} -> ${formatBytes(recent)} (+${growthPct.toFixed(1)}%, ${formatBytes(growthBytes)}) beyond ${maxGrowthPct}% / ${formatBytes(maxGrowthBytes)}`;
  return verdict;
}

/** Quality transitions: consecutive distinct levels in order. */
export function qualityTransitions(samples) {
  const out = [];
  for (const s of Array.isArray(samples) ? samples : []) {
    if (!Number.isFinite(s?.level)) continue;
    if (!out.length || out[out.length - 1] !== s.level) out.push(s.level);
  }
  return out;
}

/** True when the quality level ever rose above the first observed level. */
export function downgradeSeenFromSamples(samples) {
  const levels = qualityTransitions(samples);
  return levels.length > 1 && Math.max(...levels) > levels[0];
}

export function formatBytes(bytes) {
  const n = Number.isFinite(bytes) ? Math.abs(bytes) : 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MiB`;
}
