// Execute the real UpdateBar without assembling or modifying any artifacts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const body = fs.readFileSync(path.join(__dirname, '../build/body.js'), 'utf8');
const start = body.indexOf('function UpdateBar(');
const end = body.indexOf('function RefreshBubble(', start);
assert.ok(start >= 0 && end > start, 'UpdateBar source boundary exists');
const source = body.slice(start, end);

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function harness({ fallback = false, strictReplay = false } = {}) {
  const refs = [], effects = [], setters = [], writes = [], commands = [], areas = [];
  let refIndex = 0, unmounted = false, postUnmountUpdates = 0;
  const react = {
    useState: (initial) => [initial, (value) => {
      if (unmounted) postUnmountUpdates++;
      setters.push(value);
    }],
    useRef: (initial) => {
      const i = refIndex++;
      return refs[i] || (refs[i] = { current: initial });
    },
    useEffect: (effect) => { effects.push({ effect, cleanup: null }); },
  };
  const document = {
    createElement(tag) {
      assert.equal(tag, 'textarea');
      const area = { value: '', style: {}, attributes: {}, selected: false, removed: false,
        setAttribute(name, value) { this.attributes[name] = value; },
        select() { this.selected = true; }, remove() { this.removed = true; } };
      areas.push(area);
      return area;
    },
    body: { appendChild(area) { assert.ok(areas.includes(area)); } },
    execCommand(command) { commands.push(command); return true; },
  };
  const navigator = fallback ? {} : { clipboard: { writeText(text) {
    const gate = deferred(); writes.push({ text, ...gate }); return gate.promise;
  } } };
  const context = vm.createContext({ react, document, navigator, REPO_URL: 'https://example.invalid/repo',
    element: (type, props, ...children) => ({ type, props, children }) });
  const UpdateBar = vm.runInContext(source + '\nUpdateBar;', context);
  const tree = UpdateBar({ info: { prompt: 'upgrade safely', latest: '9.9.9', current: '0.3.0' } });
  const button = tree.children.find((node) => node?.type === 'button');
  assert.ok(button, 'real update button is rendered');
  for (const item of effects) item.cleanup = item.effect();
  if (strictReplay) {
    for (const item of effects) item.cleanup?.();
    for (const item of effects) item.cleanup = item.effect();
  }
  return { click: button.props.onClick, writes, setters, areas, commands,
    unmount() { unmounted = true; for (const item of effects) item.cleanup?.(); },
    get postUnmountUpdates() { return postUnmountUpdates; } };
}

test('late copy failure cannot replace the latest successful feedback', async () => {
  const h = harness();
  const first = h.click(), second = h.click();
  assert.deepEqual(h.writes.map((entry) => entry.text), ['upgrade safely', 'upgrade safely']);
  h.writes[1].resolve(); await second;
  h.writes[0].reject(new Error('old request denied')); await first;
  assert.deepEqual(h.setters, [true]);
  h.unmount();
});

test('late copy success cannot replace the latest failed feedback', async () => {
  const h = harness();
  const first = h.click(), second = h.click();
  h.writes[1].reject(new Error('latest request denied')); await second;
  h.writes[0].resolve(); await first;
  assert.deepEqual(h.setters, [false]);
  h.unmount();
});

for (const outcome of ['resolve', 'reject']) {
  test(`clipboard ${outcome} after unmount never updates component state`, async () => {
    const h = harness();
    const operation = h.click();
    h.unmount();
    h.writes[0][outcome](outcome === 'reject' ? new Error('late rejection') : undefined);
    await operation;
    assert.equal(h.postUnmountUpdates, 0);
    assert.deepEqual(h.setters, []);
  });
}

test('no clipboard API still copies and removes the fallback textarea', async () => {
  const h = harness({ fallback: true });
  await h.click();
  assert.deepEqual(h.commands, ['copy']);
  assert.equal(h.areas.length, 1);
  assert.equal(h.areas[0].value, 'upgrade safely');
  assert.equal(h.areas[0].selected, true);
  assert.equal(h.areas[0].removed, true);
  assert.deepEqual(h.setters, [true]);
  h.unmount();
});

test('effect setup after cleanup permits a new copy (StrictMode replay)', async () => {
  const h = harness({ strictReplay: true });
  const operation = h.click();
  h.writes[0].resolve(); await operation;
  assert.deepEqual(h.setters, [true]);
  h.unmount();
});
