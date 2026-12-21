// The service worker runs on a GitHub Pages origin shared with the owner's other project sites:
// on activate it may only delete this app's own old caches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadWorker(cacheNames) {
  const handlers = {};
  const deleted = [];
  const caches = {
    keys: async () => cacheNames,
    delete: async (name) => {
      deleted.push(name);
      return true;
    },
  };
  const self = {
    addEventListener: (type, fn) => (handlers[type] = fn),
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
    location: { origin: 'https://example.github.io' },
  };
  vm.runInNewContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), { self, caches, URL });
  return { handlers, deleted };
}

test('activate deletes only older budget caches, never other apps on the origin', async () => {
  const current = readFileSync(new URL('../sw.js', import.meta.url), 'utf8').match(/const VERSION = '([^']+)';/)[1];
  const older = ['budget-v1', 'budget-v2.0', 'budget-v2.1'].filter((k) => k !== current);
  const { handlers, deleted } = loadWorker([...older, current, 'other-app-v3', 'workbox-precache-v2']);
  let work;
  handlers.activate({ waitUntil: (p) => (work = p) });
  await work;
  assert.deepEqual(deleted.sort(), older);
});
