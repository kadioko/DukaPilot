const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup(network, initialCaches = {}) {
  const handlers = {};
  const stores = new Map(Object.entries(initialCaches).map(([name, entries]) => [name, new Map(entries)]));
  const caches = {
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async match(request) { return store.get(request.url); },
        async put(request, response) { store.set(request.url, response); },
        async addAll() {},
      };
    },
  };
  let claimed = false;
  const self = {
    location: { origin: 'https://www.dukapilot.com' },
    addEventListener(type, handler) { handlers[type] = handler; },
    clients: { async claim() { claimed = true; } },
    skipWaiting() {},
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/sw.js'), 'utf8'), {
    self, caches, fetch: network, URL, Promise,
  });
  async function dispatchFetch(url, destination = 'style') {
    let response;
    const pending = [];
    handlers.fetch({
      request: { url, method: 'GET', mode: 'cors', destination },
      respondWith(promise) { response = promise; },
      waitUntil(promise) { pending.push(promise); },
    });
    if (!response) return undefined;
    const result = await response;
    await Promise.all(pending);
    return result;
  }
  return { handlers, stores, dispatchFetch, wasClaimed: () => claimed };
}

const css = 'https://www.dukapilot.com/_next/static/chunks/test.css';
const response = (status, type = 'text/css') => new Response('content', { status, headers: { 'content-type': type } });

test('failed stylesheet responses are not cached, allowing the next request to recover', async () => {
  let calls = 0;
  const worker = setup(async () => response(++calls === 1 ? 503 : 200));
  assert.equal((await worker.dispatchFetch(css)).status, 503);
  assert.equal((await worker.dispatchFetch(css)).status, 200);
  assert.equal((await worker.dispatchFetch(css)).status, 200);
  assert.equal(calls, 2);
});

test('HTML error pages served with status 200 are not cached as stylesheets', async () => {
  let calls = 0;
  const worker = setup(async () => response(200, ++calls === 1 ? 'text/html' : 'text/css; charset=utf-8'));
  await worker.dispatchFetch(css);
  await worker.dispatchFetch(css);
  await worker.dispatchFetch(css);
  assert.equal(calls, 2);
});

test('activation removes old DukaPilot caches without deleting unrelated caches', async () => {
  const worker = setup(async () => response(200), { 'dukapilot-v6-20260927': [], 'other-app-cache': [] });
  let activation;
  worker.handlers.activate({ waitUntil(promise) { activation = promise; } });
  await activation;
  assert.equal(worker.stores.has('dukapilot-v6-20260927'), false);
  assert.equal(worker.stores.has('other-app-cache'), true);
  assert.equal(worker.wasClaimed(), true);
});

test('cross-origin requests are left to the browser', async () => {
  const worker = setup(async () => { throw new Error('must not fetch'); });
  assert.equal(await worker.dispatchFetch('https://other.example/test.css'), undefined);
});
