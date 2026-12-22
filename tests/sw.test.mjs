// The service worker runs on a GitHub Pages origin shared with the owner's other project sites:
// on activate it may only delete this app's own old caches. It answers network first (so a new
// deploy shows on the next launch) and falls back to the cache offline or on a slow network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const CURRENT = SRC.match(/const VERSION = '([^']+)';/)[1];
const ORIGIN = 'https://example.github.io';
const APP = `${ORIGIN}/Budget-App/`;

// Lets queued promise callbacks run (setImmediate is not faked by the mocked timers below).
const flush = async (rounds = 5) => {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setImmediate(r));
};

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
};

const response = (body, status = 200) => ({ body, status, clone: () => ({ body, status, copy: true }) });

// opts: cacheNames (for activate), cached: { url: response } (what caches.match finds),
// fetch(request, init) -> Promise<response>.
function loadWorker({ cacheNames = [], cached = {}, fetch = () => Promise.reject(new TypeError('offline')) } = {}) {
  const handlers = {};
  const deleted = [];
  const fetches = [];
  const opened = [];
  const added = [];
  const puts = [];
  const matches = [];
  let skipped = false;
  const cache = (name) => ({
    addAll: async (reqs) => added.push(...reqs.map((r) => ({ name, url: r.url, cache: r.init?.cache }))),
    put: async (req, res) => puts.push({ name, url: req.url, res }),
  });
  const caches = {
    keys: async () => cacheNames,
    delete: async (name) => {
      deleted.push(name);
      return true;
    },
    open: async (name) => {
      opened.push(name);
      return cache(name);
    },
    match: async (req, options) => {
      const url = typeof req === 'string' ? req : req.url;
      matches.push({ url, options: options && { ...options } }); // copied into this realm for deepEqual
      return cached[url];
    },
  };
  class Request {
    constructor(url, init) {
      this.url = url;
      this.init = init;
    }
  }
  const Response = { error: () => ({ error: true }) };
  const self = {
    addEventListener: (type, fn) => (handlers[type] = fn),
    clients: { claim: async () => {} },
    skipWaiting: async () => {
      skipped = true;
    },
    location: { origin: ORIGIN },
  };
  const context = {
    self,
    caches,
    URL,
    Request,
    Response,
    fetch: (req, init) => {
      fetches.push({ url: req.url, init: init && { ...init } });
      return fetch(req, init);
    },
    // Looked up on every call, so t.mock.timers can take over.
    setTimeout: (...a) => setTimeout(...a),
    clearTimeout: (...a) => clearTimeout(...a),
  };
  vm.runInNewContext(SRC, context);
  return { handlers, deleted, fetches, opened, added, puts, matches, skipped: () => skipped };
}

// A fetch event that behaves like the browser's: waitUntil only works while the handler runs or
// while an earlier respondWith/waitUntil promise is still pending.
function dispatchFetch(handlers, request) {
  let pending = 0;
  let dispatching = true;
  const extended = [];
  let responded = null;
  const track = (p) => {
    pending++;
    return Promise.resolve(p).finally(() => pending--);
  };
  const event = {
    request: { method: 'GET', mode: 'cors', ...request },
    respondWith: (p) => (responded = track(p)),
    waitUntil: (p) => {
      if (!dispatching && pending === 0) throw new Error('InvalidStateError: the event handler is already finished');
      extended.push(track(p));
    },
  };
  handlers.fetch(event);
  dispatching = false;
  return { responded: () => responded, settled: () => Promise.all(extended) };
}

test('activate deletes only older budget caches, never other apps on the origin', async () => {
  const older = ['budget-v1', 'budget-v2.0', 'budget-v2.1', 'budget-v2.2'].filter((k) => k !== CURRENT);
  const { handlers, deleted } = loadWorker({ cacheNames: [...older, CURRENT, 'other-app-v3', 'workbox-precache-v2'] });
  let work;
  handlers.activate({ waitUntil: (p) => (work = p) });
  await work;
  assert.deepEqual(deleted.sort(), older);
});

