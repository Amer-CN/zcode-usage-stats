// Fault injection at filesystem boundaries; never reads a real DSH home.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { syncBuiltinESMExports } = require('node:module');
const { spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');

const CASES = ['canonical', 'healthy-append', 'migration', 'enoent', 'timeout-cooldown', 'write-failure-cooldown', 'directory-cold'];
const selected = process.argv[2];
if (!selected) {
  let failed = 0;
  for (const name of CASES) {
    const result = spawnSync(process.execPath, [__filename, name], { stdio: 'inherit', timeout: 12000 });
    if (result.error) console.error(result.error);
    if (result.status !== 0) failed++;
  }
  console.log(`scan-stability: ${CASES.length - failed}/${CASES.length} cases passed`);
  process.exitCode = failed ? 1 : 0;
} else {
  assert.ok(CASES.includes(selected), 'known test case');
  run(selected).catch((error) => { console.error(error); process.exitCode = 1; });
}

function deferred() { let resolve; const promise = new Promise((yes) => { resolve = yes; }); return { promise, resolve }; }
const tick = () => new Promise((resolve) => setImmediate(resolve));
async function drain() { for (let i = 0; i < 6; i++) await tick(); }
async function until(check, label) {
  const limit = performance.now() + 2500;
  while (performance.now() < limit) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  throw new Error('Timed out: ' + label);
}

async function run(name) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-stability-'));
  const home = path.join(tmp, 'home'), sessions = path.join(home, 'sessions'), cache = path.join(tmp, 'cache');
  const statePath = path.join(cache, 'usage-stats-state.json'), snapshotPath = path.join(cache, 'usage-stats-snapshot.json');
  fs.mkdirSync(cache, { recursive: true });
  fs.mkdirSync(sessions, { recursive: true });
  process.env.DSH_HOME = home;
  process.env.USAGE_STATS_SESSIONS_ROOT = sessions;
  process.env.USAGE_STATS_CACHE_DIR = cache;
  process.env.USAGE_STATS_NO_WORKERS = '1';
  process.env.USAGE_STATS_SCAN_TIMEOUT_MS = '30000';
  process.env.USAGE_CACHE = '';
  const ioNames = ['readdir', 'rename', 'readFile', 'writeFile', 'mkdir', 'stat'];
  const originalIO = Object.fromEntries(ioNames.map((key) => [key, fsp[key]]));
  const originalReaddir = fsp.readdir, originalRename = fsp.rename, originalRead = fsp.readFile;
  const originalNow = Date.now, originalFetch = global.fetch;
  let pendingIO = 0;
  const settle = () => until(async () => { await drain(); return pendingIO === 0; }, 'filesystem operations settle');
  const faults = new Map();
  const counter = { scans: 0, blocked: 0, snapshotFailure: 0, sessionReads: 0 };
  let rootGate = null;
  let now = 1800000000000;
  let failSnapshot = false;
  Date.now = () => now;
  global.fetch = async () => { throw new Error('network must not be used by scan tests'); };
  fsp.readdir = async (dir, ...args) => {
    const resolved = path.resolve(String(dir));
    assert.ok(resolved.startsWith(path.resolve(tmp)), 'discovery stays inside temporary fixtures');
    if (resolved === sessions) { counter.scans++; if (rootGate) await rootGate.promise; }
    const code = faults.get(resolved);
    if (code) { counter.blocked++; throw Object.assign(new Error('synthetic directory denial'), { code }); }
    return originalReaddir(dir, ...args);
  };
  fsp.rename = async (from, to) => {
    if (failSnapshot && String(to) === snapshotPath) {
      counter.snapshotFailure++;
      throw Object.assign(new Error('synthetic snapshot rename denied'), { code: 'EPERM' });
    }
    return originalRename(from, to);
  };
  fsp.readFile = async (file, ...args) => {
    if (String(file).startsWith(sessions) && String(file).endsWith('.jsonl')) counter.sessionReads++;
    return originalRead(file, ...args);
  };
  for (const key of ioNames) {
    const operation = fsp[key];
    fsp[key] = async (...args) => {
      pendingIO++;
      try { return await operation(...args); }
      finally { pendingIO--; }
    };
  }
  syncBuiltinESMExports();
  let route;
  function writeSession(project, folder, id, version, total) {
    const dir = path.join(sessions, project, folder);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `session.v${version}.jsonl`);
    const header = { type: 'session', version, id, createdAt: 1761958800000, cwd: '/synthetic/' + project };
    const event = { type: 'assistant/message', time: 1761958860000, data: { model: 'fixture-model', usage: { inputTokens: total, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } } };
    fs.writeFileSync(file, JSON.stringify(header) + '\n' + JSON.stringify(event) + '\n');
    // Pin revisions without relying on filesystem timestamp granularity.
    fs.utimesSync(file, new Date(now), new Date(now));
    return file;
  }
  async function start() {
    const entry = pathToFileURL(path.join(__dirname, '../lib/index.mjs')).href;
    const mod = await import(entry + '?scan-stability=' + name);
    const routes = new Map();
    mod.apply({ effect(acquire) { return acquire(); }, webServer: { register(item) { routes.set(item.path, item); } }, connection: { requestRejection() { return undefined; } } });
    route = routes.get('/api/usage-stats');
    assert.ok(route);
  }
  async function request(search = '') {
    const res = { statusCode: 0, writeHead(status) { this.statusCode = status; }, end(body) { this.body = body; } };
    await route.handler({ url: '/api/usage-stats' + search, headers: {} }, res);
    return { status: res.statusCode, json: JSON.parse(res.body) };
  }
  async function complete(search = '?refresh=1') {
    await request(search);
    return until(async () => {
      const value = await request();
      assert.equal(value.status, 200);
      return !value.json.pending && !value.json.refreshing ? value.json : null;
    }, 'complete scan');
  }
  const bytes = (file) => fs.readFileSync(file, 'utf8');
  const watchdog = setTimeout(() => { console.error('scan-stability watchdog: ' + name); process.exit(1); }, 10000);
  try {
    if (name === 'canonical') {
      writeSession('a-hidden', 'canonical', 'shared-id', 4, 23);
      writeSession('z-visible', 'old-copy', 'shared-id', 3, 11);
      await start();
      const baseline = await complete();
      assert.equal(baseline.grandTotal, 23);
      const stateBefore = bytes(statePath), snapshotBefore = bytes(snapshotPath);
      now += 100;
      writeSession('z-visible', 'old-copy', 'shared-id', 3, 5);
      faults.set(path.join(sessions, 'a-hidden'), 'EACCES');
      const failed = await complete();
      assert.equal(failed.grandTotal, 23, 'incomplete discovery cannot replace hidden canonical with older copy');
      assert.equal(failed.partial, true);
      assert.equal(failed.scan.directoryFailures, 1);
      assert.ok(failed.warnings.some((warning) => warning.includes('EACCES')));
      assert.equal(failed.generation, baseline.generation, 'no partial snapshot is published');
      assert.equal(bytes(statePath), stateBefore, 'failed discovery does not advance source revisions');
      assert.equal(bytes(snapshotPath), snapshotBefore);
      faults.clear(); faults.set(sessions, 'EIO');
      const rootFailure = await complete();
      assert.equal(rootFailure.grandTotal, 23);
      assert.equal(rootFailure.partial, true);
      assert.ok(rootFailure.warnings.some((warning) => warning.includes('EIO')));
      assert.ok(!rootFailure.warnings.some((warning) => warning.includes('会话目录为空')));
      faults.clear();
      const recovered = await complete();
      assert.equal(recovered.grandTotal, 23);
      assert.equal(recovered.partial, false);
      assert.equal(recovered.scan.directoryFailures, 0);
      assert.notEqual(recovered.generation, baseline.generation);
      assert.equal((await complete()).grandTotal, 23, 'complete recovery is idempotent');
    } else if (name === 'healthy-append') {
      writeSession('healthy', 'canonical', 'healthy-id', 4, 10);
      fs.mkdirSync(path.join(sessions, 'unrelated'), { recursive: true });
      await start();
      assert.equal((await complete()).grandTotal, 10);
      const previousState = bytes(statePath);
      now += 100;
      writeSession('healthy', 'canonical', 'healthy-id', 4, 20);
      faults.set(path.join(sessions, 'unrelated'), 'EACCES');
      const partial = await complete();
      assert.equal(partial.grandTotal, 10, 'serve last complete result rather than a partial refresh');
      assert.equal(partial.partial, true);
      assert.equal(bytes(statePath), previousState);
      faults.clear();
      assert.equal((await complete()).grandTotal, 20, 'unchanged file after recovery must still be parsed');
      assert.equal((await complete()).grandTotal, 20);
    } else if (name === 'migration') {
      const file = writeSession('blocked', 'current', 'new-id', 4, 8);
      const old = { schema: 3, files: { [file]: { rev: 'old', m: 1, t: {}, u: { '2025-11-01': { 'fixture-model': [5, 0, 0, 0] } }, h: {}, created: 1761958800000, last: 1761958860000, ver: 3 } } };
      const original = JSON.stringify(old);
      fs.writeFileSync(statePath, original);
      faults.set(path.join(sessions, 'blocked'), 'EACCES');
      await start();
      const first = await request('?refresh=1');
      assert.equal(first.json.pending, true);
      await until(() => counter.blocked > 0, 'blocked directory observed');
      await settle();
      assert.equal(bytes(statePath), original, 'failed migration must retain schema-3 input byte-for-byte');
      assert.equal(fs.existsSync(snapshotPath), false, 'no incomplete migration snapshot');
      faults.clear();
      const recovered = await complete();
      assert.equal(recovered.grandTotal, 8);
      assert.equal(JSON.parse(bytes(statePath)).schema, 4);
      assert.equal(recovered.partial, false);
      assert.equal((await complete()).grandTotal, 8);
    } else if (name === 'enoent') {
      fs.rmdirSync(sessions);
      await start();
      const empty = await complete();
      assert.equal(empty.grandTotal, 0);
      assert.equal(empty.partial, false);
      assert.equal(empty.scan.directoryFailures || 0, 0);
      assert.ok(empty.warnings.some((warning) => warning.includes('会话目录为空')));
    } else {
      // Cold failure cases use a root-only fixture so a single gated readdir
      // controls discovery; timeout fires before parsing, or snapshot rename fails.
      const file = writeSession('scratch', 'fixture', 'cold-id', 4, 10);
      const rootFile = path.join(sessions, 'session.v4.jsonl');
      fs.copyFileSync(file, rootFile);
      // The fixture source is verified before removing only its synthetic parents.
      const scratch = path.join(sessions, 'scratch');
      assert.equal(path.resolve(scratch), path.join(tmp, 'home', 'sessions', 'scratch'));
      fs.rmSync(scratch, { recursive: true });
      if (name === 'timeout-cooldown') process.env.USAGE_STATS_SCAN_TIMEOUT_MS = '0';
      if (name === 'write-failure-cooldown') failSnapshot = true;
      if (name === 'directory-cold') faults.set(sessions, 'EACCES');
      rootGate = deferred();
      await start();
      const initial = await request();
      assert.equal(initial.json.pending, true);
      await until(() => counter.scans === 1, 'initial scan started');
      await request(); await request('?refresh=1');
      assert.equal(counter.scans, 1, 'normal and forced requests share existing inflight');
      rootGate.resolve(); rootGate = null;
      if (name === 'write-failure-cooldown') await until(() => counter.snapshotFailure === 1, 'snapshot write failure');
      else await until(() => counter.scans === 1 && (name !== 'directory-cold' || counter.blocked === 1), 'discovery finished');
      await settle();
      assert.equal(fs.existsSync(snapshotPath), false, 'a failed cold scan must not publish an empty snapshot');
      const before = counter.scans;
      for (let i = 0; i < 3; i++) { await request(); await settle(); }
      assert.equal(counter.scans, before, 'ordinary polls within cooldown must not start another scan');
      await request('?refresh=1');
      await until(() => counter.scans === before + 1, 'forced scan bypasses cooldown');
      if (name === 'write-failure-cooldown') await until(() => counter.snapshotFailure === 2, 'forced write failure');
      await settle();
      now += 60001;
      await request();
      await until(() => counter.scans === before + 2, 'ordinary retry after cooldown');
      if (name === 'write-failure-cooldown') await until(() => counter.snapshotFailure === 3, 'automatic retry write failure');
      await settle();
      assert.equal(fs.existsSync(snapshotPath), false);
      if (name === 'directory-cold') assert.equal(fs.existsSync(statePath), false);
    }
    console.log(`scan-stability ${name}: PASS`);
  } finally {
    rootGate?.resolve();
    await settle();
    clearTimeout(watchdog);
    for (const key of ioNames) fsp[key] = originalIO[key];
    syncBuiltinESMExports();
    Date.now = originalNow; global.fetch = originalFetch;
    // Only the mkdtemp-owned test directory is removed.
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}
