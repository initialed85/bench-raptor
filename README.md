# RAPTOR

Browser top-down / top-scrolling shooter — a homage to the 1991 Apogee Raptor,
built as a benchmark for local LLMs via slop-bot.

Live at: https://raptor.dev.initialed85.cc (home-dev)

Status: epic filed in slop-bot; game not yet built. The lead decomposes the
epic into dev tickets and drives it to shipped.

## Rules of the repo

- No build step, no bundler, no framework. Vanilla JS ES modules + Canvas 2D.
- Zero binary assets: sprites are procedural (offscreen-canvas sprite factory),
  audio is WebAudio synth.
- Pure-logic core in `src/game/` (no DOM/Canvas/audio imports), tested with
  `node --test tools/*.test.mjs`.
- Static host: `nginx-unprivileged` on `:8080`, image
  `docker.io/initialed85/bench-raptor-frontend`, deployed via
  home-ops `clusters/dev/applications/raptor/` (kustomize sha-tag stamp).