test('install precaches every ASSETS entry straight from the network, then takes over', async () => {
  const assets = [...SRC.match(/const ASSETS = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const w = loadWorker();
  let work;
  w.handlers.install({ waitUntil: (p) => (work = p) });
  await work;
  assert.deepEqual(w.opened, [CURRENT]);
  assert.deepEqual(
    w.added.map((a) => a.url),
    assets,
  );
  assert.ok(
    w.added.every((a) => a.cache === 'reload' && a.name === CURRENT),
    'every precache request bypasses the HTTP cache',
  );
  assert.equal(w.skipped(), true);
});

test('online: the network answer is returned, revalidated past the HTTP cache, and cached', async () => {
  const fresh = response('new styles');
  const w = loadWorker({ cached: { [`${APP}styles.css`]: response('old styles') }, fetch: async () => fresh });
  const ev = dispatchFetch(w.handlers, { url: `${APP}styles.css` });
  assert.equal(await ev.responded(), fresh);
  await ev.settled();
  assert.deepEqual(w.fetches, [{ url: `${APP}styles.css`, init: { cache: 'no-cache' } }]);
  assert.equal(w.puts.length, 1);
  assert.equal(w.puts[0].name, CURRENT);
  assert.equal(w.puts[0].url, `${APP}styles.css`);
  assert.equal(w.puts[0].res.copy, true, 'a clone is cached, the original goes to the page');
});

test('an error status from the network is returned but not cached', async () => {
  const missing = response('not found', 404);
  const w = loadWorker({ fetch: async () => missing });
  const ev = dispatchFetch(w.handlers, { url: `${APP}nope.js` });
  assert.equal(await ev.responded(), missing);
  await ev.settled();
  assert.equal(w.puts.length, 0);
});

test('offline: the cached copy is returned, ignoring the query string', async () => {
  const hit = response('cached app.js');
  const w = loadWorker({ cached: { [`${APP}app.js?v=2`]: hit } });
  const ev = dispatchFetch(w.handlers, { url: `${APP}app.js?v=2` });
  assert.equal(await ev.responded(), hit);
  assert.deepEqual(w.matches[0], { url: `${APP}app.js?v=2`, options: { ignoreSearch: true } });
  await ev.settled();
  assert.equal(w.puts.length, 0);
});

test('offline navigation to a page that is not cached gets the cached index.html', async () => {
  const index = response('<!doctype html>');
  const w = loadWorker({ cached: { './index.html': index } });
  const ev = dispatchFetch(w.handlers, { url: `${APP}?x`, mode: 'navigate' });
  assert.equal(await ev.responded(), index);
});

test('offline with nothing cached: a network error, not a hang', async () => {
  const w = loadWorker();
  const ev = dispatchFetch(w.handlers, { url: `${APP}lib/new.js` });
  assert.deepEqual(await ev.responded(), { error: true });
});

test('slow network: after 4 s the cached copy is returned, and the late answer still updates the cache', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const net = deferred();
  const hit = response('cached index');
  const w = loadWorker({ cached: { [APP]: hit }, fetch: () => net.promise });
  const ev = dispatchFetch(w.handlers, { url: APP, mode: 'navigate' });
  let answer = null;
  ev.responded().then((r) => (answer = r));
  t.mock.timers.tick(3999);
  await flush();
  assert.equal(answer, null, 'still waiting for the network before 4 s');
  t.mock.timers.tick(1);
  await flush();
  assert.equal(answer, hit);
  const fresh = response('new index');
  net.resolve(fresh);
  await ev.settled();
  assert.equal(w.puts.length, 1);
  assert.equal(w.puts[0].url, APP);
  assert.equal(w.puts[0].res.body, 'new index');
});

test('slow network with nothing cached: keeps waiting for the network', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const net = deferred();
  const w = loadWorker({ fetch: () => net.promise });
  const ev = dispatchFetch(w.handlers, { url: `${APP}lib/new.js` });
  let answer = null;
  ev.responded().then((r) => (answer = r));
  t.mock.timers.tick(10000);
  await flush();
  assert.equal(answer, null);
  const fresh = response('late but here');
  net.resolve(fresh);
  await flush();
  assert.equal(answer, fresh);
  await ev.settled();
  assert.equal(w.puts.length, 1);
});

test('non-GET and cross-origin requests are left to the browser', () => {
  const w = loadWorker();
  for (const request of [
    { url: `${APP}app.js`, method: 'POST' },
    { url: 'https://fonts.example.com/x.css', method: 'GET' },
  ]) {
    let responded = false;
    w.handlers.fetch({ request: { mode: 'cors', ...request }, respondWith: () => (responded = true), waitUntil: () => {} });
    assert.equal(responded, false, `${request.method} ${request.url}`);
  }
  assert.equal(w.fetches.length, 0);
});
