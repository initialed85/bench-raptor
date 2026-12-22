# RAPTOR — design & tuning notes

This document records the shipped gameplay numbers and why they are what
they are, so the next tuning pass does not re-guess. Every number below is
a constant in `src/game/` (mostly `config.js`); the headless playtest in
`tools/playtest.mjs` is the instrument they were tuned against, and
`tools/playtest.test.mjs` pins a run that clears the wave-5 mini-boss.
Run it with `node tools/playtest.mjs`.

## Shape of the game

Vertical scrolling shmup, 960×720 playfield, fixed 60 Hz core update.
Forward-fire only (no aim input). The player is a single jet; enemies
scroll in from the top, hazards scroll with the terrain, and waves end
when every spawned enemy is killed or has flown past the bottom.

Controls: arrows / WASD to move, Space to fire, B for bomb, P / Esc
pause, Enter to confirm, R to restart.

## Player (`PLAYER`, `BULLET`)

| Number | Value | Why |
| --- | --- | --- |
| Speed | 300 px/s | Fast enough to cross the field in ~3 s; dodgeable vs every bullet speed below. |
| Radius | 14 px | Forgiving hitbox vs enemy radii 13–38. |
| Fire interval | 0.18 s | ~5.5 shots/s base DPS; the reference the boss HP was sized against. |
| Bullet speed / damage | 620 px/s, 1 | Reaches the top in ~1.2 s; armoured tanks take 1 per hit regardless (see below). |
| Respawn invulnerability | 2.5 s | Bumped from 2.0: the bot died to follow-on fire during respawns. |
| Start lives | 3 | |
| Extra life | every 10,000 points, cap 5 lives | Keeps long runs recoverable; milestones still advance at the cap. |

## Waves (`WAVE`)

| Number | Value |
| --- | --- |
| Spawn interval | 1.4 s in wave 1, −0.07/wave, floor 0.35 s |
| Enemy budget | 6 + 3 per wave — except boss waves: 6 total (boss + 5 escorts) |
| World (hazard scroll) speed | 70 px/s + 9/wave, cap 220 |
| Banner | 2.5 s between waves (player can move, cannot fire) |
| Boss wave | every 5th wave |
| Enemy HP growth | +12% per wave: `round(base × (1 + 0.12 × (wave − 1)))` |
| Enemy fire-rate growth | +8% per wave, cap ×2.5 (divides fire timers) |
| Enemy speed growth | +3 px/s per wave, cap +40 |

Composition unlocks: wave 1 drones; wave 2 adds weavers; wave 3 adds
gunships; wave 4 adds tanks; boss waves add the mini-boss. Boss-wave
escort budget was the single biggest fairness fix: the formula budget
(18 at wave 5) stacked on top of the boss made wave 5 a wall, so boss
waves now spawn only the boss plus five escorts.

## Enemies (`ARCHETYPES` in `enemies.js`)

| Type | HP | Speed | Radius | Score | Drop chance | Behaviour |
| --- | --- | --- | --- | --- | --- | --- |
| drone | 2 | 95 | 13 | 100 | 16% | Straight down. |
| weaver | 3 | 120 | 14 | 150 | 22% | Sine weave, ±55 px at 3 rad/s. |
| gunship | 5 | 70 | 16 | 250 | 30% | Hovers at y≈170, fires 3-shot aimed bursts (260 px/s, 0.09 s apart) every 1.6 s. |
| tank | 14 | 45 | 24 | 400 | 100% | Armoured: takes 1 damage per bullet no matter what. |
| boss | 48 | 55 | 38 | 2000 | 100% | Hovers at y≈110, sine sway ±220 px around centre; alternating volleys (below). |

Drop chances were raised from 5/8/12% to 16/22/30% after the first
playtest showed most runs seeing fewer than two power-ups in four waves.
Type is picked uniformly at random from the four power-ups; tanks and
the boss always drop.

## Mini-boss volleys

The boss waits ~1.2 s after entering before its first volley, so the
player can read the set-piece before it shoots. Volleys alternate:

- **Radial ring** — 10 bullets at 185 px/s, every 2.6 s, rotating with
  the boss's age. (Was 12 bullets at 200 px/s every 2.2 s.)
- **Aimed triple** — 3 bullets at 300 px/s fanned ±0.14 rad, every
  1.3 s. (Was three *identical* bullets on the same line — un-dodgeable
  as a triple and effectively a single bullet.)

Boss HP 48 (×1.48 at wave 5 ≈ 71) is ~13 s of perfect base fire; with
spread/rapid and escort pressure it lands as a 20–30 s set-piece instead
of the ~45 s slog the old 70 HP (104 at wave 5) produced.

## Hazards (`HAZARD`)

Spawn every 3.2 s in wave 1, −0.12/wave, floor 1.2 s; radius 16–30 px,
3 HP. They scroll at the wave's world speed, block both friendly and
enemy fire (bullets damage them instead), and cost a life on contact.
They always enter from the top of the screen — never spawn on the
player — so every hazard is visible before it threatens. Hazards are a
terrain obstacle, not a bullet-hell pressure valve; that is why the
spawn floor is a slow 1.2 s even at high waves.

## Power-ups (`POWERUP`)

Fall at 85 px/s, magnetised within 110 px (pulled at 340 px/s), worth
50 points on pickup. Type is uniform among the four:

| Power-up | Effect | Duration / stock |
| --- | --- | --- |
| spread | 3-way fan (±0.18 rad) | 12 s |
| rapid | Fire interval ×0.55 | 10 s |
| shield | Absorbs one hit | Until hit (no timer) |
| bomb | Clears all enemies on screen (flat score, no combo) | Stock: start 1, cap 3 |

Spread and rapid are timed so a single drop rarely covers a whole boss
fight; shield and bomb are the recovery tools. Bomb stock is the only
hard cap — extra bomb drops are wasted if already full.

## Score & combo (`COMBO`)

Kills score `base × multiplier`; the multiplier steps up every 5 kills
(x2, x3, x4, x5 cap) and resets after a 3 s grace without a kill or on
taking a hit. Combo is a bonus layer, not survival-critical: early
waves are too short to stack it, which is intended.

## Tuning evidence

The playtest bot (`tools/playtest.mjs`) drives only the pure core —
real `update()` calls with synthetic input, no cheats. Baseline (pre-
tuning) it died in waves 2–3 on every seed tried. After this pass,
seeds 1, 2 and 7 clear wave 5 and reach wave 6, and seed 2 additionally
picks up all four power-ups — that run is pinned in
`tools/playtest.test.mjs`. Remaining bot deaths are mostly wave 4; the
bot has no lead prediction against weaver/gunship sine motion, so a
human should do better. If a future pass wants harder evidence, teach
the bot target leading first and re-measure before touching constants.

## What is deliberately not tuned here

Audio (WebAudio synth, ticket 16) and the headless performance smoke
(ticket 18) are separate tickets, now shipped; they consume the core's
events/numbers without changing them. Renderer sprite tuning lives in
`src/render/` and is covered by `tools/render.test.mjs`.
