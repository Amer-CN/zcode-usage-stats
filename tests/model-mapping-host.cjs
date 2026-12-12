/* Manual model-family mapping host route: exact IDs, revision, persistence, trust fence. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Readable } = require('node:stream');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'model-mapping-host-'));
const home = path.join(tmp, 'home'), cache = path.join(tmp, 'cache');
const session = path.join(home, 'sessions', 'project', 'session');
fs.mkdirSync(session, { recursive: true });
fs.mkdirSync(cache, { recursive: true });
process.env.DSH_HOME = home;
process.env.USAGE_STATS_CACHE_DIR = cache;
process.env.USAGE_STATS_SCAN_TIMEOUT_MS = '30000';
const start = new Date(2026, 0, 1, 12).getTime();
const models = [
  ['hungerg', 10],
  ['HungerG', 5],
  ['Step-3-preview', 20],
];
const events = [{ type: 'session', version: 4, id: 'mapping-session', createdAt: start, cwd: '/mapping' },
  ...models.map(([model, inputTokens], seq) => ({
    type: 'assistant/message', seq, time: start + seq * 60_000,
    data: { turn: seq, step: seq, message: { role: 'assistant', source: { provider: 'relay', model } }, usage: { inputTokens } },
  }))];
for (let day = 0; day < 7; day++) {
  events.push({ type: 'assistant/message', seq: 10 + day, time: start + day * 86400000,
    data: { turn: 10 + day, step: 10 + day, message: { role: 'assistant', source: { provider: 'relay', model: 'deepseek-v4' } }, usage: { inputTokens: 100 } } });
}
events.push({ type: 'assistant/message', seq: 20, time: start,
  data: { turn: 20, step: 20, message: { role: 'assistant', source: { provider: 'relay', model: '匿名模型' } }, usage: { inputTokens: 1 } } });
fs.writeFileSync(path.join(session, 'session.v4.jsonl'), events.map(JSON.stringify).join('\n') + '\n');
fs.writeFileSync(path.join(cache, 'usage-stats-cards.json'), JSON.stringify({ revision: 0, families: {
  hungerg: { tier: 'SR', history: [{ tier: 'R', at: 1 }, { tier: 'SR', at: 2 }] },
  step: { tier: 'R', history: [{ tier: 'R', at: 3 }] },
} }));

let serial = 0;
async function setup(rejection) {
  const routes = new Map();
  const mod = await import(pathToFileURL(path.join(__dirname, '../lib/index.mjs')).href + '?model-mapping=' + serial++);
  mod.apply({ effect(acquire) { return acquire(); }, webServer: { register(route) { routes.set(route.path, route); } },
    connection: { requestRejection() { return rejection; } } });
  return routes;
}
function makeResponse() {
  return { statusCode: 0, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers; }, end(body) { this.body = body || ''; } };
}
async function call(routes, route, method = 'GET', value, contentType = 'application/json') {
  const req = Readable.from(value === undefined ? [] : [typeof value === 'string' ? value : JSON.stringify(value)]);
  req.url = route; req.method = method; req.headers = { 'content-type': contentType };
  const res = makeResponse();
  await routes.get(route).handler(req, res);
  try { res.json = JSON.parse(res.body); } catch {}
  return res;
}
async function summary(routes) {
  for (let i = 0; i < 300; i++) {
    const response = await call(routes, '/api/usage-stats');
    if (response.json?.ok && !response.json.refreshing) return response.json;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('mapping host summary did not settle');
}

(async () => {
  const routes = await setup();
  const before = await summary(routes);
  assert.equal(routes.has('/api/usage-stats/cards/model-family'), true, 'register exact user mapping route');
  assert.equal(before.cards.cards.find((card) => card.models.length === 1 && card.models[0] === 'hungerg').total, 10, 'anonymous model remains separate before user choice');
  assert.equal(before.cards.cards.find((card) => card.key === 'step').total, 20, 'automatic Step usage remains in Step');
  assert.equal(before.totals.find((item) => item.model === 'hungerg').total, 10, 'exact original model total exists');
  assert.equal((await call(routes, '/api/usage-stats/cards/model-family')).statusCode, 405);
  assert.equal((await call(routes, '/api/usage-stats/cards/model-family', 'POST', {}, 'text/plain')).statusCode, 415);
  assert.equal((await call(routes, '/api/usage-stats/cards/model-family', 'POST', '{')).statusCode, 400);
  assert.equal((await call(routes, '/api/usage-stats/cards/model-family', 'POST', 'x'.repeat(4097))).statusCode, 413);
  assert.equal((await call(routes, '/api/usage-stats/cards/model-family', 'POST', { model: 'missing', family: 'step', revision: 0 })).json.error, 'unknown-model');
  assert.equal((await call(routes, '/api/usage-stats/cards/model-family', 'POST', { model: 'hungerg', family: 'made-up', revision: 0 })).json.error, 'unknown-family');
  assert.equal((await call(routes, '/api/usage-stats/cards/model-family', 'POST', { model: 'hungerg', family: 'step' })).json.error, 'invalid-request');

  const map = { model: 'hungerg', family: 'step', revision: before.cards.revision };
  const pair = await Promise.all([
    call(routes, '/api/usage-stats/cards/model-family', 'POST', map),
    call(routes, '/api/usage-stats/cards/model-family', 'POST', map),
  ]);
  assert.deepEqual(pair.map((response) => response.statusCode).sort(), [200, 409], 'concurrent same-revision saves serialize');
  const changed = pair.find((response) => response.statusCode === 200).json.cards;
  const step = changed.cards.find((card) => card.key === 'step');
  assert.equal(step.total, 30, 'manual hungerg usage and automatically recognized Step usage aggregate');
  assert.equal(step.tier, 'R', 'a legacy family shared by hungerg and HungerG cannot transfer its combined tier');
  assert.deepEqual(step.models, ['Step-3-preview', 'hungerg']);
  assert.equal(changed.cards.find((card) => card.models.length === 1 && card.models[0] === 'hungerg'), undefined);
  const after = await summary(routes);
  assert.equal(after.totals.find((item) => item.model === 'hungerg').total, 10, 'mapping leaves original totals intact');
  assert.equal(after.totals.find((item) => item.model === 'HungerG').total, 5, 'mapping is exact and case-sensitive');
  const saved = JSON.parse(fs.readFileSync(path.join(cache, 'usage-stats-cards.json'), 'utf8'));
  assert.equal(saved.modelFamilies.hungerg, 'step');
  assert.ok(saved.mappedModels.includes('hungerg'));
  assert.equal(saved.families.step.tier, 'R');

  const restartedRoutes = await setup();
  const restarted = await summary(restartedRoutes);
  assert.equal(restarted.cards.cards.find((card) => card.key === 'step').total, 30, 'mapping persists after host re-registration');
  assert.equal(restarted.cards.cards.find((card) => card.key === 'step').tier, 'R');
  const blockedUpgrade = await call(restartedRoutes, '/api/usage-stats/cards/upgrade', 'POST', { family: 'step', tier: 'SSR' });
  assert.equal(blockedUpgrade.statusCode, 409, 'a manually assigned family without artwork still cannot upgrade');
  assert.equal(blockedUpgrade.json.error, 'artwork-not-ready');

  const removed = await call(restartedRoutes, '/api/usage-stats/cards/model-family', 'POST', {
    model: 'hungerg', family: null, revision: restarted.cards.revision,
  });
  assert.equal(removed.statusCode, 200, 'removal is explicit null');
  assert.equal(removed.json.cards.cards.find((card) => card.models.length === 1 && card.models[0] === 'hungerg').total, 10, 'removal returns to automatic unmapped family');
  assert.equal(removed.json.cards.cards.find((card) => card.key === 'step').total, 20, 'remaining Step model stays mapped by its automatic rule');
  const removedState = JSON.parse(fs.readFileSync(path.join(cache, 'usage-stats-cards.json'), 'utf8'));
  assert.equal(removedState.modelFamilies.hungerg, undefined);
  assert.ok(removedState.mappedModels.includes('hungerg'), 'removed model remains marked as previously mapped');
  assert.equal(removedState.families.step.tier, 'R', 'removal never transfers or deletes previous target tier');

  const validStatePath = path.join(cache, 'usage-stats-cards.json');
  const beforeFailureBytes = fs.readFileSync(validStatePath, 'utf8');
  const temporaryWritePath = path.join(cache, 'usage-stats-cards.json.tmp');
  fs.mkdirSync(temporaryWritePath);
  const writeFailed = await call(restartedRoutes, '/api/usage-stats/cards/model-family', 'POST', {
    model: 'hungerg', family: 'step', revision: removed.json.cards.revision,
  });
  assert.equal(writeFailed.statusCode, 500, 'disk write failure is reported');
  assert.equal(fs.readFileSync(validStatePath, 'utf8'), beforeFailureBytes, 'write failure leaves saved state untouched');
  const failedSummary = await summary(restartedRoutes);
  assert.equal(failedSummary.cards.revision, removed.json.cards.revision, 'write failure leaves in-memory revision untouched');
  assert.equal(failedSummary.cards.mapping.models.find((row) => row.model === 'hungerg').manual, false);
  fs.rmdirSync(temporaryWritePath);
  const recovered = await call(restartedRoutes, '/api/usage-stats/cards/model-family', 'POST', {
    model: 'hungerg', family: 'glm', revision: failedSummary.cards.revision,
  });
  assert.equal(recovered.statusCode, 200, 'queue remains usable after a failed write');
  assert.equal(recovered.json.cards.cards.find((card) => card.key === 'glm').total, 10);
  assert.equal(recovered.json.cards.cards.find((card) => card.key === 'glm').tier, 'N', 'reassignment does not copy Step tier');

  const withUpgrade = await call(restartedRoutes, '/api/usage-stats/cards/upgrade', 'POST', { family: 'deepseek', tier: 'R' });
  assert.equal(withUpgrade.statusCode, 200);
  assert.equal(withUpgrade.json.cards.mapping.models.find((row) => row.model === 'hungerg').family.key, 'glm', 'upgrading a family preserves all manual mappings');
  const upgradeSaved = JSON.parse(fs.readFileSync(validStatePath, 'utf8'));
  assert.equal(upgradeSaved.modelFamilies.hungerg, 'glm');
  const upgradeReloaded = await summary(await setup());
  assert.equal(upgradeReloaded.cards.cards.find((card) => card.key === 'deepseek').tier, 'R');
  assert.equal(upgradeReloaded.cards.mapping.models.find((row) => row.model === 'hungerg').family.key, 'glm');

  const unicodeBytes = Buffer.from(JSON.stringify({ model: '匿名模型', family: 'step', revision: upgradeReloaded.cards.revision }));
  const unicodeRequest = Readable.from([...unicodeBytes].map((byte) => Buffer.from([byte])));
  unicodeRequest.url = '/api/usage-stats/cards/model-family'; unicodeRequest.method = 'POST';
  unicodeRequest.headers = { 'content-type': 'application/json' };
  const unicodeResponse = makeResponse();
  const unicodeRoutes = await setup();
  await unicodeRoutes.get('/api/usage-stats/cards/model-family').handler(unicodeRequest, unicodeResponse);
  assert.equal(unicodeResponse.statusCode, 200, 'multibyte model IDs remain exact even across incoming chunk boundaries');

  const corruptCache = path.join(tmp, 'corrupt-cache');
  fs.mkdirSync(corruptCache);
  fs.writeFileSync(path.join(corruptCache, 'usage-stats-cards.json'), '{');
  process.env.USAGE_STATS_CACHE_DIR = corruptCache;
  const corruptRoutes = await setup();
  const unreadable = await call(corruptRoutes, '/api/usage-stats/cards/model-family', 'POST', {
    model: 'hungerg', family: 'step', revision: 0,
  });
  assert.equal(unreadable.statusCode, 503, 'corrupt stored state is never replaced with an empty mapping');
  assert.equal(fs.readFileSync(path.join(corruptCache, 'usage-stats-cards.json'), 'utf8'), '{');
  process.env.USAGE_STATS_CACHE_DIR = cache;

  const fenced = await setup(401);
  const denied = await call(fenced, '/api/usage-stats/cards/model-family', 'POST', { model: 'hungerg', family: 'step', revision: 0 });
  assert.equal(denied.statusCode, 401, 'mapping writes retain the host trust fence');
  console.log('model-mapping-host: PASS (exact mapping / validation / revision / persistence / tier migration / removal / trust fence)');
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
});
