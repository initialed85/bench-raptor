/**
 * Scaffold smoke tests: `node --test tools/*.test.mjs`.
 *
 * These guard the scaffold's promises, not gameplay (later tickets own that):
 * the shell's shape, the placeholder pure module, and the no-build / no-dependency /
 * no-binary-asset rules. The core ticket replaces the placeholder-module tests
 * with real game-logic tests; the shell invariants stay.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extname, join } from 'node:path';

import { GAME_CONFIG, isValidConfig } from '../src/game/config.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/* ---- placeholder pure module ------------------------------------------- */

test('placeholder config pins the shell playfield and tick rate', () => {
  assert.equal(GAME_CONFIG.title, 'RAPTOR');
  assert.equal(GAME_CONFIG.canvasWidth, 960);
  assert.equal(GAME_CONFIG.canvasHeight, 720);
  assert.equal(GAME_CONFIG.tickHz, 60);
  assert.ok(isValidConfig(GAME_CONFIG));
  assert.equal(isValidConfig(null), false);
  assert.equal(isValidConfig({ canvasWidth: 0, canvasHeight: 720, tickHz: 60 }), false);
});

test('src/game/ imports no DOM, Canvas, or audio APIs', () => {
  for (const file of listFiles('src/game')) {
    const body = read(join('src/game', file))
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/\b(document|window|canvas|CanvasRenderingContext2D|AudioContext|localStorage)\b/.test(body),
      `src/game/${file} references a browser API — core must stay pure`);
  }
});

/* ---- shell -------------------------------------------------------------- */

test('index.html has a focusable, labelled canvas and HUD/overlay containers', () => {
  const html = read('index.html');
  assert.match(html, /<canvas[^>]*id="game"[^>]*tabindex="0"/, 'canvas must be keyboard-focusable');
  assert.match(html, /<canvas[^>]*aria-label="[^"]+"/, 'canvas needs an accessible label');
  assert.match(html, /<canvas[^>]*aria-describedby="game-desc"/, 'canvas needs a text alternative');
  assert.match(html, /id="game-desc"/, 'canvas description element missing');
  for (const id of ['hud', 'hud-score', 'hud-lives', 'hud-wave',
                    'overlay-title', 'overlay-pause', 'overlay-gameover']) {
    assert.ok(html.includes(`id="${id}"`), `index.html is missing #${id}`);
  }
  assert.match(html, /id="overlay-pause"[^>]*hidden/, 'pause overlay must start hidden');
  assert.match(html, /id="overlay-gameover"[^>]*hidden/, 'game-over overlay must start hidden');
  assert.match(html, /href="style\.css"/, 'index.html must load style.css');
});

test('canvas attributes match the placeholder config', () => {
  const html = read('index.html');
  assert.match(html, new RegExp(`<canvas[^>]*width="${GAME_CONFIG.canvasWidth}"`),
    'canvas width must match GAME_CONFIG');
  assert.match(html, new RegExp(`<canvas[^>]*height="${GAME_CONFIG.canvasHeight}"`),
    'canvas height must match GAME_CONFIG');
});

test('style.css styles the HUD, overlays, and canvas focus ring', () => {
  const css = read('style.css');
  for (const selector of ['#game', '#game:focus', '#hud', '.overlay', '.overlay[hidden]']) {
    assert.ok(css.includes(selector), `style.css is missing ${selector}`);
  }
});

/* ---- static host -------------------------------------------------------- */

test('Dockerfile serves nginx-unprivileged on 8080 with a healthcheck', () => {
  const dockerfile = read('Dockerfile');
  assert.match(dockerfile, /nginx-unprivileged:1\.27-alpine/);
  assert.match(dockerfile, /EXPOSE 8080/);
  assert.match(dockerfile, /HEALTHCHECK[\s\S]*\/healthz/);
  assert.ok(!dockerfile.includes('latest'), 'Dockerfile must not pin :latest');
});

test('nginx.conf serves /healthz and no-store headers', () => {
  const conf = read('nginx.conf');
  assert.match(conf, /listen 8080;/);
  assert.match(conf, /location = \/healthz/);
  assert.match(conf, /Cache-Control "no-store"/);
  assert.match(conf, /gzip on;/);
});

test('.dockerignore keeps tools, tests, and CI config out of the image', () => {
  const ignore = read('.dockerignore');
  for (const entry of ['tools', '.woodpecker', 'README.md', 'AGENTS.md']) {
    assert.ok(ignore.split('\n').includes(entry), `.dockerignore is missing ${entry}`);
  }
});

/* ---- CI ----------------------------------------------------------------- */

test('CI has lint, test and build workflows', () => {
  assert.ok(existsSync(join(ROOT, '.woodpecker/lint.yaml')), '.woodpecker/lint.yaml missing');
  assert.ok(existsSync(join(ROOT, '.woodpecker/test.yaml')), '.woodpecker/test.yaml missing');
  assert.ok(existsSync(join(ROOT, '.woodpecker/build.yaml')), '.woodpecker/build.yaml missing');
  const buildYaml = read('.woodpecker/build.yaml');
  assert.match(buildYaml, /docker\.io\/initialed85\/bench-raptor-frontend/);
  assert.match(buildYaml, /dir: clusters\/dev\/applications\/raptor/);
  assert.match(buildYaml, /branch: master/);
  assert.match(buildYaml, /event: push/);
  const testYaml = read('.woodpecker/test.yaml');
  assert.match(testYaml, /node:22/);
  assert.match(testYaml, /node --test tools\/\*\.test\.mjs/);
  assert.match(testYaml, /event: pull_request/);
});

/* ---- repo rules --------------------------------------------------------- */

test('no package.json, so there are no npm dependencies to install', () => {
  assert.ok(!existsSync(join(ROOT, 'package.json')), 'package.json exists — RAPTOR has no build step and no npm deps');
  assert.ok(!existsSync(join(ROOT, 'node_modules')), 'node_modules exists');
});

test('no binary assets are committed', () => {
  const binaryExts = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico',
                              '.mp3', '.wav', '.ogg', '.flac', '.ttf', '.otf', '.woff', '.woff2']);
  for (const file of walk(ROOT)) {
    assert.ok(!binaryExts.has(extname(file).toLowerCase()), `binary asset committed: ${file}`);
  }
});

function listFiles(dir) {
  return readdirSync(join(ROOT, dir)).filter((f) => f.endsWith('.js'));
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === '.pi') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path.replace(ROOT, '').replace(/^\//, '');
  }
}
