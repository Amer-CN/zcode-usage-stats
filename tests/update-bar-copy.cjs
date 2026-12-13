// Execute real copy components without assembling or modifying any artifacts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const body = fs.readFileSync(path.join(__dirname, '../build/body.js'), 'utf8');
const start = body.indexOf('async function copyText(');
const end = body.indexOf('function RefreshBubble(', start);
assert.ok(start >= 0 && end > start, 'copy helper, SessionName and UpdateBar source boundary exists');
const source = body.slice(start, end);

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function harness({ component = 'UpdateBar', fallback = false, strictReplay = false, deferPassive = false } = {}) {
  const refs = [], layoutEffects = [], effects = [], setters = [], writes = [], commands = [], areas = [];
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
    useLayoutEffect: (effect) => { layoutEffects.push({ effect, cleanup: null }); },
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
  const context = vm.createContext({ react, document, navigator, setTimeout, clearTimeout, REPO_URL: 'https://example.invalid/repo',
    element: (type, props, ...children) => ({ type, props, children }) });
  const Component = vm.runInContext(source + '\n' + component + ';', context);
  const props = component === 'SessionName'
    ? { row: { id: 'sess-test', title: 'Stable title', label: null } }
    : { info: { prompt: 'upgrade safely', latest: '9.9.9', current: '0.3.0' } };
  const tree = Component(props);
  const button = tree.children.find((node) => node?.type === 'button');
  assert.ok(button, 'real copy button is rendered');
  const runEffects = (items) => { for (const item of items) if (!item.mounted) { item.cleanup = item.effect(); item.mounted = true; } };
  const cleanupEffects = (items) => { for (const item of items) { item.cleanup?.(); item.mounted = false; } };
  const replay = () => {
    cleanupEffects([...layoutEffects, ...effects]);
    runEffects(layoutEffects);
    if (!deferPassive) runEffects(effects);
  };
  runEffects(layoutEffects);
  if (!deferPassive) runEffects(effects);
  if (strictReplay) replay();
  return { click: button.props.onClick, writes, setters, areas, commands,
    replay,
    commitPassive() { runEffects(effects); },
    unmount({ deferPassiveCleanup = false } = {}) {
      unmounted = true;
      cleanupEffects(layoutEffects);
      if (!deferPassiveCleanup) cleanupEffects(effects);
    },
    cleanupPassive() { cleanupEffects(effects); },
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

test('clipboard completion between commit and passive effects keeps success feedback', async () => {
  const h = harness({ deferPassive: true });
  const operation = h.click();
  h.writes[0].resolve();
  await operation;
  assert.deepEqual(h.setters, [true]);
  h.commitPassive();
  h.unmount();
});

test('clipboard completion after unmount before passive effects cannot update state', async () => {
  const h = harness({ deferPassive: true });
  const operation = h.click();
  h.unmount();
  h.writes[0].resolve();
  await operation;
  assert.deepEqual(h.setters, []);
});

test('successful fallback copy before passive effects keeps success feedback', async () => {
  const h = harness({ fallback: true, deferPassive: true });
  const operation = h.click();
  await operation;
  assert.deepEqual(h.setters, [true]);
  h.unmount();
});

test('session ID copy can finish after layout commit before passive effects', async () => {
  const h = harness({ component: 'SessionName', deferPassive: true });
  const operation = h.click();
  h.writes[0].resolve();
  await operation;
  assert.deepEqual(h.setters, [false, true]);
  h.unmount();
});

test('clipboard rejection before passive effects keeps failure feedback', async () => {
  const h = harness({ deferPassive: true });
  const operation = h.click();
  h.writes[0].reject(new Error('clipboard denied'));
  await operation;
  assert.deepEqual(h.setters, [false]);
  h.unmount();
});

for (const component of ['UpdateBar', 'SessionName']) {
  test(`${component} invalidates an in-flight copy during layout unmount before passive cleanup`, async () => {
    const h = harness({ component });
    const operation = h.click();
    const updatesBeforeUnmount = h.setters.length;
    h.unmount({ deferPassiveCleanup: true });
    h.writes[0].resolve();
    await operation;
    assert.equal(h.postUnmountUpdates, 0);
    assert.equal(h.setters.length, updatesBeforeUnmount);
    h.cleanupPassive();
  });

  test(`${component} StrictMode cleanup/replay invalidates the old copy and permits the new copy`, async () => {
    const h = harness({ component });
    const oldCopy = h.click();
    h.replay();
    const newCopy = h.click();
    h.writes[1].resolve();
    await newCopy;
    const updatesBeforeOldCopy = h.setters.length;
    h.writes[0].resolve();
    await oldCopy;
    assert.equal(h.setters.at(-1), true);
    assert.equal(h.setters.length, updatesBeforeOldCopy);
    h.unmount();
  });
}
