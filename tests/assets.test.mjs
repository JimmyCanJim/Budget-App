// Every file the app loads must use a relative path (GitHub Pages serves the app from a
// sub-path), exist, and be in the service worker's ASSETS list (or the first offline launch breaks).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = (rel) => readFileSync(ROOT + rel, 'utf8');

function swAssets() {
  const src = read('sw.js');
  const list = src.match(/const ASSETS = \[([\s\S]*?)\];/);
  assert.ok(list, 'sw.js has an ASSETS array');
  return [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

const isRelative = (p) => p.startsWith('./') || p.startsWith('../');

// './lib/x.js' style key for a path referenced from file `from` (repo-relative, posix).
const resolve = (from, ref) => './' + posix.normalize(posix.join(posix.dirname(from), ref));

function htmlRefs() {
  const html = read('index.html');
  const refs = [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 5, 'found the script and link tags');
  return refs;
}

function staticImports(src) {
  const re = /(?:^|[\n;])\s*(?:import|export)\s[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|(?:^|[\n;])\s*import\s*['"]([^'"]+)['"]/g;
  return [...src.matchAll(re)].map((m) => m[1] || m[2]);
}

// Walks index.html and every module reachable through static imports.
function reachableFiles() {
  const files = new Map(); // './path' -> referenced from
  const queue = [];
  for (const ref of htmlRefs()) {
    assert.ok(isRelative(ref), `index.html: "${ref}" must be relative`);
    const key = resolve('index.html', ref);
    files.set(key, 'index.html');
    if (key.endsWith('.js')) queue.push(key);
  }
  while (queue.length) {
    const file = queue.shift();
    for (const ref of staticImports(read(file.slice(2)))) {
      assert.ok(isRelative(ref), `${file}: import "${ref}" must be relative`);
      const key = resolve(file.slice(2), ref);
      if (!files.has(key)) {
        files.set(key, file);
        queue.push(key);
      }
    }
  }
  return files;
}

test('every file the app loads is relative, exists and is cached by the service worker', () => {
  const assets = new Set(swAssets());
  const files = reachableFiles();
  assert.ok(files.has('./app.js') && files.has('./logic.js') && files.has('./lib/store.js') && files.has('./ui/views/plan.js'));
  for (const [file, from] of files) {
    assert.ok(existsSync(ROOT + file.slice(2)), `${file} (from ${from}) exists`);
    assert.ok(assets.has(file), `${file} (from ${from}) is listed in sw.js ASSETS`);
  }
});

test('every ASSETS entry is relative and exists', () => {
  for (const a of swAssets()) {
    assert.ok(isRelative(a), `${a} is relative`);
    if (a === './') continue;
    assert.ok(existsSync(ROOT + a.slice(2)), `${a} exists`);
  }
});

test('the service worker cache version is bumped for account balances, moves and period starts', () => {
  assert.match(read('sw.js'), /const VERSION = 'budget-v2\.5';/);
});
