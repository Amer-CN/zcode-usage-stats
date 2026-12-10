/* Synthetic DOM/effect regression: executes the production TierViewer, not a browser. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../build/body.js'), 'utf8');

function setup() {
  const listeners = new Map(), slots = [], effects = [], pending = [];
  const document = { activeElement: null };
  class Node {
    constructor(props = {}) { this.props = props; this.children = []; this.attrs = new Map(); this.inert = false; this.isConnected = true; }
    append(...nodes) { nodes.forEach(n => { n.parentElement = this; this.children.push(n); }); }
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
    setAttribute(k, v) { this.attrs.set(k, String(v)); if (k === 'inert') this.inert = true; }
    removeAttribute(k) { this.attrs.delete(k); if (k === 'inert') this.inert = false; }
    contains(n) { return n === this || this.children.some(c => c.contains(n)); }
    focus() { if (!this.isConnected || this.disabled) return; for (let n = this; n; n = n.parentElement) if (n.inert) return; document.activeElement = this; this.focusCount = (this.focusCount || 0) + 1; }
    get tabIndex() { return this.props.tabIndex === undefined ? (this.props.type === 'button' ? 0 : -1) : Number(this.props.tabIndex); }
    querySelectorAll() { return this.children.flatMap(c => [c, ...c.querySelectorAll()]).filter(n => (n.props.type === 'button' && !n.disabled) || (n.props.tabIndex !== undefined && n.tabIndex !== -1)); }
  }
  const body = document.body = new Node(), host = new Node(), shell = new Node(), background = new Node(), trigger = new Node({ type: 'button' });
  const preserved = new Node(); preserved.setAttribute('inert', 'existing');
  body.append(shell, preserved); shell.append(background, host); background.append(trigger); trigger.focus();
  let cursor = 0, root, closed = 0, tier = 'SR', flying = false;
  const react = {
    useRef(initial) { const i = cursor++; return slots[i] || (slots[i] = { current: initial }); },
    useEffect(fn, deps) { const i = cursor++; pending.push({ i, fn, deps }); },
  };
  const window = {
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
  };
  const context = { react, document, window, CARD_TIERS: ['N', 'R', 'SR', 'SSR', 'UR'], CardVisual() {}, flightAllowed: () => true,
    element: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }) };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('\t\tfunction TierViewer('), source.indexOf('\t\tfunction UpgradeFlight(')) + '\nthis.Viewer = TierViewer;', context);
  const nodes = new Map();
  function mount(tree, key = 'root') {
    if (!tree || typeof tree !== 'object' || typeof tree.type !== 'string') return null;
    const n = nodes.get(key) || new Node(); nodes.set(key, n); n.props = tree.props; n.disabled = !!tree.props.disabled;
    n.children = []; tree.children.forEach((c, i) => { const child = mount(c, key + '/' + i); if (child) n.append(child); });
    if (tree.props.ref) tree.props.ref.current = n;
    return n;
  }
  function render() {
    cursor = 0;
    root = mount(context.Viewer({ card: { label: 'GLM', tier: 'SR' }, tier, flying, onTier(delta) { tier = ['N', 'R', 'SR'][Math.max(0, Math.min(2, ['N', 'R', 'SR'].indexOf(tier) + delta))]; }, onReplay() {}, onClose() { closed++; } }));
    host.children = []; host.append(root);
    for (const { i, fn, deps } of pending.splice(0)) {
      const prev = effects[i];
      if (prev && deps && deps.every((d, j) => Object.is(d, prev.deps[j]))) continue;
      prev?.cleanup?.(); effects[i] = { deps, fn, cleanup: fn() };
    }
  }
  function dispatch(key, shiftKey = false) { const event = { key, shiftKey, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {} }; for (const fn of [...(listeners.get('keydown') || [])]) fn(event); return event; }
  function cleanup() { effects.forEach(e => e?.cleanup?.()); }
  render();
  return { document, background, trigger, preserved, listeners, dispatch, cleanup, render,
    get root() { return root; }, get closed() { return closed; },
    controls: () => root.querySelectorAll(),
    addTabTarget(tabIndex) { const node = new Node({ tabIndex }); root.append(node); return node; },
    switchTier() { tier = 'R'; render(); }, replay(value) { flying = value; render(); },
    strictRemount() { cleanup(); effects.forEach(e => { if (e) e.cleanup = e.fn(); }); },
    stealFocus() { document.activeElement = trigger; for (const fn of listeners.get('focusin') || []) fn({ target: trigger }); },
  };
}

// Removing focus cycling, isolation, or lifecycle restoration must break these checks.
const h = setup();
const controls = h.controls();
assert.equal(h.document.activeElement, controls[0], 'open focuses close');
h.dispatch('Tab'); assert.equal(h.document.activeElement, controls[1], 'Tab moves forward');
h.dispatch('Tab', true); assert.equal(h.document.activeElement, controls[0], 'Shift+Tab moves backward');
controls.at(-1).focus();
assert.equal(h.dispatch('Tab').prevented, true, 'Tab is contained by viewer');
assert.equal(h.document.activeElement, controls[0], 'last Tab wraps to close');
h.dispatch('Tab', true);
assert.equal(h.document.activeElement, controls.at(-1), 'Shift+Tab wraps to last enabled control');
assert.equal(h.background.inert, true, 'background is isolated');
h.trigger.focus(); assert.notEqual(h.document.activeElement, h.trigger, 'inert blocks background focus');
h.stealFocus(); assert.equal(h.document.activeElement, controls[0], 'escaped focus returns to viewer');
h.switchTier(); assert.equal(h.background.inert, true, 'tier switch keeps background isolated');
h.replay(true); assert.equal(h.background.inert, true, 'replay keeps background isolated');
assert.equal(h.dispatch('Tab').prevented, true, 'replay retains Tab containment');
h.dispatch('Escape'); assert.equal(h.closed, 0, 'replay leaves Escape to animation');
h.replay(false); assert.equal(h.trigger.focusCount, 1, 'tier/replay changes never restore trigger early');
h.dispatch('Escape'); assert.equal(h.closed, 1, 'Escape closes after replay');
h.cleanup(); assert.equal(h.background.inert, false, 'close restores background');
assert.equal(h.document.activeElement, h.trigger, 'close restores trigger');
assert.equal(h.preserved.getAttribute('inert'), 'existing', 'preexisting inert value preserved');
assert.ok([...h.listeners.values()].every(s => s.size === 0), 'listeners removed');
const strict = setup(); strict.strictRemount();
assert.equal(strict.background.inert, true, 'StrictMode remount isolates again');
strict.cleanup(); assert.equal(strict.document.activeElement, strict.trigger, 'StrictMode cleanup restores original trigger');
assert.equal(strict.background.inert, false, 'unmount restores background');
const removed = setup(); removed.trigger.isConnected = false; removed.cleanup();
assert.notEqual(removed.document.activeElement, removed.trigger, 'disconnected trigger is not focused');
const disabled = setup(); disabled.trigger.disabled = true; disabled.cleanup();
assert.notEqual(disabled.document.activeElement, disabled.trigger, 'disabled trigger is not focused');
// CSS :not([tabindex="-1"]) alone must not admit other programmatic-only targets.
for (const tabIndex of [-2, -3]) {
  const negative = setup(), enabled = negative.controls();
  negative.addTabTarget(tabIndex);
  enabled.at(-1).focus(); negative.dispatch('Tab');
  assert.equal(negative.document.activeElement, enabled[0], `Tab skips tabindex=${tabIndex}`);
  negative.dispatch('Tab', true);
  assert.equal(negative.document.activeElement, enabled.at(-1), `Shift+Tab skips tabindex=${tabIndex}`);
  negative.cleanup();
}
console.log('tier-viewer-focus: PASS (synthetic Tab/Shift+Tab, negative tabIndex, focus guard, isolation, restoration, tiers, replay, StrictMode cleanup)');
