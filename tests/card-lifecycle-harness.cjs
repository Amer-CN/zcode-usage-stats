'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Browser boundaries only: DOM tree/style/events, canvas encoding, WAAPI and clocks.
// No gesture, material lifetime or animation completion decisions live here.
function createBrowser({ imageComplete = true, reducedMotion = false, canvasReadError = null } = {}) {
  const writes = [], encodes = [], created = [], revoked = [], animations = [], observers = [], diagnostics = [];
  const frames = new Map(), timers = new Map();
  let serial = 0, now = 1000;
  function element(tagName = 'div') {
    const node = { tagName: tagName.toUpperCase(), children: [], parentNode: null, attributes: {}, listeners: new Map(),
      rect: { left: 20, top: 30, width: 340, height: 476 }, offsetWidth: 340,
      clientWidth: 1000, complete: imageComplete, naturalWidth: 360, naturalHeight: 1,
      get isConnected() { return this === document.documentElement || Boolean(this.parentNode?.isConnected); },
      get parentElement() { return this.parentNode; },
      appendChild(child) { child.remove(); this.children.push(child); child.parentNode = this; return child; },
      remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this); this.parentNode = null; },
      contains(other) { return other === this || this.children.some(child => child.contains(other)); },
      setAttribute(key, value) { writes.push({ node: this, key, value, connected: this.isConnected }); this.attributes[key] = String(value); },
      getAttribute(key) { return this.attributes[key] ?? null; },
      removeAttribute(key) { delete this.attributes[key]; },
      replaceChildren(...children) { this.children.forEach(child => { child.parentNode = null; }); this.children = []; children.forEach(child => this.appendChild(child)); },
      cloneNode(deep = false) {
        const copy = element(this.tagName.toLowerCase()); copy.className = this.className;
        Object.assign(copy.dataset, this.dataset); Object.assign(copy.attributes, this.attributes);
        copy.textContent = this.textContent;
        if (deep) this.children.forEach(child => copy.appendChild(child.cloneNode(true)));
        return copy;
      },
      matches(selector) { return selector.split(',').some(part => match(this, part.trim())); },
      closest(selector) { for (let p = this; p; p = p.parentNode) if (p.matches(selector)) return p; return null; },
      querySelectorAll(selector) {
        const all = []; const visit = parent => parent.children.forEach(child => { all.push(child); visit(child); }); visit(this);
        return all.filter(child => selector.split(',').some(part => {
          const direct = part.trim().startsWith(':scope>');
          const pieces = part.trim().replace(':scope>', '').split(/\s*>\s*|\s+/);
          if (!match(child, pieces.at(-1))) return false;
          if (direct && child.parentNode !== this) return false;
          let parent = child.parentNode;
          for (let i = pieces.length - 2; i >= 0; i--) {
            while (parent && !match(parent, pieces[i])) parent = parent.parentNode;
            if (!parent) return false; parent = parent.parentNode;
          }
          return true;
        }));
      },
      querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
      addEventListener(type, callback, config) { if (!this.listeners.has(type)) this.listeners.set(type, new Map()); this.listeners.get(type).set(callback, config); },
      removeEventListener(type, callback) { this.listeners.get(type)?.delete(callback); },
      dispatchEvent(event) {
        event.target ||= this;
        for (const [callback, config] of [...(this.listeners.get(event.type) || [])]) {
          if (config?.once) this.removeEventListener(event.type, callback);
          callback(event);
        }
        return !event.defaultPrevented;
      },
      focus() { document.activeElement = this; this.dispatchEvent({ type: 'focus' }); },
      getBoundingClientRect() { return { ...this.rect }; },
      setPointerCapture(id) { this.pointerCapture = id; }, hasPointerCapture(id) { return this.pointerCapture === id; },
      releasePointerCapture() { this.pointerCapture = null; },
      getAnimations({ subtree } = {}) { return animations.filter(a => a.playState === 'running' && (a.node === this || subtree && this.contains(a.node))); },
      animate(keyframes, options) {
        let resolve, reject;
        const animation = { node: this, keyframes, options, playState: 'running',
          finished: new Promise((yes, no) => { resolve = yes; reject = no; }),
          finish() { this.playState = 'finished'; resolve(); },
          // Cancel normally rejects finished, but tests may hold that completion to
          // simulate a browser completion already queued before cancellation.
          cancel() { this.playState = 'idle'; if (!this.holdCancellation) reject(new Error('AbortError')); },
          reverse() {}, resolve() { this.playState = 'finished'; resolve(); }, reject() { reject(new Error('AbortError')); },
        };
        animations.push(animation); return animation;
      },
    };
    const values = new Map();
    node.style = new Proxy({ setProperty(key, value) { this[key] = String(value); }, removeProperty(key) { delete this[key]; } }, {
      set(target, key, value) { writes.push({ node, key, value, connected: node.isConnected }); target[key] = value; return true; },
      deleteProperty(target, key) { writes.push({ node, key, connected: node.isConnected }); delete target[key]; return true; },
    });
    node.dataset = new Proxy({}, {
      set(target, key, value) { writes.push({ node, key, value, connected: node.isConnected }); target[key] = String(value); return true; },
      deleteProperty(target, key) { writes.push({ node, key, connected: node.isConnected }); delete target[key]; return true; },
    });
    node.classList = { contains: name => values.has(name),
      add(...names) { names.forEach(name => values.set(name, true)); },
      remove(...names) { names.forEach(name => values.delete(name)); },
      toggle(name, force = !values.has(name)) { if (force) values.set(name, true); else values.delete(name); return force; },
    };
    Object.defineProperty(node, 'className', { get: () => [...values.keys()].join(' '), set(value) { values.clear(); String(value).split(/\s+/).filter(Boolean).forEach(name => values.set(name, true)); } });
    Object.defineProperty(node, 'innerHTML', { set(html) {
      this.children.forEach(child => { child.parentNode = null; }); this.children = [];
      const stack = [this];
      for (const token of String(html).matchAll(/<\/?([\w-]+)\b([^>]*)>/g)) {
        if (token[0].startsWith('</')) { stack.pop(); continue; }
        const child = element(token[1]);
        for (const attr of token[2].matchAll(/([\w-]+)="([^"]*)"/g)) {
          const [, name, value] = attr;
          if (name === 'class') child.className = value;
          else if (name.startsWith('data-')) child.dataset[name.slice(5).replace(/-([a-z])/g, (_, x) => x.toUpperCase())] = value;
          else child.setAttribute(name, value);
        }
        stack.at(-1).appendChild(child);
        if (!['img', 'br', 'input', 'hr'].includes(token[1]) && !token[0].endsWith('/>')) stack.push(child);
      }
    } });
    if (tagName === 'canvas') {
      node.getContext = () => ({ drawImage() {}, putImageData() {},
        getImageData: () => { if (canvasReadError) throw canvasReadError; return { data: new Uint8ClampedArray(360 * 4) }; },
        createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      });
      node.toBlob = (callback, type) => encodes.push({ callback, type });
    }
    return node;
  }
  function match(node, selector) {
    if (selector === '*') return true;
    const tag = /^[a-z]+/i.exec(selector)?.[0];
    if (tag && node.tagName !== tag.toUpperCase()) return false;
    for (const found of selector.matchAll(/\.([\w-]+)/g)) if (!node.classList.contains(found[1])) return false;
    for (const found of selector.matchAll(/\[([\w-]+)(?:="?([^\]"]+)"?)?\]/g)) {
      const name = found[1], value = name.startsWith('data-') ? node.dataset[name.slice(5).replace(/-([a-z])/g, (_, x) => x.toUpperCase())] : node.getAttribute(name);
      if (value == null || found[2] != null && value !== found[2]) return false;
    }
    return true;
  }
  const document = { hidden: false, activeElement: null, createElement: element };
  document.documentElement = element(); document.body = element('body'); document.documentElement.appendChild(document.body);
  document.querySelectorAll = selector => document.documentElement.querySelectorAll(selector);
  document.querySelector = selector => document.documentElement.querySelector(selector);
  const eventTarget = element();
  document.addEventListener = eventTarget.addEventListener.bind(eventTarget);
  document.removeEventListener = eventTarget.removeEventListener.bind(eventTarget);
  const ownerWindow = element();
  const Observer = class { constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); } observe(node) { this.targets.push(node); } disconnect() { this.disconnected = true; } emit() { this.callback(this.targets.map(target => ({ target, isIntersecting: true }))); } };
  Object.assign(ownerWindow, { CSS: { supports: () => false }, devicePixelRatio: 1, innerHeight: 900,
    ResizeObserver: Observer, MutationObserver: Observer, IntersectionObserver: Observer,
    URL: { createObjectURL() { const url = `blob:card-${++serial}`; created.push(url); return url; }, revokeObjectURL(url) { revoked.push(url); } },
    matchMedia() { const media = element(); media.matches = reducedMotion; return media; },
    setTimeout(callback) { const id = ++serial; timers.set(id, callback); return id; }, clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame(callback) { const id = ++serial; frames.set(id, callback); return id; }, cancelAnimationFrame(id) { frames.delete(id); },
  });
  document.defaultView = ownerWindow;
  const host = element(); document.body.appendChild(host); host.ownerDocument = document;
  const VanillaTilt = { init(card) { card.vanillaTilt = { updateCall: null, left: 0, top: 0, width: 340, height: 476,
    removeEventListeners() {}, updateElementPosition() {}, update() {}, destroy() { delete card.vanillaTilt; } }; } };
  ownerWindow.CardViewport = { flush() {} };
  const context = vm.createContext({ Uint8ClampedArray, console: { error: (...args) => diagnostics.push(args) }, performance: { now: () => now },
    Event: class { constructor(type) { this.type = type; } }, VanillaTilt,
    getComputedStyle: node => ({ transform: node.style.transform || 'none' }),
    DOMMatrix: class { constructor(value) { this.value = value; } scaleSelf() {} toString() { return this.value; } },
  });
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  function mount({ comparison = false } = {}) {
    const source = read('build/cards/runtime.js').replace('  // __CARD_SOURCES__', read('build/cards/reference/model-card-core.js') + (comparison ? '\n' + read('build/cards/reference/card-comparison.js') : '\nwindow.ModelCard.mountCard(root); window.ModelCard.installMaterials();'));
    vm.runInContext(source, context, { filename: 'build/cards/runtime.js (+ real card sources)' });
    const instance = context.mountCollectibleCard(host, { family: 'gpt', tier: 'N', usage: '1万' });
    const scope = host.children.at(-1), root = scope.querySelector('[data-card-unit]');
    return { instance, scope, root, card: root.querySelector('.card-controller'), surface: root.parentNode, image: root.querySelector('.character') };
  }
  const emit = (target, type, props = {}) => { const event = { type, pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: 0, clientY: 0, preventDefault() { this.defaultPrevented = true; }, ...props }; target.dispatchEvent(event); return event; };
  return { mount, emit, writes, encodes, created, revoked, animations, observers, frames, timers, diagnostics,
    advance(ms) { now += ms; },
    flushFrames() { const pending = [...frames]; frames.clear(); for (const [, callback] of pending) callback(now += 16); },
  };
}
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
async function finishMasks(browser) {
  while (browser.encodes.length) { browser.encodes.shift().callback({}); await flush(); }
}
module.exports = { createBrowser, flush, finishMasks };
