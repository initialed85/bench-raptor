# bench-raptor — agent notes

- No build step, no bundler, no framework. Vanilla JS ES modules + Canvas 2D,
  static files served by nginx-unprivileged (`Dockerfile`, `nginx.conf`).
- Zero binary assets: procedural sprite factory + WebAudio synth only.
- `src/game/` is pure logic (state, rng, entities, bullets, enemies, waves,
  collisions, power-ups, score). No DOM, Canvas, or audio imports there.
  Tests: `node --test tools/*.test.mjs`. Scaffold state: only
  `src/game/config.js` (placeholder constants) exists; `tools/scaffold.test.mjs`
  guards the shell until the core ticket replaces it.
- Dev loop: `./tools/dev.sh` (static server, port 8765). CI: `.woodpecker/`
  lint + test only — no `build.yaml` until the deploy ticket adds it.
  Deploy manifests in home-ops `clusters/dev/applications/raptor/` do not
  exist yet either; do not claim the host is live.
- Renderer/input/audio/UI are thin shells over the core. Fixed-step core
  update from the rAF loop.
- Image: `docker.io/initialed85/bench-raptor-frontend`; deploy (when it lands)
  stamps the kustomize image tag with the commit sha — never `:latest`.
- Host: `https://raptor.dev.initialed85.cc`, public, no auth gate.
