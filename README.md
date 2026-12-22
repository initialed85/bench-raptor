# RAPTOR

Browser top-down / top-scrolling shooter — a homage to the 1991 Apogee Raptor,
built as a benchmark for local LLMs via slop-bot.

**Live: https://raptor.dev.initialed85.cc** (home-dev) — deploy is not wired yet
(see below); the host above is the target, not a live service.

Status: scaffold only (ticket 12). Shell, static host, CI gates and dev loop
are in place; no gameplay yet. The lead decomposes the epic into dev tickets
and drives it to shipped.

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

Pass the test files, not the directory. The scaffold suite guards the shell
shape, the placeholder `src/game/config.js`, and the no-build / no-dependency /
no-binary-asset rules; the core ticket replaces the placeholder tests with
real game-logic tests.

## Container

```bash
docker build -t docker.io/initialed85/bench-raptor-frontend:local .
docker run --rm -p 8080:8080 docker.io/initialed85/bench-raptor-frontend:local
# http://127.0.0.1:8080/ and http://127.0.0.1:8080/healthz
```

Static host: `nginx-unprivileged:1.27-alpine` on `:8080`, image
`docker.io/initialed85/bench-raptor-frontend`. There is no `build.yaml` yet —
the deploy ticket owns the build/publish and the home-ops manifests under
`clusters/dev/applications/raptor/` (kustomize sha-tag stamp, never `:latest`).

## CI

`.woodpecker/lint.yaml` (shared lint gate, verbatim from bench-mash) and
`.woodpecker/test.yaml` (the `node --test` suite on PRs and master pushes)
run on Woodpecker. Validate locally:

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
index.html style.css        shell: canvas playfield, HUD, overlay placeholders
src/game/                   pure-logic core (config placeholder for now)
tools/                      dev server, tests
.woodpecker/                lint, test (build/deploy land with the deploy ticket)
Dockerfile nginx.conf       static host
```
