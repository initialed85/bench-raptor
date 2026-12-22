import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  median, afterWarmup, fpsVerdict, memoryVerdict,
  qualityTransitions, downgradeSeenFromSamples, formatBytes,
} from './perf-stats.mjs';

const fpsSamples = (vals, stepMs = 500) =>
  vals.map((fps, i) => ({ t: (i + 1) * stepMs, fps }));
const heapSamples = (vals, stepMs = 500) =>
  vals.map((heapBytes, i) => ({ t: (i + 1) * stepMs, heapBytes }));

test('median handles odd, even, empty and non-finite input', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([]), 0);
  assert.equal(median([NaN, Infinity, 10]), 10);
});

test('afterWarmup drops samples inside the warmup window', () => {
  const kept = afterWarmup([{ t: 1000 }, { t: 2000 }, { t: 2500 }], 2);
  assert.deepEqual(kept.map((s) => s.t), [2000, 2500]);
});

test('fpsVerdict passes on median >= 45', () => {
  const v = fpsVerdict(fpsSamples([60, 60, 59, 58, 60]));
  assert.equal(v.pass, true);
  assert.match(v.reason, /median fps/);
});

test('fpsVerdict passes on slow frames only when a downgrade was seen', () => {
  const slow = fpsSamples([30, 32, 31, 30, 33]);
  assert.equal(fpsVerdict(slow).pass, false);
  assert.equal(fpsVerdict(slow, { downgradeSeen: true }).pass, true);
});

test('fpsVerdict fails with no post-warmup samples', () => {
  assert.equal(fpsVerdict([{ t: 500, fps: 60 }]).pass, false);
});

test('memoryVerdict passes on flat heap and reports unavailable cleanly', () => {
  const flat = memoryVerdict(heapSamples(Array(20).fill(50 * 1024 * 1024)));
  assert.equal(flat.available, true);
  assert.equal(flat.pass, true);
  const none = memoryVerdict([]);
  assert.equal(none.available, false);
  assert.equal(none.pass, true);
});

test('memoryVerdict fails on runaway growth', () => {
  const vals = [...Array(10).fill(10 * 1024 * 1024), ...Array(10).fill(40 * 1024 * 1024)];
  const v = memoryVerdict(heapSamples(vals));
  assert.equal(v.pass, false);
  assert.ok(v.growthPct > 20);
});

test('memoryVerdict tolerates small-heap churn below the noise floor', () => {
  // Real 60s smoke numbers: 1.6 -> 2.1 MiB (+26%) is GC churn, not a leak.
  const vals = [...Array(10).fill(1.6 * 1024 * 1024), ...Array(10).fill(2.1 * 1024 * 1024)];
  assert.equal(memoryVerdict(heapSamples(vals)).pass, true);
});

test('memoryVerdict still fails on >20% growth above the noise floor', () => {
  const vals = [...Array(10).fill(10 * 1024 * 1024), ...Array(10).fill(13 * 1024 * 1024)];
  assert.equal(memoryVerdict(heapSamples(vals)).pass, false);
});

test('qualityTransitions collapses repeats; downgrade needs a rise', () => {
  assert.deepEqual(qualityTransitions([{ level: 0 }, { level: 0 }, { level: 1 }, { level: 1 }, { level: 2 }]), [0, 1, 2]);
  assert.equal(downgradeSeenFromSamples([{ level: 0 }, { level: 1 }]), true);
  assert.equal(downgradeSeenFromSamples([{ level: 0 }, { level: 0 }]), false);
  assert.equal(downgradeSeenFromSamples([{ level: 1 }, { level: 0 }]), false); // upgrade only
});

test('formatBytes scales sensibly', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.match(formatBytes(2048), /KiB/);
  assert.match(formatBytes(2 * 1024 * 1024), /MiB/);
});
