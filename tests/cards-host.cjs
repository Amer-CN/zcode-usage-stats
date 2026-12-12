/* 隔离临时 profile：手动升级、并发、重启持久化、静态白名单和信任栅栏。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Readable } = require('node:stream');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-host-'));
process.env.DSH_HOME = path.join(tmp, 'home');
process.env.USAGE_STATS_CACHE_DIR = path.join(tmp, 'cache');
const session = path.join(process.env.DSH_HOME, 'sessions', 'project', 'session');
fs.mkdirSync(session, { recursive: true });
const start = new Date(2026, 0, 1, 12).getTime();
const events = [{ type: 'session', version: 4, id: 'cards-test', createdAt: start, cwd: '/cards-test' }];
for (let i = 0; i < 150; i++) {
  const time = start + i * 86400000;
  events.push({ type: 'assistant/message', seq: i, time,
    data: { turn: i, step: i, message: { role: 'assistant', source: { provider: 'p', model: 'deepseek-v4' } }, usage: { inputTokens: 100 } } });
  if (i < 7) events.push({ type: 'assistant/message', seq: i + 150, time,
    data: { turn: i + 150, step: i + 150, message: { role: 'assistant', source: { provider: 'p', model: 'muse-large' } }, usage: { inputTokens: 100 } } });
}
for (let day = 0; day < 210; day++) {
  const time = start + (day + 150) * 86400000;
  for (const [model, inputTokens, offset] of [['openai/gpt-5.2', 40, 0], ['openai/o3', 30, 1]]) {
    const sequence = 1000 + day * 2 + offset;
    events.push({ type: 'assistant/message', seq: sequence, time,
      data: { turn: sequence, step: sequence, message: { role: 'assistant', source: { provider: 'openai', model } }, usage: { inputTokens } } });
  }
}
fs.writeFileSync(path.join(session, 'session.v4.jsonl'), events.map(JSON.stringify).join('\n') + '\n');
const entry = pathToFileURL(path.join(__dirname, '../lib/index.mjs')).href;
let serial = 0;
async function setup(rejection, noConnection = false) {
  const routes = new Map();
  const mod = await import(entry + '?cards=' + serial++);
  mod.apply({ effect(acquire) { return acquire(); }, webServer: { register(route) { routes.set(route.path, route); } },
    connection: noConnection ? undefined : { requestRejection() { return rejection; } } });
  return routes;
}
async function call(routes, url, method = 'GET', input, contentType = 'application/json') {
  const req = Readable.from(input === undefined ? [] : [typeof input === 'string' ? input : JSON.stringify(input)]);
  req.url = url; req.method = method; req.headers = { 'content-type': contentType };
  const res = { statusCode: 0, writeHead(status, headers) { this.statusCode = status; this.headers = headers; }, end(body) { this.body = body; } };
  await routes.get(url).handler(req, res);
  try { res.json = JSON.parse(String(res.body)); } catch {}
  return res;
}
(async () => {
  const routes = await setup();
  let summary;
  for (let i = 0; i < 300; i++) {
    summary = (await call(routes, '/api/usage-stats')).json;
    if (summary.ok && !summary.refreshing) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const deepseek = summary.cards.cards.find((card) => card.key === 'deepseek');
  const muse = summary.cards.cards.find((card) => card.models.length === 1 && card.models[0] === 'muse-large');
  const gpt = summary.cards.cards.find((card) => card.key === 'gpt');
  assert.equal(deepseek.tier, 'N');
  assert.equal(deepseek.eligible, 'UR');
  assert.equal(muse.artwork, false);
  assert.equal(muse.next.ready, true, 'muse meets the usage thresholds despite its unfinished card art');
  assert.equal(summary.cards.cards[0].key, 'deepseek', 'GPT fixtures preserve the existing DeepSeek usage ordering');
  assert.equal(summary.cards.base, 70, 'separate GPT days retain a hand-checked personal daily baseline');
  assert.ok(gpt, 'GPT and reasoning model usage appears as one family');
  assert.equal(summary.cards.cards.filter((card) => card.key === 'gpt').length, 1);
  assert.deepEqual(gpt.models, ['openai/gpt-5.2', 'openai/o3']);
  assert.equal(gpt.total, 14700, 'GPT and o3 usage contributes to the same retained family total');
  assert.equal(gpt.activeDays, 210, 'two GPT model names on one day count as one active day');
  assert.equal(gpt.equivDays, 210);
  assert.equal(gpt.artwork, true, 'the local GPT card art is ready instead of using the unfinished card back');
  assert.equal(gpt.tier, 'N', 'historical usage does not automatically upgrade the newly completed artwork');
  assert.equal(gpt.eligible, 'UR');
  assert.deepEqual(gpt.next, { tier: 'R', days: 7, equiv: 5, ready: true });
  const url = '/api/usage-stats/cards/upgrade';
  assert.equal((await call(routes, url)).statusCode, 405);
  assert.equal((await call(routes, url, 'POST', {}, 'text/plain')).statusCode, 415);
  assert.equal((await call(routes, url, 'POST', '{')).statusCode, 400);
  assert.equal((await call(routes, url, 'POST', 'x'.repeat(4097))).statusCode, 413);
  assert.equal((await call(routes, url, 'POST', { family: 'absent', tier: 'R' })).statusCode, 404);
  const blocked = await call(routes, url, 'POST', { family: muse.key, tier: 'R' });
  assert.equal(blocked.statusCode, 409);
  assert.equal(blocked.json.error, 'artwork-not-ready');
  assert.equal(blocked.json.cards.revision, summary.cards.revision, 'blocked artwork never writes a new revision');
  assert.equal(blocked.json.cards.cards.find((card) => card.key === muse.key).tier, 'N');
  assert.equal((await call(routes, url, 'POST', { family: 'deepseek', tier: 'UR' })).json.error, 'skip');
  const pair = await Promise.all([1, 2].map(() => call(routes, url, 'POST', { family: 'deepseek', tier: 'R' })));
  assert.deepEqual(pair.map((r) => r.statusCode).sort(), [200, 409]);
  const restarted = await setup();
  assert.equal((await call(restarted, '/api/usage-stats')).json.cards.cards[0].tier, 'R');
  assert.equal((await call(restarted, url, 'POST', { family: 'deepseek', tier: 'SR' })).statusCode, 200);
  const saved = JSON.parse(fs.readFileSync(path.join(process.env.USAGE_STATS_CACHE_DIR, 'usage-stats-cards.json')));
  assert.equal(saved.families.deepseek.history.length, 2);
  assert.equal((await call(restarted, url, 'POST', { family: 'gpt', tier: 'UR' })).json.error, 'skip', 'ready GPT artwork cannot skip intermediate tiers');
  for (const [index, tier] of ['R', 'SR', 'SSR', 'UR'].entries()) {
    const upgraded = await call(restarted, url, 'POST', { family: 'gpt', tier });
    assert.equal(upgraded.statusCode, 200, 'GPT manually upgrades to ' + tier);
    const upgradedGpt = upgraded.json.cards.cards.find((card) => card.key === 'gpt');
    assert.equal(upgradedGpt.tier, tier);
    assert.equal(upgradedGpt.artwork, true);
    assert.equal(upgradedGpt.total, 14700, 'upgrading GPT does not alter accumulated usage');
    assert.equal(upgradedGpt.next?.ready ?? null, index < 3 ? true : null);
  }
  const gptSaved = JSON.parse(fs.readFileSync(path.join(process.env.USAGE_STATS_CACHE_DIR, 'usage-stats-cards.json')));
  assert.deepEqual(gptSaved.families.gpt.history.map((entry) => entry.tier), ['R', 'SR', 'SSR', 'UR']);
  const gptReloaded = (await call(await setup(), '/api/usage-stats')).json.cards.cards.find((card) => card.key === 'gpt');
  assert.equal(gptReloaded.tier, 'UR', 'GPT earned tiers survive a fresh host registration');
  assert.equal(gptReloaded.next, null);
  const asset = '/api/usage-stats/card-assets/deepseek-classic-cutout.png';
  const image = await call(routes, asset);
  assert.equal(image.statusCode, 200); assert.equal(image.headers['Content-Type'], 'image/png');
  assert.ok(image.body.length > 100000);
  assert.equal((await call(routes, asset, 'POST')).statusCode, 405);
  assert.equal((await call(routes, asset, 'HEAD')).body, undefined);
  const cardAssets = [
    ['claude-apprentice-cutout.png', 'image/png'],
    ['claude-code-mascot.svg', 'image/svg+xml'],
    ['claude-mark.svg', 'image/svg+xml'],
    ['claude-mark-pattern.svg', 'image/svg+xml'],
    ['noto-serif-sc-daxiaojie-600.ttf', 'font/ttf'],
    ['SOURCE.claude.md', 'text/plain; charset=utf-8'],
    ['SOURCE.claude-mark.md', 'text/plain; charset=utf-8'],
    ['SOURCE.claude-mascot.md', 'text/plain; charset=utf-8'],
    ['SOURCE.nickname-font.md', 'text/plain; charset=utf-8'],
    ['LICENSE.NotoSerifSC.txt', 'text/plain; charset=utf-8'],
    ['LICENSE.claude-art.txt', 'text/plain; charset=utf-8'],
    ['claude-reading-room-mask.svg', 'image/svg+xml'],
    ['gpt-dragon-cutout.png', 'image/png'],
    ['gpt-openai-mark.svg', 'image/svg+xml'],
    ['gpt-openai-mark-pattern.svg', 'image/svg+xml'],
    ['gpt-openai-mark-foil.svg', 'image/svg+xml'],
    ['gpt-scale-engraving.svg', 'image/svg+xml'],
    ['noto-serif-sc-longniang-600.ttf', 'font/ttf'],
    ['SOURCE.gpt.md', 'text/plain; charset=utf-8'],
    ['SOURCE.gpt-mark.md', 'text/plain; charset=utf-8'],
    ['LICENSE.NotoSerifSC-GPT.txt', 'text/plain; charset=utf-8'],
  ];
  for (const [name, type] of cardAssets) {
    const assetUrl = '/api/usage-stats/card-assets/' + name;
    assert.equal(routes.has(assetUrl), true, '模型素材与许可有独立分发入口：' + name);
    const response = await call(routes, assetUrl);
    assert.equal(response.statusCode, 200, name);
    assert.equal(response.headers['Content-Type'], type, name);
    assert.ok(response.body.length > 0, name);
    assert.deepEqual(response.body, fs.readFileSync(path.join(__dirname, '../assets/cards', name)), name + ' returns the deployed asset bytes');
    const head = await call(routes, assetUrl, 'HEAD');
    assert.equal(head.statusCode, 200, name + ' HEAD status');
    assert.equal(head.headers['Content-Type'], type, name + ' HEAD MIME');
    assert.equal(head.body, undefined, name + ' HEAD omits the body');
    assert.equal((await call(routes, assetUrl, 'POST')).statusCode, 405, name + ' rejects POST');
  }
  assert.equal(routes.has('/api/usage-stats/card-assets/../package.json'), false);
  for (const denied of [401, 403, 503]) {
    const fenced = await setup(denied);
    assert.equal((await call(fenced, asset)).statusCode, denied);
    assert.equal((await call(fenced, url, 'POST', {})).statusCode, denied);
    for (const [name] of cardAssets) {
      const assetUrl = '/api/usage-stats/card-assets/' + name;
      assert.equal((await call(fenced, assetUrl)).statusCode, denied, name + ' keeps the ' + denied + ' trust fence');
      assert.equal((await call(fenced, assetUrl, 'HEAD')).statusCode, denied, name + ' HEAD keeps the ' + denied + ' trust fence');
    }
  }
  const disconnected = await setup(undefined, true);
  assert.equal((await call(disconnected, asset)).statusCode, 503);
  for (const [name] of cardAssets) {
    assert.equal((await call(disconnected, '/api/usage-stats/card-assets/' + name)).statusCode, 503, name + ' stays fenced without a host connection');
  }
  console.log('cards-host: PASS (GPT family usage / sequential upgrades / concurrency / restart / assets / auth)');
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => {
  // 后台扫描可能仍在写快照；临时目录清理失败不影响结论。
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
});
