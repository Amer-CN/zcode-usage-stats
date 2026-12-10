const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

class Target {
  constructor() {
    this.listeners = new Map();
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  dispatchEvent(event) {
    event.target = this;
    for (const listener of this.listeners.get(event.type) || []) listener(event);
  }
}

class Matrix {
  constructor() {
    this.m11 = 1;
    this.m12 = 0;
    this.m13 = 0;
    this.m14 = 0;
    this.m21 = 0;
    this.m22 = 1;
    this.m23 = 0;
    this.m24 = 0;
    this.m31 = 0;
    this.m32 = 0;
    this.m33 = 1;
    this.m34 = 0;
    this.m41 = 0;
    this.m42 = 0;
    this.m44 = 1;
  }

  transformPoint(point) {
    return invalidProjection ? { x: 0, y: 0, w: 0 } : { x: point.x, y: point.y, w: 1 };
  }
}

class Style {
  constructor(values = {}) {
    this.values = values;
  }

  getPropertyValue(name) {
    return this.values[name] || '';
  }
}

class Observer {
  constructor() {}

  observe() {}
}

let invalidProjection = false;
let nextFrame = 0;
const frames = new Map();
const writes = [];
const requestAnimationFrame = (callback) => {
  const id = ++nextFrame;
  frames.set(id, callback);
  return id;
};
const cancelAnimationFrame = (id) => frames.delete(id);
const rootStyle = new Style({ '--art-left': '0', '--art-top': '0', '--art-width': '340', '--art-height': '476' });
const characterStyle = new Style({ '--z': '57.6px' });
const frameStyle = new Style({ '--z': '64.8px', '--rest-scale': '1.08' });
const leaves = Array.from({ length: 4 }, () => {
  let clip = '';
  return { style: Object.defineProperty({}, 'clipPath', {
    get: () => clip,
    set: (value) => { writes.push(value); clip = value; },
  }) };
});
const card = new Target();
card.style = new Style();
const scene = {
  classList: { contains: () => false },
  querySelector(selector) {
    if (selector === '.character-plane') return character;
    if (selector === '.frame-plane') return rim;
    return null;
  },
};
const character = { style: characterStyle };
const rim = { style: frameStyle };
const rotation = new Target();
rotation.getAnimations = () => [];
const root = {
  dataset: { live: 'true' },
  isConnected: true,
  classList: { contains: () => false },
  querySelector(selector) {
    if (selector === '.card-controller') return card;
    if (selector === '.scene') return scene;
    if (selector === '.card-popover-rotation') return rotation;
    return null;
  },
  querySelectorAll: () => leaves,
};
const context = {
  window: {},
  document: { hidden: false, addEventListener() {} },
  DOMMatrix: Matrix,
  DOMPoint: class { constructor(x, y, z) { Object.assign(this, { x, y, z }); } },
  getComputedStyle(element) {
    if (element === root) return rootStyle;
    if (element === character) return { transform: 'none', zoom: '1' };
    if (element === rim) return { transform: 'none', zoom: '1' };
    return { transform: 'none' };
  },
  requestAnimationFrame,
  cancelAnimationFrame,
  ResizeObserver: Observer,
  MutationObserver: Observer,
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../build/cards/reference/card-viewport.js'), 'utf8'), context);

const viewport = context.window.CardViewport;
viewport.attach(root, [{ x: -340, y: -476 }, { x: 680, y: -476 }, { x: 680, y: 467 }, { x: -340, y: 467 }]);
viewport.flush();
const validClip = leaves[0].style.clipPath;
assert.match(validClip, /^polygon\(/, 'valid projection establishes an initial aperture');
const initialWrites = writes.length;

invalidProjection = true;
card.dispatchEvent({ type: 'tiltChange' });
viewport.flush();

assert.equal(writes.length, initialWrites, `invalid homogeneous coordinates are rejected before clip-path writes (${initialWrites} → ${writes.length})`);
assert.equal(leaves[0].style.clipPath, validClip, 'invalid projection retains the last valid aperture');
assert.doesNotMatch(leaves[0].style.clipPath, /NaN|Infinity/);
console.log('PASS_CARD_VIEWPORT_INVALID_W: zero-w points do not replace a valid aperture');
