# RAPTOR

Browser top-down / top-scrolling shooter — a homage to the 1991 Apogee Raptor,
built as a benchmark for local LLMs via slop-bot.

**Live: https://raptor.dev.initialed85.cc** (home-dev, public, no auth gate)
— deployed via home-ops `clusters/dev/applications/raptor/` + Argo CD,
image stamped with the commit sha by Woodpecker (ticket 19). `/healthz`
returns `ok`.

Status: shipped (tickets 12–19; final verification is ticket 20).
`src/game/` is a deterministic, DOM-free core — seeded rng, waves, enemies,
bullets, collisions, power-ups, score/combo, hazards — driven by
`update(state, input, dt)`. `src/main.js` wires it to the procedural renderer
(`src/render/`) through the input router (`src/input/`) on a fixed-step rAF
loop; HUD/overlays are DOM, hi-score + mute persist in `localStorage`, and
`src/audio/` is a WebAudio synth (M mutes, persisted). Gameplay numbers
are recorded in `DESIGN.md`. Controls: WASD/arrows, Space or hold
mouse/touch to fire, B bomb, P/Esc pause, Enter/R restart; touch devices
get a virtual joystick + fire button.

## Run it

No build step, no dependencies to install:

```bash
./tools/dev.sh          # serves on http://127.0.0.1:8765
./tools/dev.sh 9000     # pick a port
```

`tools/serve.mjs` mimics the container's nginx: ES-module MIME types,
`Cache-Control: no-store`, gzip, and a `/healthz` endpoint.

## Test it

```bash
node --test tools/*.test.mjs
```

Pass the test files, not the directory. `tools/scaffold.test.mjs` guards the
shell shape and the no-build / no-dependency / no-binary-asset rules;
`tools/core.test.mjs` covers the pure core: seeded determinism, wave scaling,
collisions, power-up expiry, combo decay, lives/respawn and boss cadence,
plus a grep gate that `src/game/` stays free of DOM/Canvas/audio and
non-deterministic sources. `tools/input.test.mjs`, `tools/main.test.mjs`,
`tools/render.test.mjs`, `tools/audio.test.mjs`, `tools/playtest.test.mjs`
and `tools/perf-stats.test.mjs` cover the input router, fixed-step loop,
HUD, renderer, audio synth, the tuning playtest and the smoke/perf verdicts.
`tools/play-probe.mjs` drives the real page in headless Chrome (18
acceptance checks: synthetic input, pause, tab-hidden, hi-score
persistence, touch controls) — local only, not part of CI.
`tools/smoke.mjs` is the ticket-18 gate: one command runs the smoke
checks plus a perf window (default 60s: median fps >= 45 or adaptive
downgrade, heap-growth check) and a 6x-CPU-throttle adaptive-quality
proof, writing a JSON report + screenshot. `node tools/smoke.mjs
[--quick]` (10s perf window for a fast pass) — local only, needs
`google-chrome-stable`, not part of CI. `node tools/playtest.mjs` drives
the pure core with synthetic input (seeds 1/2/7 reach the wave-5 mini-boss).

## Container

```bash
docker build -t docker.io/initialed85/bench-raptor-frontend:local .
docker run --rm -p 8080:8080 docker.io/initialed85/bench-raptor-frontend:local
# http://127.0.0.1:8080/ and http://127.0.0.1:8080/healthz
```

Static host: `nginx-unprivileged:1.27-alpine` on `:8080`, image
`docker.io/initialed85/bench-raptor-frontend`. `.woodpecker/build.yaml`
builds and pushes `:<sha>` (plus `:latest` on the registry) and runs the
kustomize-deploy plugin against home-ops `clusters/dev/applications/raptor/`
(sha-tag stamp, never `:latest` in manifests); Argo CD then rolls out.

## CI

`.woodpecker/lint.yaml` (shared lint gate, verbatim from bench-mash),
`.woodpecker/test.yaml` (the `node --test` suite on PRs and master pushes)
and `.woodpecker/build.yaml` (build/push/deploy on master) run on
Woodpecker. Validate locally (needs a home-ops checkout as a sibling —
use its absolute path if it lives elsewhere):

```bash
python3 ../home-ops/hack/check-woodpecker-config.py .woodpecker/*.yaml
```

## Rules of the repo

- No build step, no bundler, no framework. Vanilla JS ES modules + Canvas 2D.
- Zero binary assets: sprites are procedural (offscreen-canvas sprite factory),
  audio is WebAudio synth.
- Pure-logic core in `src/game/` (no DOM/Canvas/audio imports), tested with
  `node --test tools/*.test.mjs`.
- Renderer/input/audio/UI are thin shells over the core. Fixed-step core
  update from the rAF loop.
- Static host: `nginx-unprivileged` on `:8080`, image
  `docker.io/initialed85/bench-raptor-frontend`, deployed via
  home-ops `clusters/dev/applications/raptor/` (kustomize sha-tag stamp).

## Layout

```
index.html style.css        shell: canvas playfield, HUD, overlays, touch controls
src/main.js                 fixed-step rAF loop, phases, hi-score/mute, debug handle
src/game/                   pure-logic core: config, rng, entities, state,
                            bullets, enemies, waves, hazards, powerups,
                            score, collisions, update
src/render/                 procedural sprites, particles, parallax, renderer
src/input/                  normalised keyboard/mouse/touch router + DOM binding
src/audio/                  WebAudio synth voices, mute persistence
src/ui/                     HUD view-model, localStorage persistence
tools/                      dev server, tests, headless play probe + smoke/perf gate
.woodpecker/                lint, test, build/push/deploy
Dockerfile nginx.conf       static host
DESIGN.md                   shipped gameplay numbers and tuning rationale
```
