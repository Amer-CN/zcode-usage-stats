'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createBrowser, flush, finishMasks } = require('./card-lifecycle-harness.cjs');

function gesture(browser, unit, dx, dy, end = 'pointerup') {
  browser.emit(unit.surface, 'pointerdown', { target: unit.card });
  const move = browser.emit(unit.surface, 'pointermove', { target: unit.card, clientX: dx, clientY: dy });
  browser.emit(unit.surface, end, { target: unit.card, clientX: dx, clientY: dy });
  browser.emit(unit.card, 'click');
  return move;
}

test('vertical touch dx4/dy10 releases without opening on compatibility click', () => {
  const browser = createBrowser(); const unit = browser.mount({ comparison: true });
  const move = gesture(browser, unit, 4, 10);
  assert.equal(move.defaultPrevented, undefined, 'vertical scroll is not captured');
  assert.equal(unit.card.getAttribute('aria-expanded'), 'false', 'moved but uncommitted touch cannot open');
  browser.advance(399); browser.emit(unit.card, 'click');
  assert.equal(unit.card.getAttribute('aria-expanded'), 'false', 'compatibility suppression lasts 400ms');
  browser.advance(1); browser.emit(unit.card, 'click');
  assert.equal(unit.card.getAttribute('aria-expanded'), 'true', 'normal click resumes at 400ms');
});

for (const [label, dx, dy, end, expanded, prevented] of [
  ['tap', 0, 0, 'pointerup', 'true', undefined],
  ['subthreshold tap', 3, 2, 'pointerup', 'true', undefined],
  ['horizontal drag', 20, 2, 'pointerup', 'false', true],
  ['direction ratio boundary', 6, 5, 'pointerup', 'false', undefined],
  ['cancel', 0, 0, 'pointercancel', 'false', undefined],
]) test(`${label} preserves touch arbitration`, () => {
  const browser = createBrowser(); const unit = browser.mount({ comparison: true });
  const move = gesture(browser, unit, dx, dy, end);
  assert.equal(unit.card.getAttribute('aria-expanded'), expanded);
  assert.equal(move.defaultPrevented, prevented);
  assert.equal(unit.card.hasPointerCapture(1), false);
});

test('mouse click and keyboard activation/escape retain toggle and tilt behavior', async () => {
  const browser = createBrowser(); const unit = browser.mount({ comparison: true });
  browser.emit(unit.surface, 'pointerdown', { pointerType: 'mouse', target: unit.card });
  browser.emit(unit.surface, 'pointermove', { pointerType: 'mouse', target: unit.card, clientX: 40, clientY: 50 });
  browser.emit(unit.surface, 'pointerup', { pointerType: 'mouse', target: unit.card });
  browser.emit(unit.card, 'click', { pointerType: 'mouse' });
  assert.equal(unit.card.getAttribute('aria-expanded'), 'true');
  const arrow = browser.emit(unit.card, 'keydown', { key: 'ArrowRight' });
  assert.equal(arrow.defaultPrevented, true);
  browser.emit(unit.card, 'keydown', { key: 'Escape' });
  assert.equal(unit.card.getAttribute('aria-expanded'), 'false');
  for (const animation of browser.animations) animation.finish(); await flush();
  // Native button Enter/Space produces a detail=0 click; no browser key synthesis is simulated.
  browser.emit(unit.card, 'click', { detail: 0 });
  assert.equal(unit.card.getAttribute('aria-expanded'), 'true');
});

test('older return finishing after resize cannot close the newer return', async () => {
  const browser = createBrowser(); const unit = browser.mount({ comparison: true });
  browser.emit(unit.card, 'click');
  for (const animation of browser.animations) animation.finish(); await flush();
  browser.emit(unit.card, 'click');
  const oldReturn = browser.animations.at(-1); oldReturn.holdCancellation = true;
  unit.root.offsetWidth = 300;
  browser.observers.find(observer => observer.targets.includes(unit.root)).emit();
  const newReturn = browser.animations.at(-1);
  assert.notEqual(oldReturn, newReturn);
  oldReturn.resolve(); await flush();
  assert.equal(unit.root.classList.contains('is-closing'), true, 'old completion cannot settle newer return');
  newReturn.finish(); await flush();
  assert.equal(unit.root.classList.contains('is-popover'), false);
  assert.equal(unit.root.classList.contains('is-closing'), false);
});

test('destroy during first-open/return animations prevents all late DOM writes', async () => {
  for (const closing of [false, true]) {
    const browser = createBrowser(); const unit = browser.mount({ comparison: true });
    await finishMasks(browser);
    browser.emit(unit.card, 'click');
    if (closing) browser.emit(unit.card, 'click');
    browser.animations.forEach(animation => { animation.holdCancellation = true; });
    unit.instance.destroy(); const checkpoint = browser.writes.length;
    browser.animations.forEach(animation => animation.resolve()); await flush(); browser.flushFrames();
    assert.equal(browser.writes.length, checkpoint, 'detached animation continuations must not mutate DOM');
    assert.equal(browser.frames.size, 0); assert.equal(browser.timers.size, 0);
  }
});
