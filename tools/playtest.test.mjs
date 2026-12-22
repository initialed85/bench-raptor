/**
 * Playtest acceptance (ticket 17): a synthetic bot, driving only the pure
 * core via update() + input, must reach the wave-5 mini-boss and pick up
 * all four power-up types. Seed 2 is the pinned run (deterministic);
 * `node tools/playtest.mjs` scans seeds 1..8 for the same property.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { runPlaytest } from './playtest.mjs';

test('bot playtest reaches the wave-5 mini-boss and exercises all four power-ups', () => {
  const run = runPlaytest(2);
  assert.equal(run.ok, true, `run failed: ${JSON.stringify(run)}`);
  assert.equal(run.outcome, 'wave-6', 'bot clears wave 5 (reaches wave 6)');
  assert.equal(run.bossSpawned, true);
  assert.equal(run.bossKilled, true);
  assert.deepEqual([...run.powerupsPicked].sort(), ['bomb', 'rapid', 'shield', 'spread']);
  assert.ok(run.deaths <= 3, 'bot survives with its starting lives');
});
