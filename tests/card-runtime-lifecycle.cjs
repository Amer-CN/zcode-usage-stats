const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');

const runtimeSource = fs.readFileSync('build/cards/runtime.js', 'utf8');

// The real mount function runs with only its rendering dependencies doubled.
// Injected card sources exercise its lexical and window API boundaries directly.
function mountBoundary() {
  function node() {
    return {
      dataset: {}, children: [],
      appendChild(child) { this.children.push(child); child.parentNode = this; },
      remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this); },
      closest() { return null; }, querySelectorAll() { return []; },
      querySelector() { return { setAttribute() {} }; }, getAnimations() { return []; },
    };
  }
  const queries = [];
  let adds = 0, removes = 0, probe;
  const ownerWindow = {
    CSS: {}, devicePixelRatio: 1,
    matchMedia(query) {
      const callbacks = new Map();
      const media = {
        media: query,
        addEventListener(type, callback, config) {
          assert.equal(type, 'change');
          if (!callbacks.has(callback)) { adds++; callbacks.set(callback, config); }
        },
        removeEventListener(type, callback) {
          assert.equal(type, 'change');
          if (callbacks.delete(callback)) removes++;
        },
        emit() {
          for (const [callback, config] of [...callbacks]) {
            if (config?.once) { callbacks.delete(callback); removes++; }
            callback({ type: 'change' });
          }
        },
        get active() { return callbacks.size; },
        pending() { return [...callbacks.keys()]; },
      };
      queries.push(media); return media;
    },
  };
  const document = { defaultView: ownerWindow, createElement: node };
  const host = node(); host.ownerDocument = document;
  const context = vm.createContext({ capture(value) { probe = value; } });
  vm.runInContext(runtimeSource.replace('  // __CARD_SOURCES__', `
  window.ModelCard = { materialOf: () => ({ serial: 'test', brand: 'test', nickname: 'test' }) };
  capture({ local: matchMedia, throughWindow: (query) => window.matchMedia(query) });
`), context, { filename: 'build/cards/runtime.js' });
  const card = context.mountCollectibleCard(host, { family: 'gpt', tier: 'N', usage: '1万' });
  return { card, probe, queries, ownerWindow,
    active: () => queries.reduce((sum, query) => sum + query.active, 0),
    counts: () => ({ adds, removes }), host };
}

for (const path of ['local', 'throughWindow']) {
  test(`${path}: repeated DPR changes are balanced on destroy`, () => {
    const boundary = mountBoundary();
    let callbacks = 0;
    function watchDpr() {
      const media = boundary.probe[path](`(resolution: ${boundary.ownerWindow.devicePixelRatio}dppx)`);
      media.addEventListener('change', () => { callbacks++; watchDpr(); }, { once: true });
    }
    watchDpr();
    assert.equal(boundary.active(), 1, 'mount starts one DPR subscription');
    for (const dpr of [1.25, 2, 3]) {
      boundary.ownerWindow.devicePixelRatio = dpr;
      boundary.queries.at(-1).emit();
      assert.equal(boundary.active(), 1, 'DPR change replaces the one-shot subscription');
      assert.equal(boundary.queries.at(-1).media, `(resolution: ${dpr}dppx)`);
    }
    assert.equal(callbacks, 3);
    boundary.card.destroy();
    assert.equal(boundary.active(), 0, 'destroy removes every live media listener');
    for (const media of boundary.queries) media.emit();
    assert.equal(callbacks, 3, 'events after destroy cannot invoke DPR callbacks');
    assert.deepEqual(boundary.counts(), { adds: 4, removes: 4 });
    boundary.card.destroy();
    assert.deepEqual(boundary.counts(), { adds: 4, removes: 4 }, 'repeat destroy is safe');
    assert.equal(boundary.host.children.length, 0);
  });

  test(`${path}: queued callback and retained media cannot register after destroy`, () => {
    const boundary = mountBoundary();
    const media = boundary.probe[path]('(resolution: 1dppx)');
    let callbacks = 0;
    const onChange = () => {
      boundary.probe[path]('(resolution: 2dppx)').addEventListener('change', () => { callbacks++; });
      media.addEventListener('change', () => { callbacks++; });
    };
    media.addEventListener('change', onChange);
    // Model a callback already queued by the browser before unmount.
    const [queued] = boundary.queries[0].pending();
    boundary.card.destroy();
    queued();
    assert.equal(boundary.active(), 0, 'late callback must not escape the disposed boundary');
    for (const query of boundary.queries) query.emit();
    assert.equal(callbacks, 0);
    assert.deepEqual(boundary.counts(), { adds: 1, removes: 1 });
    boundary.card.destroy();
  });
}

test('local and window subscriptions in one mount are both cleaned', () => {
  const boundary = mountBoundary();
  let callbacks = 0;
  for (const path of ['local', 'throughWindow']) {
    boundary.probe[path]('(prefers-reduced-motion: reduce)').addEventListener('change', () => { callbacks++; });
  }
  assert.equal(boundary.active(), 2);
  boundary.card.destroy();
  assert.equal(boundary.active(), 0);
  for (const query of boundary.queries) query.emit();
  assert.equal(callbacks, 0);
  assert.deepEqual(boundary.counts(), { adds: 2, removes: 2 });
});

test('destroy disposes only this mount materials and remains idempotent', () => {
  let disposed = 0;
  const source = runtimeSource.replace('  // __CARD_SOURCES__', `
  window.ModelCard = {
    materialOf: () => ({ serial: 'test', brand: 'test', nickname: 'test' }),
    disposeMaterials() { recordDispose(); }
  };
`);
  const document = { defaultView: { CSS: {}, devicePixelRatio: 1 }, createElement: () => ({
    dataset: {}, children: [], appendChild(child) { this.children.push(child); child.parentNode = this; },
    remove() {}, closest() { return null; }, querySelectorAll() { return []; },
    querySelector() { return { setAttribute() {} }; }, getAnimations() { return []; },
  }) };
  const host = { ownerDocument: document, appendChild() {}, closest() { return null; } };
  const context = vm.createContext({ recordDispose() { disposed++; } });
  vm.runInContext(source, context);
  const mounted = context.mountCollectibleCard(host, { family: 'gpt', tier: 'N', usage: '1万' });
  mounted.destroy(); mounted.destroy();
  assert.equal(disposed, 1, 'runtime destruction invokes the material disposer once');
});
