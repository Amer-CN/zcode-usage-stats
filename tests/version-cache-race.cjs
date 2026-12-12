/* Deterministic version-cache initialization race regression. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { syncBuiltinESMExports } = require('node:module');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'version-cache-race-'));
process.env.DSH_HOME = path.join(tmp, 'home');
process.env.USAGE_STATS_CACHE_DIR = path.join(tmp, 'cache');
process.env.USAGE_STATS_SESSIONS_ROOT = path.join(tmp, 'sessions');
fs.mkdirSync(process.env.USAGE_STATS_CACHE_DIR, { recursive: true });

const originalReadFile = fsp.readFile;
const originalWriteFile = fsp.writeFile;
const originalFetch = global.fetch;
let releaseDiskRead;
let diskReadStarted;
let diskReadConsumed;
let persistWriteStarted;
let releasePersistWrite;
const diskGate = new Promise((resolve) => { releaseDiskRead = resolve; });
const diskStarted = new Promise((resolve) => { diskReadStarted = resolve; });
const diskConsumed = new Promise((resolve) => { diskReadConsumed = resolve; });
const persistGate = new Promise((resolve) => { releasePersistWrite = resolve; });
const persistStarted = new Promise((resolve) => { persistWriteStarted = resolve; });
let diskReads = 0;
let fetches = 0;
let readScenario = 'race';
let offline = false;
let announceSelfVersion;
const selfVersionRead = new Promise((resolve) => { announceSelfVersion = resolve; });

fsp.readFile = async (filename, ...args) => {
  if (String(filename).endsWith('usage-stats-version.json')) {
    diskReads += 1;
    if (readScenario === 'missing') throw Object.assign(new Error('missing fixture'), { code: 'ENOENT' });
    if (readScenario === 'malformed') return '{bad json';
    diskReadStarted();
    await diskGate;
    diskReadConsumed();
    return JSON.stringify({ checkedAt: 1, latest: '0.1.0', error: null, source: 'tags-atom' });
  }
  const result = await originalReadFile(filename, ...args);
  if (String(filename).endsWith('/package.json')) announceSelfVersion();
  return result;
};
fsp.writeFile = async (filename, ...args) => {
  if (String(filename).endsWith('usage-stats-version.json.tmp')) {
    persistWriteStarted();
    await persistGate;
  }
  return originalWriteFile(filename, ...args);
};
syncBuiltinESMExports();
global.fetch = async () => {
  fetches += 1;
  if (offline) throw new Error('synthetic offline');
  return { ok: true, json: async () => [{ name: 'v9.9.9' }] };
};

function response() {
  return { statusCode: 0, writeHead(status) { this.statusCode = status; }, end(body) { this.body = body; } };
}
function body(res) { return JSON.parse(res.body); }
const operations = [];
function request(route) {
  const operation = (async () => { const res = response(); await route.handler({ url: '/api/usage-stats/version' }, res); assert.equal(res.statusCode, 200); return body(res); })();
  operations.push(operation);
  return operation;
}
async function timeout(promise, label) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), 2000); })]); }
  finally { clearTimeout(timer); }
}

async function main() {
  const entry = pathToFileURL(path.join(__dirname, '../lib/index.mjs')).href;
  const mod = await import(`${entry}?version-cache-race=${Date.now()}`);
  const routes = new Map();
  mod.apply({ effect(acquire) { return acquire(); }, webServer: { register(route) { routes.set(route.path, route); } }, connection: { requestRejection() { return undefined; } } });
  const route = routes.get('/api/usage-stats/version');
  assert.ok(route, 'version route is registered');

  const first = request(route);
  await timeout(diskStarted, 'disk load did not start');
  assert.equal(diskReads, 1);
  assert.equal(fetches, 0, 'network must wait for shared disk load');
  await timeout(selfVersionRead, 'package version read did not finish');
  await new Promise((resolve) => setImmediate(resolve));
  const second = request(route);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(diskReads, 1, 'concurrent request must share disk load');
  assert.equal(fetches, 0, 'second request must not bypass disk load');
  releaseDiskRead();
  await timeout(diskConsumed, 'disk load did not finish');
  await timeout(persistStarted, 'version persist did not start');
  releasePersistWrite();
  const [firstResult, secondResult] = await timeout(Promise.all([first, second]), 'concurrent requests hung');
  assert.equal(firstResult.latest, '9.9.9');
  assert.equal(secondResult.latest, '9.9.9');
  assert.equal(firstResult.source, 'tags-api');
  assert.equal(secondResult.source, 'tags-api');
  assert.equal(fetches, 1, 'both requests share one network refresh');
  const cached = await timeout(request(route), 'cached request hung');
  assert.equal(cached.latest, '9.9.9');
  assert.equal(cached.source, 'tags-api');
  assert.equal(fetches, 1);
  console.log(`version-cache-race: PASS (diskReads=${diskReads}, fetches=${fetches})`);

  for (const scenario of ['missing', 'malformed']) {
    for (const networkFailure of [false, true]) {
      readScenario = scenario; offline = networkFailure; diskReads = 0; fetches = 0;
      const freshModule = await import(`${entry}?version-${scenario}-${networkFailure}`);
      const fixtureRoutes = new Map();
      freshModule.apply({ effect(acquire) { return acquire(); }, webServer: { register(item) { fixtureRoutes.set(item.path, item); } }, connection: { requestRejection() { return undefined; } } });
      const fixtureRoute = fixtureRoutes.get('/api/usage-stats/version');
      const results = await timeout(Promise.all([request(fixtureRoute), request(fixtureRoute)]), `${scenario} cache request hung`);
      for (const result of results) {
        assert.equal(result.latest, networkFailure ? null : '9.9.9');
        assert.equal(result.source, networkFailure ? null : 'tags-api');
        assert.equal(Boolean(result.error), networkFailure);
      }
      assert.equal(diskReads, 1, 'failed disk initialization is still shared');
      assert.equal(fetches, networkFailure ? 2 : 1, 'one shared refresh, including Atom fallback on API failure');
      const cachedResult = await timeout(request(fixtureRoute), 'fallback cached request hung');
      assert.equal(cachedResult.latest, networkFailure ? null : '9.9.9');
      assert.equal(fetches, networkFailure ? 2 : 1);
      console.log(`version-cache-${scenario} ${networkFailure ? 'offline' : 'online'}: PASS`);
    }
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  releaseDiskRead?.(); releasePersistWrite?.();
  await timeout(Promise.allSettled(operations), 'request cleanup hung');
  fsp.readFile = originalReadFile; fsp.writeFile = originalWriteFile; syncBuiltinESMExports(); global.fetch = originalFetch;
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
});
