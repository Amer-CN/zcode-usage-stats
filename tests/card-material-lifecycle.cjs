'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBrowser, flush, finishMasks } = require('./card-lifecycle-harness.cjs');

// Removing the production disposer/generation checks must reproduce detached writes.
test('pending toBlob success after runtime destroy releases all URLs without detached writes', async () => {
  const browser = createBrowser();
  const { instance, root } = browser.mount();
  assert.equal(browser.encodes.length, 1);
  instance.destroy(); const checkpoint = browser.writes.length;
  await finishMasks(browser);
  assert.equal(browser.writes.length, checkpoint, 'late encoding must not write detached style/dataset');
  assert.notEqual(root.dataset.reflect, 'ready');
  assert.deepEqual([...new Set(browser.revoked)].sort(), [...browser.created].sort(), 'every late Blob is released');
});

test('pending image load listener is removed on destroy and queued load cannot encode', async () => {
  const browser = createBrowser({ imageComplete: false });
  const { instance, image } = browser.mount();
  const queued = [...image.listeners.get('load').keys()][0];
  instance.destroy(); const checkpoint = browser.writes.length;
  assert.equal(image.listeners.get('load').size, 0, 'destroy removes untriggered image load listener');
  queued(); await flush();
  assert.equal(browser.encodes.length, 0, 'already queued load is invalidated');
  assert.equal(browser.writes.length, checkpoint);
});

test('destroy releases own masks once without revoking a mounted sibling masks', async () => {
  const browser = createBrowser();
  const first = browser.mount(); await finishMasks(browser);
  const firstUrls = [...browser.created];
  const sibling = browser.mount(); await finishMasks(browser);
  const siblingUrls = browser.created.slice(firstUrls.length);
  assert.equal(first.root.dataset.reflect, 'ready'); assert.equal(sibling.root.dataset.reflect, 'ready');
  first.instance.destroy(); const checkpoint = browser.writes.length;
  first.instance.destroy();
  assert.equal(browser.writes.length, checkpoint, 'repeat destroy performs no more DOM writes');
  assert.deepEqual(browser.revoked.sort(), firstUrls.sort(), 'only first instance URLs are revoked, once');
  assert.equal(sibling.root.dataset.reflect, 'ready');
  sibling.instance.destroy();
  assert.deepEqual(browser.revoked.sort(), browser.created.sort());
});

for (const destroyed of [false, true]) {
  test(`encoding rejection ${destroyed ? 'after destroy' : 'while mounted'} is consumed and partial mask released`, async () => {
    const browser = createBrowser();
    const { instance, root } = browser.mount();
    browser.encodes.shift().callback({}); await flush();
    assert.equal(browser.created.length, 1);
    if (destroyed) instance.destroy();
    const checkpoint = browser.writes.length;
    browser.encodes.shift().callback(null); await flush();
    assert.deepEqual([...new Set(browser.revoked)], browser.created);
    if (destroyed) assert.equal(browser.writes.length, checkpoint, 'failure continuation cannot write after destroy');
    else assert.equal(root.dataset.reflect, 'unavailable', 'mounted failure reaches terminal state');
  });
}

test('live material failures keep diagnostics except expected SecurityError and stale rejection', async () => {
  const live = createBrowser();
  const liveUnit = live.mount();
  live.encodes.shift().callback(null);
  await flush();
  assert.equal(liveUnit.root.dataset.reflect, 'unavailable', 'ordinary encoding failure degrades the material');
  assert.equal(live.diagnostics.length, 1, 'ordinary live failure remains diagnosable');
  assert.equal(live.diagnostics[0][0].message, 'Cannot encode reflectance mask');

  const securityError = new Error('cross-origin pixels'); securityError.name = 'SecurityError';
  const security = createBrowser({ canvasReadError: securityError });
  const securityUnit = security.mount();
  await flush();
  assert.equal(securityUnit.root.dataset.reflect, 'unavailable', 'SecurityError has the expected unavailable terminal state');
  assert.equal(security.diagnostics.length, 0, 'expected cross-origin restriction is quiet');

  const stale = createBrowser();
  const staleUnit = stale.mount();
  staleUnit.instance.destroy();
  const writesAtDestroy = stale.writes.length;
  stale.encodes.shift().callback(null);
  await flush();
  assert.equal(stale.diagnostics.length, 0, 'rejection after destroy is consumed without stale noise');
  assert.equal(stale.writes.length, writesAtDestroy, 'stale rejection performs no post-destroy DOM writes');
});
