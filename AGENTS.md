# bench-raptor — agent notes

- No build step, no bundler, no framework. Vanilla JS ES modules + Canvas 2D,
  static files served by nginx-unprivileged (`Dockerfile`, `nginx.conf`).
- Zero binary assets: procedural sprite factory + WebAudio synth only.
- `src/game/` is pure logic (state, rng, entities, bullets, enemies, waves,
  collisions, power-ups, score). No DOM, Canvas, or audio imports there.
  Tests: `node --test tools/*.test.mjs`.
- Renderer/input/audio/UI are thin shells over the core. Fixed-step core
  update from the rAF loop.
- Image: `docker.io/initialed85/bench-raptor-frontend`. Deploy manifests live
  in home-ops `clusters/dev/applications/raptor/`; CI stamps the kustomize
  image tag with the commit sha — never `:latest`.
- Host: `https://raptor.dev.initialed85.cc`, public, no auth gate.
