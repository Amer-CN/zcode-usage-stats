// Exercise the real subprocess runner with a tiny owned installation and two
// probe entrypoints; actual Host semantics stay in the installed-runtime suites.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test, after } = require('node:test');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-compat-gate-'));
const tests = path.join(temp, 'tests');
const anchor = path.join(temp, 'node_modules/@deepseek-ai/dsh');
fs.mkdirSync(tests, { recursive: true });
fs.mkdirSync(anchor, { recursive: true });
const runner = path.join(__dirname, 'dsh-compat-gate.cjs');
// Missing implementation must produce a failing subprocess, not a test loader error.
if (fs.existsSync(runner)) fs.copyFileSync(runner, path.join(tests, 'dsh-compat-gate.cjs'));
fs.writeFileSync(path.join(anchor, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.0.0-test' }));
const cordis = path.join(temp, 'node_modules/@deepseek-ai/cordis');
fs.mkdirSync(cordis, { recursive: true });
fs.writeFileSync(path.join(cordis, 'index.js'), 'module.exports = {};');
const tracePath = path.join(temp, 'trace.jsonl');
for (const [file, label] of [['host-auth-integration.cjs', 'auth'], ['host-route-lifecycle.cjs', 'lifecycle']]) {
  fs.writeFileSync(path.join(tests, file), [
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const assert = require('node:assert/strict');",
    'assert.equal(process.env.DSH_TEST_INSTALL_DIR, ' + JSON.stringify(anchor) + ');',
    "assert.equal(process.env.ELECTRON_RUN_AS_NODE, '1');",
    "assert.equal(path.basename(process.env.CORDIS_TEST_ENTRY), 'index.js');",
    'fs.appendFileSync(process.env.COMPAT_PROBE_TRACE, JSON.stringify(' + JSON.stringify(label) + ") + '\\n');",
    'if (process.env.COMPAT_PROBE_TERMINATE === ' + JSON.stringify(label) + ") process.kill(process.pid, 'SIGTERM');",
    'process.exit(process.env.COMPAT_PROBE_FAIL === ' + JSON.stringify(label) + " ? 7 : 0);",
  ].join('\n'));
}
function run(overrides = {}) {
  fs.writeFileSync(tracePath, '');
  const result = spawnSync(process.execPath, [path.join(tests, 'dsh-compat-gate.cjs')], {
    cwd: temp, encoding: 'utf8', timeout: 10000,
    env: { ...process.env, DSH_NODE_EXECUTABLE: '', DSH_INSTALL_DIR: '', DSH_COMPAT_REQUIRED: '',
      CORDIS_TEST_ENTRY: '', DSH_TEST_INSTALL_DIR: '', DSH_TEST_NODE_MODULES: '',
      COMPAT_PROBE_FAIL: '', COMPAT_PROBE_TERMINATE: '', COMPAT_PROBE_TRACE: tracePath, ...overrides },
  });
  return { status: result.status, output: result.stdout + result.stderr,
    trace: fs.readFileSync(tracePath, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse) };
}
const configured = { DSH_NODE_EXECUTABLE: process.execPath, DSH_INSTALL_DIR: anchor };

test('no DSH installation produces an explicit skip, never a compatibility pass', () => {
  const result = run();
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /SKIP.*DSH/);
  assert.doesNotMatch(result.output, /DSH compatibility: PASS/);
  assert.deepEqual(result.trace, []);
});
test('required upgrade check fails when no runtime is supplied', () => {
  const result = run({ DSH_COMPAT_REQUIRED: '1' });
  assert.notEqual(result.status, 0);
  assert.match(result.output, /DSH_NODE_EXECUTABLE.*DSH_INSTALL_DIR/);
  assert.deepEqual(result.trace, []);
});
test('partial runtime settings fail instead of silently skipping', () => {
  for (const setting of [{ DSH_NODE_EXECUTABLE: process.execPath }, { DSH_INSTALL_DIR: anchor }]) {
    const result = run(setting);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.output, /SKIP/);
    assert.deepEqual(result.trace, []);
  }
});
test('valid runtime executes both installed suites even with browser tests skipped', () => {
  const result = run({ ...configured, DSH_COMPAT_REQUIRED: '1', SKIP_BROWSER: '1' });
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /0\.0\.0-test/);
  assert.match(result.output, /DSH compatibility: PASS/);
  assert.deepEqual(result.trace, ['auth', 'lifecycle']);
});
test('authentication and lifecycle failures propagate instead of a compatibility pass', () => {
  for (const [failure, expected] of [['auth', ['auth']], ['lifecycle', ['auth', 'lifecycle']]]) {
    const result = run({ ...configured, COMPAT_PROBE_FAIL: failure });
    assert.equal(result.status, 7, result.output);
    assert.doesNotMatch(result.output, /DSH compatibility: PASS/);
    assert.deepEqual(result.trace, expected);
  }
});
test('wrong install anchor and invalid runtime fail before any suite runs', () => {
  for (const env of [
    { ...configured, DSH_INSTALL_DIR: temp },
    { ...configured, DSH_NODE_EXECUTABLE: path.join(temp, 'missing-runtime') },
  ]) {
    const result = run(env);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.output, /SKIP|DSH compatibility: PASS/);
    assert.deepEqual(result.trace, []);
  }
});
test('a terminated installed suite never counts as a compatibility pass', () => {
  const result = run({ ...configured, COMPAT_PROBE_TERMINATE: 'auth' });
  assert.notEqual(result.status, 0, result.output);
  assert.doesNotMatch(result.output, /DSH compatibility: PASS/);
  assert.deepEqual(result.trace, ['auth']);
});
after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
