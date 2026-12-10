const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'card-gate-'));
try {
  for (const directory of ['assets', 'build', 'lib', 'tests']) {
    fs.cpSync(path.join(root, directory), path.join(temp, directory), { recursive: true });
  }
  const prepared = spawnSync(process.execPath, ['-e', "require('./build/cards/build.cjs').buildCards()"], { cwd: temp, encoding: 'utf8' });
  assert.equal(prepared.status, 0, prepared.stdout + prepared.stderr);
  const baseEnv = { ...process.env, USAGE_CACHE: '', USAGE_STATS_SESSIONS_ROOT: '', SKIP_BROWSER: '', REACT_DIR: '', CARD_REACT_DIR: '', CARD_GATE_BASE_CMD: 'node tests/cards-gates-probe.cjs base-suite', CARD_GATE_TRACE: path.join(temp, 'trace.jsonl'),
    CARD_GATE_BROWSER_CMD: 'node tests/cards-gates-probe.cjs base-browser',
    CARD_GATE_REACT_CMD: 'node tests/cards-gates-probe.cjs react-browser' };
  const run = (file, env = {}) => spawnSync(process.execPath, [file], { cwd: temp, env: { ...baseEnv, ...env }, encoding: 'utf8' });
  const trace = () => fs.existsSync(baseEnv.CARD_GATE_TRACE) ? fs.readFileSync(baseEnv.CARD_GATE_TRACE, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse) : [];
  const clearTrace = () => { if (fs.existsSync(baseEnv.CARD_GATE_TRACE)) fs.unlinkSync(baseEnv.CARD_GATE_TRACE); };

  // Each environment branch preserves the base suite and clears CARD_REACT_DIR for its browser run.
  for (const reactEnv of [{}, { REACT_DIR: 'configured-react' }, { CARD_REACT_DIR: 'configured-card-react' }]) {
    clearTrace();
    const result = run('tests/cards-gate-scheduler.cjs', reactEnv);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /BASE cards-model-sync/);
    const events = trace();
    assert.ok(events.some((event) => event.phase === 'base-suite'), JSON.stringify(events));
    assert.ok(events.some((event) => event.phase === 'base-browser'), JSON.stringify(events));
    assert.ok(events.every((event) => event.cardReactDir === (event.phase === 'base-browser' ? '' : (reactEnv.CARD_REACT_DIR || ''))), JSON.stringify(events));
    const reactCount = events.filter((event) => event.phase === 'react-browser').length;
    assert.equal(reactCount, reactEnv.REACT_DIR || reactEnv.CARD_REACT_DIR ? (reactEnv.CARD_REACT_DIR ? 4 : 3) : 0, JSON.stringify(events));
  }

  // SKIP_BROWSER suppresses all browser branches but retains the base synthetic suite.
  clearTrace();
  const skipped = run('tests/cards-gate-scheduler.cjs', { SKIP_BROWSER: '1', CARD_REACT_DIR: 'configured-card-react' });
  assert.equal(skipped.status, 0, skipped.stdout + skipped.stderr);
  assert.match(skipped.stdout, /SKIP BASE and REACT browser suites/);
  assert.deepEqual(trace().map((event) => event.phase), ['base-suite']);

  // Failure from either independently scheduled branch propagates unchanged.
  const baseFailure = run('tests/cards-gate-scheduler.cjs', { CARD_GATE_BASE_CMD: 'node -e "process.exit(7)"' });
  assert.equal(baseFailure.status, 7, baseFailure.stdout + baseFailure.stderr);
  const reactFailure = run('tests/cards-gate-scheduler.cjs', { CARD_REACT_DIR: 'configured', CARD_GATE_REACT_CMD: 'node -e "process.exit(9)"' });
  assert.equal(reactFailure.status, 9, reactFailure.stdout + reactFailure.stderr);

  const modelSync = run('tests/cards-model-sync.cjs');
  assert.equal(modelSync.status, 0, modelSync.stdout + modelSync.stderr);
  const dirtyAllowlistPath = path.join(temp, 'lib/card-assets.mjs');
  const cleanAllowlist = fs.readFileSync(dirtyAllowlistPath, 'utf8');
  fs.writeFileSync(dirtyAllowlistPath, 'intentionally stale allowlist');
  const pure = run('tests/cards-build-readonly.cjs');
  assert.equal(pure.status, 0, pure.stdout + pure.stderr);
  fs.writeFileSync(dirtyAllowlistPath, cleanAllowlist);
  const artifactGate = run('build/cards/check.cjs');
  assert.equal(artifactGate.status, 0, artifactGate.stdout + artifactGate.stderr);
  const synthetic = run('tests/claude-five-tier.cjs');
  assert.equal(synthetic.status, 0, synthetic.stderr + synthetic.stdout);

  // Asset and allowlist corruption fail without in-place repair.
  const asset = path.join(temp, 'assets/cards/claude-mark.svg');
  const original = fs.readFileSync(asset);
  fs.writeFileSync(asset, Buffer.from('damaged'));
  const assetCheck = run('build/cards/check.cjs');
  assert.notEqual(assetCheck.status, 0, assetCheck.stdout + assetCheck.stderr);
  assert.match(assetCheck.stdout + assetCheck.stderr, /assets\/cards\/claude-mark\.svg/);
  assert.deepEqual(fs.readFileSync(asset), Buffer.from('damaged'));
  fs.writeFileSync(asset, original);
  const missingAsset = path.join(temp, 'assets/cards/gpt-openai-mark.svg');
  fs.unlinkSync(missingAsset);
  const missingCheck = run('build/cards/check.cjs');
  assert.notEqual(missingCheck.status, 0, missingCheck.stdout + missingCheck.stderr);
  assert.match(missingCheck.stdout + missingCheck.stderr, /gpt-openai-mark\.svg/);
  assert.equal(fs.existsSync(missingAsset), false, 'checker does not recreate missing asset');
  fs.copyFileSync(path.join(temp, 'build/cards/reference/gpt-openai-mark.svg'), missingAsset);

  const allowlist = path.join(temp, 'lib/card-assets.mjs');
  const allowlistBefore = fs.readFileSync(allowlist, 'utf8');
  const badMime = allowlistBefore.replace('"claude-mark.svg": "image/svg+xml"', '"claude-mark.svg": "text/plain"');
  assert.notEqual(badMime, allowlistBefore);
  fs.writeFileSync(allowlist, badMime);
  const allowlistCheck = run('build/cards/check.cjs');
  assert.notEqual(allowlistCheck.status, 0, allowlistCheck.stdout + allowlistCheck.stderr);
  assert.match(allowlistCheck.stdout + allowlistCheck.stderr, /lib\/card-assets\.mjs/);
  assert.equal(fs.readFileSync(allowlist, 'utf8'), badMime, 'checker does not repair wrong MIME');
  fs.writeFileSync(allowlist, allowlistBefore);

  const client = path.join(temp, 'lib/client.js');
  fs.writeFileSync(client, 'stale client');
  const clientCheck = run('tests/cards-client-sync.cjs');
  assert.notEqual(clientCheck.status, 0);
  assert.match(clientCheck.stderr + clientCheck.stdout, /client\.js/);
  assert.equal(fs.readFileSync(client, 'utf8'), 'stale client');
  console.log('cards-gates-regression: PASS');
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
