// Real apply()/route recovery at temporary cache I/O boundaries, child isolated.
// The regression catches swallowed candidate failures, ambiguous old-file overwrite,
// and promoting an uncommitted state over the last committed snapshot on restart.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { syncBuiltinESMExports } = require('node:module');
const { spawnSync } = require('node:child_process');
const CASES = ['state-write', 'state-rename', 'snapshot-write', 'snapshot-rename', 'both-fail', 'post-marker-write', 'post-marker-rename', 'state-behind', 'state-ahead', 'markerless-equal', 'markerless-order', 'markerless-keyless', 'markerless-anonymous', 'markerless-time', 'markerless-numeric', 'markerless-bucket-length', 'markerless-count-saturation', 'markerless-legacy-missing', 'markerless-conflict', 'markerless-empty-conflict', 'only-ledger', 'only-snapshot', 'full-empty-legacy', 'v3-legacy-only', 'v3-legacy-only-markerless', 'v3-markerless-cache-conflict', 'migration-state-write-retry', 'migration-state-rename-retry', 'migration-snapshot-write-retry', 'migration-snapshot-rename-retry', 'rebuild-timeout', 'checkpoint-timeout', 'canonical-high-delete-low', 'canonical-snapshot-state-missing', 'canonical-snapshot-state-mismatch', 'canonical-snapshot-legacy-ver', 'canonical-same-version-size', 'canonical-same-version-mtime', 'canonical-fractional-mtime', 'canonical-same-version-path', 'canonical-same-path-revision'];
if (!process.argv[2]) {
  let failed = 0;
  for (const name of CASES) {
    const result = spawnSync(process.execPath, [__filename, name], { stdio: 'inherit', timeout: 15000 });
    if (result.error) console.error(result.error);
    if (result.status !== 0) failed++;
  }
  console.log(`persistence-recovery: ${CASES.length - failed}/${CASES.length} cases passed`);
  process.exitCode = failed ? 1 : 0;
} else run(process.argv[2]).catch((error) => { console.error(error); process.exitCode = 1; });
const tick = () => new Promise((resolve) => setTimeout(resolve, 2));
const resOf = () => ({ statusCode: 0, end(body) { this.body = body; }, writeHead(code) { this.statusCode = code; } });
async function run(name) {
  assert.ok(CASES.includes(name));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-recovery-'));
  const home = path.join(tmp, 'home'), sessions = path.join(home, 'sessions'), cache = path.join(tmp, 'cache');
  fs.mkdirSync(sessions, { recursive: true }); fs.mkdirSync(cache, { recursive: true });
  const statePath = path.join(cache, 'usage-stats-state.json'), snapshotPath = path.join(cache, 'usage-stats-snapshot.json');
  const bytes = (file) => fs.readFileSync(file, 'utf8');
  const json = (file) => JSON.parse(bytes(file));
  const save = (file, data) => fs.writeFileSync(file, JSON.stringify(data));
  process.env.DSH_HOME = home; process.env.USAGE_STATS_SESSIONS_ROOT = sessions;
  process.env.USAGE_STATS_CACHE_DIR = cache; process.env.USAGE_STATS_NO_WORKERS = '1'; process.env.USAGE_STATS_SCAN_TIMEOUT_MS = '30000';
  const file = path.join(sessions, 'session.v4.jsonl');
  let revision = 0;
  function writeSession(total) {
    const header = { type: 'session', version: 4, id: 'recovery-id', createdAt: 1761958800000, cwd: '/synthetic/project' };
    const event = { type: 'assistant/message', time: 1761958860000, data: { model: 'fixture', usage: { inputTokens: total, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } } };
    fs.writeFileSync(file, JSON.stringify(header) + '\n' + JSON.stringify(event) + '\n');
    fs.utimesSync(file, new Date(1800000000000 + ++revision * 1000), new Date(1800000000000 + revision * 1000));
  }
  let starts = 0, pendingIO = 0, fault = null, faultCount = 0, discoveryCount = 0;
  const writes = [];
  const ioNames = ['writeFile', 'rename', 'readFile', 'readdir', 'stat', 'mkdir'];
  const original = Object.fromEntries(ioNames.map((key) => [key, fsp[key]]));
  const originalNow = Date.now;
  let fakeNow = null;
  const delayedReads = new Set();
  const settle = async () => { for (let i = 0; i < 6 || pendingIO > 0; i++) { assert.ok(i < 1000, 'I/O settles'); await tick(); } };
  async function start() {
    const mod = await import(pathToFileURL(path.join(__dirname, '../lib/index.mjs')).href + '?recovery=' + name + '-' + ++starts);
    const routes = new Map();
    mod.apply({ effect(acquire) { return acquire(); }, webServer: { register(route) { routes.set(route.path, route); } }, connection: { requestRejection() { return undefined; } } });
    async function call(routePath = '/api/usage-stats', search = '', input) {
      const res = resOf();
      const req = { url: routePath + search, method: input ? 'POST' : 'GET', headers: input ? { 'content-type': 'application/json' } : {}, async *[Symbol.asyncIterator]() { yield JSON.stringify(input); } };
      await routes.get(routePath).handler(req, res);
      return { status: res.statusCode, json: JSON.parse(res.body) };
    }
    async function complete(search = '?refresh=1') {
      let value = await call('/api/usage-stats', search);
      for (let i = 0; i < 1000; i++) {
        if (!value.json.pending && !value.json.refreshing) { await settle(); return value.json; }
        await tick(); value = await call();
      }
      throw new Error('scan did not finish');
    }
    return { call, complete };
  }
  function stripMarkers() {
    const state = json(statePath), snapshot = json(snapshotPath);
    for (const key of ['ledgerGeneration', 'snapshotGeneration', 'ledgerComplete']) delete state[key];
    delete snapshot.snapshotKind; delete snapshot.ledgerGeneration; save(statePath, state); save(snapshotPath, snapshot);
    return { state, snapshot };
  }
  try {
    for (const key of ioNames) fsp[key] = async (...args) => {
      pendingIO++;
      try {
        if (key === 'readdir' && path.resolve(String(args[0])) === path.resolve(sessions)) discoveryCount++;
        if (key === 'readFile' && delayedReads.has(String(args[0]))) { const value = await original.readFile(...args); fakeNow += 6000; return value; }
        if (key === 'writeFile' || key === 'rename') {
          const target = String(args[key === 'rename' ? 1 : 0]).replace(/\.tmp$/, '');
          if (target === statePath || target === snapshotPath) {
            writes.push({ key, target });
            if (fault && fault(key, target, args)) { faultCount++; throw Object.assign(new Error('synthetic persistence failure'), { code: 'EIO' }); }
          }
        }
        return await original[key](...args);
      } finally { pendingIO--; }
    };
    syncBuiltinESMExports();
    if (name.startsWith('canonical-') && name !== 'canonical-same-path-revision') {
      const restoresSnapshot = name.startsWith('canonical-snapshot-');
      const sameVersion = name !== 'canonical-high-delete-low' && !restoresSnapshot;
      const pathOrderWinner = name === 'canonical-same-version-path';
      const highProject = pathOrderWinner ? 'a-project' : 'z-project';
      const lowProject = pathOrderWinner ? 'z-project' : 'a-project';
      const high = path.join(sessions, highProject, 'high-session', 'session.v4.jsonl');
      const low = path.join(sessions, lowProject, 'low-session', 'session.v3.jsonl');
      fs.mkdirSync(path.dirname(high), { recursive: true }); fs.mkdirSync(path.dirname(low), { recursive: true });
      const content = (ver, total, padding = '') => JSON.stringify({ type: 'session', version: ver, id: 'shared-canonical', createdAt: 1761958800000, cwd: '/synthetic/project', padding }) + '\n' + JSON.stringify({ type: 'assistant/message', time: 1761958860000, data: { model: 'fixture', usage: { inputTokens: total, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } } }) + '\n';
      const highVer = 4, lowVer = sameVersion ? 4 : 3;
      const highPadding = name === 'canonical-same-version-size' ? 'x'.repeat(100) : '';
      fs.writeFileSync(high, content(highVer, 23, highPadding)); fs.writeFileSync(low, content(lowVer, 11));
      if (name === 'canonical-same-version-mtime') {
        fs.utimesSync(low, new Date(1700000000000), new Date(1700000000000));
        fs.utimesSync(high, new Date(1800000000000), new Date(1800000000000));
      }
      if (name === 'canonical-fractional-mtime') {
        fs.utimesSync(low, 1750000000, 1750000000.0000992);
        fs.utimesSync(high, 1750000000, 1750000000.0008992);
        const lowMtime = fs.statSync(low).mtimeMs, highMtime = fs.statSync(high).mtimeMs;
        assert.ok(highMtime > lowMtime, 'fixture preserves distinct sub-millisecond mtime values');
        assert.equal(Math.floor(highMtime), Math.floor(lowMtime), 'fixture reproduces the same floored source revision');
      }
      if (name === 'canonical-same-version-path') {
        const sameTime = new Date(1750000000000); fs.utimesSync(low, sameTime, sameTime); fs.utimesSync(high, sameTime, sameTime);
      }
      let canonicalHost = await start();
      assert.equal((await canonicalHost.complete()).grandTotal, 23);
      if (restoresSnapshot) {
        if (name === 'canonical-snapshot-legacy-ver') {
          const legacySnapshot = json(snapshotPath); delete legacySnapshot.recoverySources; save(snapshotPath, legacySnapshot);
          fs.unlinkSync(statePath);
        } else if (name === 'canonical-snapshot-state-missing') fs.unlinkSync(statePath);
        else {
          const staleState = json(statePath);
          staleState.sessions['id:shared-canonical'].u['2025-11-01'].fixture[0] = 1;
          staleState.ledgerGeneration = 'stale-generation';
          save(statePath, staleState);
        }
        canonicalHost = await start();
        assert.equal((await canonicalHost.complete('')).grandTotal, 23, 'snapshot recovery retains the selected contribution');
        const recoveredSnapshot = json(snapshotPath);
        assert.equal(recoveredSnapshot.sessions[0].sourcePath, undefined, 'public session rows do not expose source paths');
        if (name !== 'canonical-snapshot-legacy-ver') {
          assert.equal(recoveredSnapshot.recoverySources['id:shared-canonical'].path, high, 'private recovery metadata retains canonical source path');
          assert.equal(json(statePath).sessions['id:shared-canonical'].canonicalSource.path, high, 'state recovery restores canonical source evidence');
        } else {
          assert.equal(json(statePath).sessions['id:shared-canonical'].ver, 4, 'legacy snapshot still restores known higher version evidence');
        }
      }
      fs.unlinkSync(high);
      assert.equal((await canonicalHost.complete()).grandTotal, 23, 'deleting a canonical winner must retain its contribution when ranked by version, size, mtime, or path');
      assert.equal((await canonicalHost.complete()).grandTotal, 23, 'repeated refresh cannot downgrade to a lower-ranked copy');
      console.log('  ok ' + name);
      return;
    }
    writeSession(name === 'canonical-same-path-revision' ? 30 : 10);
    let host = await start();
    const first = await host.complete();
    if (name === 'canonical-same-path-revision') {
      writeSession(4);
      assert.equal((await host.complete()).grandTotal, 4, 'same source path legitimate revision may decrease its contribution');
      return;
    }
    assert.equal(first.grandTotal, 10);
    const baselineState = bytes(statePath), baselineSnapshot = bytes(snapshotPath);
    if (name.startsWith('migration-') && name.endsWith('-retry')) {
      fs.unlinkSync(snapshotPath);
      const cacheV3 = { ok: true, schemaVersion: 3, generatedAt: Date.now(), grandTotal: 25, sessionCount: 1, messageCount: 1,
        days: [{ date: '2025-11-01', turns: 1, byModel: [{ model: 'fixture', input: 25, output: 0, cacheRead: 0, cacheWrite: 0 }] }] };
      save(path.join(cache, 'usage-stats-cache.json'), cacheV3);
      save(statePath, { schema: 3, files: {} });
      host = await start();
      const legacy = await host.complete(''); assert.equal(legacy.grandTotal, 25);
      const boundary = name.includes('state') ? (name.includes('rename') ? 'rename' : 'writeFile') : (name.includes('rename') ? 'rename' : 'writeFile');
      const targetFile = name.includes('state') ? statePath : snapshotPath;
      let failedOnce = true;
      fault = (key, target) => { if (failedOnce && key === boundary && target === targetFile) { failedOnce = false; return true; } return false; };
      const attempted = await host.complete();
      assert.equal(attempted.grandTotal, 25, 'failed migration keeps the legacy-only published total');
      assert.equal(attempted.partial, true);
      if (name.includes('state')) assert.equal(json(statePath).schema, 3, 'failed candidate write leaves migration input untouched');
      else assert.equal(json(statePath).legacy.u['2025-11-01'].fixture[0], 15, 'written state candidate retains migration residual');
      fault = null;
      const retried = await host.complete();
      assert.equal(retried.grandTotal, 25, 'same-process retry must retain the residual after persistence failure');
      assert.equal(retried.partial, false);
      assert.equal(json(snapshotPath).snapshotKind, 'full');
      fs.unlinkSync(file);
      for (let i = 0; i < 2; i++) {
        host = await start(); assert.equal((await host.complete()).grandTotal, 25, 'migration retry remains durable after source deletion and restart');
      }
      console.log('  ok ' + name);
      return;
    }
    if (['state-write', 'state-rename', 'snapshot-write', 'snapshot-rename', 'both-fail', 'post-marker-write', 'post-marker-rename'].includes(name)) {
      writeSession(25);
      let stateWrites = 0;
      const post = name.startsWith('post-marker');
      const boundary = name.endsWith('rename') ? 'rename' : 'writeFile';
      fault = (key, target) => {
        if (key !== boundary) return false;
        if (target === statePath) stateWrites++;
        return name === 'both-fail' || (post ? target === statePath && stateWrites === 2 : target === (name.startsWith('state') ? statePath : snapshotPath));
      };
      const before = writes.length;
      const attempted = await host.complete();
      if (post) {
        assert.equal(faultCount, 1, 'post-commit marker write was actually faulted');
        assert.equal(attempted.grandTotal, 25, 'post-commit marker failure must not undo committed snapshot');
        assert.notEqual(attempted.generation, first.generation);
      } else {
        assert.equal(attempted.grandTotal, 10, 'failed candidate cannot replace published total');
        assert.equal(attempted.generation, first.generation, 'old published generation survives either failure');
        assert.equal(attempted.partial, true, 'persistence failure is observable');
        assert.match(attempted.warnings.join('\n'), /失败|failure/);
        assert.equal(bytes(snapshotPath), baselineSnapshot, 'old committed snapshot stays byte-for-byte');
        if (name.startsWith('snapshot')) {
          assert.equal(bytes(snapshotPath), baselineSnapshot, 'old committed snapshot stays byte-for-byte');
          assert.notEqual(json(statePath).ledgerGeneration, json(snapshotPath).generation, 'candidate ledger is marked unpublished against old snapshot generation');
          assert.equal(json(statePath).snapshotGeneration, json(snapshotPath).generation, 'candidate records the committed base generation');
        }
        if (name.startsWith('state') || name === 'both-fail') {
          assert.equal(bytes(statePath), baselineState, 'failed state leaves old ledger');
          assert.equal(writes.slice(before).some((write) => write.target === snapshotPath), false, 'snapshot I/O is forbidden after failed candidate state');
        }
      }
      fault = null;
      // A failed candidate is retryable without another file revision.
      if (!post) assert.equal((await host.complete()).grandTotal, 25, 'dirty candidate retries successfully');
      fs.unlinkSync(file);
      for (let i = 0; i < 2; i++) {
        host = await start(); assert.equal((await host.complete()).grandTotal, 25, 'restart/delete/force retains committed contribution');
      }
    } else if (name === 'state-behind' || name === 'state-ahead') {
      writeSession(25); const second = await host.complete();
      const newState = bytes(statePath);
      if (name === 'state-behind') fs.writeFileSync(statePath, baselineState);
      else fs.writeFileSync(snapshotPath, baselineSnapshot);
      fs.unlinkSync(file);
      host = await start();
      const recovered = await host.complete();
      assert.equal(recovered.grandTotal, name === 'state-behind' ? 25 : 10, 'committed snapshot wins both mismatch directions, not newer ledger');
      assert.equal(Object.values(json(statePath).sessions)[0].u['2025-11-01'].fixture[0], name === 'state-behind' ? 25 : 10);
      host = await start(); assert.equal((await host.complete()).grandTotal, recovered.grandTotal);
      assert.notEqual(newState, baselineState); assert.notEqual(second.generation, first.generation);
    } else if (name.startsWith('markerless')) {
      const old = stripMarkers();
      if (name === 'markerless-keyless') { for (const row of old.snapshot.sessions) delete row.key; save(snapshotPath, old.snapshot); }
      if (name === 'markerless-anonymous') {
        const entry = old.state.sessions['id:recovery-id']; entry.id = null; delete old.state.sessions['id:recovery-id']; old.state.sessions['path:/old/log'] = entry;
        old.snapshot.sessions[0].id = null; delete old.snapshot.sessions[0].key; save(statePath, old.state); save(snapshotPath, old.snapshot);
      }
      if (name === 'markerless-time') {
        const entry = old.state.sessions['id:recovery-id']; entry.created += 98765; entry.last += 98765; entry.ver += 3;
        old.snapshot.generatedAt += 123456; save(statePath, old.state); save(snapshotPath, old.snapshot);
      }
      if (name === 'markerless-numeric') {
        const entry = old.state.sessions['id:recovery-id']; entry.m = '1'; entry.u['2025-11-01'].fixture[0] = '10';
        entry.h['2025-11-01']['9'].fixture[0] = '10'; old.state.legacy.messageCount = '0'; save(statePath, old.state);
      }
      if (name === 'markerless-bucket-length') {
        old.state.sessions['id:recovery-id'].u['2025-11-01'].fixture = [10];
        old.state.sessions['id:recovery-id'].h['2025-11-01']['9'].fixture = [10]; save(statePath, old.state);
      }
      if (name === 'markerless-count-saturation') {
        old.state.sessions['id:recovery-id'].u['2025-11-01'].fixture[0] = 1e20;
        old.state.legacy.messageCount = 1e20;
        old.snapshot.sessions[0].u['2025-11-01'].fixture[0] = Number.MAX_SAFE_INTEGER;
        old.snapshot.legacy.messageCount = Number.MAX_SAFE_INTEGER;
        save(statePath, old.state); save(snapshotPath, old.snapshot);
      }
      if (name === 'markerless-legacy-missing') {
        old.state.legacy = {}; save(statePath, old.state);
      }
      if (name === 'markerless-order') {
        const entry = old.state.sessions['id:recovery-id']; entry.sourcePath = '/different/internal/path'; entry.sourceRev = 'different';
        entry.u['2025-11-01'].other = [1, 2, 3, 4];
        old.snapshot.sessions[0].u['2025-11-01'] = { other: [1, 2, 3, 4], fixture: [10, 0, 0, 0] };
        old.snapshot.summary.generatedAt = 7; save(statePath, old.state); save(snapshotPath, old.snapshot);
      }
      const conflict = name.includes('conflict');
      if (conflict) {
        old.state.sessions['id:recovery-id'].u['2025-11-01'].fixture[0] = 55;
        if (name === 'markerless-empty-conflict') old.snapshot.sessions = [];
        save(statePath, old.state); save(snapshotPath, old.snapshot);
      }
      fs.unlinkSync(file); const stateBefore = bytes(statePath), snapshotBefore = bytes(snapshotPath);
      host = await start();
      const current = await host.complete('');
      if (conflict) {
        assert.equal(current.grandTotal, 10, 'ambiguous old files continue serving last snapshot');
        assert.equal(current.partial, true); assert.match(current.warnings.join('\n'), /冲突/);
        await host.complete(); await host.complete('');
        assert.equal(bytes(statePath), stateBefore, 'normal/forced refresh cannot modify conflicting ledger');
        assert.equal(bytes(snapshotPath), snapshotBefore, 'normal/forced refresh cannot modify conflicting snapshot');
        const upgrade = await host.call('/api/usage-stats/cards/upgrade', '', { family: 'gpt', tier: 'bronze' });
        assert.equal(upgrade.status, 409); assert.equal(upgrade.json.error, 'recovery-conflict');
        assert.equal(fs.existsSync(path.join(cache, 'usage-stats-cards.json')), false);
      } else {
        const expected = name === 'markerless-order' ? 20 : name === 'markerless-count-saturation' ? Number.MAX_SAFE_INTEGER : 10;
        assert.equal((await host.complete()).grandTotal, expected, 'normalized equivalent files can refresh');
        assert.equal(json(statePath).ledgerComplete, true);
        assert.equal(json(statePath).ledgerGeneration, json(snapshotPath).generation);
      }
    } else if (name === 'only-ledger' || name === 'only-snapshot') {
      fs.unlinkSync(name === 'only-ledger' ? snapshotPath : statePath); fs.unlinkSync(file);
      host = await start(); assert.equal((await host.complete('')).grandTotal, 10);
      assert.ok(fs.existsSync(statePath)); assert.ok(fs.existsSync(snapshotPath));
      assert.equal((await host.complete()).grandTotal, 10);
    } else if (name === 'full-empty-legacy') {
      const snapshot = json(snapshotPath); snapshot.snapshotKind = 'full'; snapshot.sessions = [];
      snapshot.legacy = { u: { '2025-11-01': { fixture: [10, 0, 0, 0] } }, t: {}, messageCount: 1, sessionCount: 1 };
      save(snapshotPath, snapshot); fs.unlinkSync(statePath); fs.unlinkSync(file);
      host = await start(); assert.equal((await host.complete()).grandTotal, 10, 'full empty sessions restores legacy ledger, not migration');
      assert.equal(json(statePath).legacy.u['2025-11-01'].fixture[0], 10);
    } else if (name === 'v3-markerless-cache-conflict') {
      const snapshot = json(snapshotPath); snapshot.sessions = [];
      snapshot.legacy = { u: { '2025-11-01': { fixture: [10, 0, 0, 0] } }, t: {}, messageCount: 1, sessionCount: 1 };
      delete snapshot.snapshotKind; delete snapshot.ledgerGeneration;
      save(snapshotPath, snapshot); save(statePath, { schema: 3, files: {} });
      save(path.join(cache, 'usage-stats-cache.json'), { ok: true, schemaVersion: 3, generatedAt: Date.now(), grandTotal: 25,
        sessionCount: 1, messageCount: 1, days: [{ date: '2025-11-01', turns: 1,
          byModel: [{ model: 'fixture', input: 25, output: 0, cacheRead: 0, cacheWrite: 0 }] }] });
      const oldState = bytes(statePath), oldSnapshot = bytes(snapshotPath);
      host = await start();
      const guarded = await host.complete(''); assert.equal(guarded.grandTotal, 10);
      assert.equal(guarded.partial, true); assert.match(guarded.warnings.join('\\n'), /冲突/);
      const refreshed = await host.complete('?refresh=1'); assert.equal(refreshed.grandTotal, 10);
      assert.equal(bytes(statePath), oldState); assert.equal(bytes(snapshotPath), oldSnapshot);
    } else if (name === 'v3-legacy-only' || name === 'v3-legacy-only-markerless') {
      fs.unlinkSync(snapshotPath);
      save(statePath, { schema: 3, files: {} });
      const cacheV3 = { ok: true, schemaVersion: 3, generatedAt: Date.now(), grandTotal: 25, sessionCount: 1, messageCount: 1,
        days: [{ date: '2025-11-01', turns: 1, byModel: [{ model: 'fixture', input: 25, output: 0, cacheRead: 0, cacheWrite: 0 }] }] };
      save(path.join(cache, 'usage-stats-cache.json'), cacheV3);
      host = await start(); assert.equal((await host.complete('')).grandTotal, 25);
      if (name === 'v3-legacy-only-markerless') {
        const oldSnapshot = json(snapshotPath); delete oldSnapshot.snapshotKind; delete oldSnapshot.ledgerGeneration; save(snapshotPath, oldSnapshot);
        host = await start(); assert.equal((await host.complete('')).grandTotal, 25);
      }
      const migrated = await host.complete(); assert.equal(migrated.grandTotal, 25, 'v3 migration keeps the 15-token residual when live source contributes 10');
      assert.equal(migrated.partial, false); assert.equal(json(snapshotPath).snapshotKind, 'full');
    } else if (name === 'checkpoint-timeout') {
      process.env.USAGE_STATS_SCAN_TIMEOUT_MS = '5000';
      fakeNow = originalNow(); Date.now = () => fakeNow;
      const extras = [];
      for (let i = 0; i < 3; i++) {
        const extra = path.join(sessions, `extra-${i}`, 'session.v4.jsonl');
        fs.mkdirSync(path.dirname(extra), { recursive: true });
        fs.writeFileSync(extra, JSON.stringify({ type: 'session', version: 4, id: `extra-${i}`, createdAt: 1761958800000, cwd: '/synthetic/project' }) + '\n' + JSON.stringify({ type: 'assistant/message', time: 1761958860000, data: { model: 'fixture', usage: { inputTokens: 5, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } } }) + '\n');
        extras.push(extra); delayedReads.add(extra);
      }
      const committedSnapshot = bytes(snapshotPath), checkpointWriteStart = writes.length;
      discoveryCount = 0;
      await host.call('/api/usage-stats', '?refresh=1');
      await settle();
      const observed = await host.call();
      assert.equal(observed.json.scan?.timedOut, true, 'timeout happens after a periodic checkpoint');
      assert.ok(writes.slice(checkpointWriteStart).some((write) => write.target === statePath), 'the slow timed scan exercised a periodic state checkpoint');
      assert.equal(discoveryCount, 1);
      assert.equal(bytes(snapshotPath), committedSnapshot, 'timed scan cannot publish a partial snapshot');
      assert.equal(json(statePath).ledgerGeneration, json(snapshotPath).generation, 'checkpoint preserves the unique ledger-to-snapshot generation link');
      assert.equal(json(statePath).ledgerComplete, true, 'checkpoint preserves complete ledger status');
      assert.equal(Object.keys(json(statePath).sessions).length, 1, 'timeout does not commit partial newly parsed sessions');
      fakeNow = null; Date.now = originalNow;
    } else if (name === 'rebuild-timeout') {
      fs.unlinkSync(snapshotPath);
      fault = (_key, target) => target === snapshotPath;
      process.env.USAGE_STATS_SCAN_TIMEOUT_MS = '0';
      discoveryCount = 0;
      host = await start();
      const failed = await host.call('/api/usage-stats', '?refresh=1'); assert.equal(failed.json.ok, false, 'failed rebuild is not published');
      for (let i = 0; i < 1000 && discoveryCount === 0; i++) await tick();
      assert.equal(discoveryCount, 1, 'forced retry actually starts the timeout scan');
      await settle();
      assert.equal(bytes(statePath), baselineState, 'timeout after failed rebuild cannot overwrite unique complete ledger');
      assert.equal(fs.existsSync(snapshotPath), false);
      fault = null; process.env.USAGE_STATS_SCAN_TIMEOUT_MS = '30000'; fs.unlinkSync(file);
      host = await start(); assert.equal((await host.complete()).grandTotal, 10);
    }
    // Generation-bound details use the same committed view as the summary.
    if (!name.includes('conflict') && name !== 'rebuild-timeout') {
      const current = (await host.call()).json;
      const detail = await host.call('/api/usage-stats/detail', '?' + new URLSearchParams({ generation: current.generation, from: '2025-11-01', to: '2025-11-01', model: 'fixture' }));
      assert.equal(detail.status, 200);
      assert.equal(detail.json.projects.reduce((sum, row) => sum + row.total, 0), current.grandTotal - (name === 'markerless-order' ? 10 : 0));
    }
    console.log('  ok ' + name);
  } finally {
    await settle();
    for (const key of ioNames) fsp[key] = original[key];
    Date.now = originalNow;
    syncBuiltinESMExports();
    assert.equal(path.dirname(tmp), os.tmpdir(), 'cleanup only synthetic temporary fixture');
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
