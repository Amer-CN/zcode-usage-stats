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
for (let i = 0; i < 150; i++) events.push({ type: 'assistant/message', seq: i, time: start + i * 86400000,
  data: { turn: i, step: i, message: { role: 'assistant', source: { provider: 'p', model: 'deepseek-v4' } }, usage: { inputTokens: 100 } } });
fs.writeFileSync(path.join(session, 'session.v4.jsonl'), events.map(JSON.stringify).join('\n') + '\n');
const entry = pathToFileURL(path.join(__dirname, '../lib/index.mjs')).href;
let serial = 0;
async function setup(rejection, noConnection = false) {
  const routes = new Map();
  const mod = await import(entry + '?cards=' + serial++);
  mod.apply({ webServer: { register(route) { routes.set(route.path, route); } },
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
  assert.equal(summary.cards.cards[0].tier, 'N');
  assert.equal(summary.cards.cards[0].eligible, 'UR');
  const url = '/api/usage-stats/cards/upgrade';
  assert.equal((await call(routes, url)).statusCode, 405);
  assert.equal((await call(routes, url, 'POST', {}, 'text/plain')).statusCode, 415);
  assert.equal((await call(routes, url, 'POST', '{')).statusCode, 400);
  assert.equal((await call(routes, url, 'POST', 'x'.repeat(4097))).statusCode, 413);
  assert.equal((await call(routes, url, 'POST', { family: 'absent', tier: 'R' })).statusCode, 404);
  assert.equal((await call(routes, url, 'POST', { family: 'deepseek', tier: 'UR' })).json.error, 'skip');
  const pair = await Promise.all([1, 2].map(() => call(routes, url, 'POST', { family: 'deepseek', tier: 'R' })));
  assert.deepEqual(pair.map((r) => r.statusCode).sort(), [200, 409]);
  const restarted = await setup();
  assert.equal((await call(restarted, '/api/usage-stats')).json.cards.cards[0].tier, 'R');
  assert.equal((await call(restarted, url, 'POST', { family: 'deepseek', tier: 'SR' })).statusCode, 200);
  const saved = JSON.parse(fs.readFileSync(path.join(process.env.USAGE_STATS_CACHE_DIR, 'usage-stats-cards.json')));
  assert.equal(saved.families.deepseek.history.length, 2);
  const asset = '/api/usage-stats/card-assets/deepseek-classic-cutout.png';
  const image = await call(routes, asset);
  assert.equal(image.statusCode, 200); assert.equal(image.headers['Content-Type'], 'image/png');
  assert.ok(image.body.length > 100000);
  assert.equal((await call(routes, asset, 'POST')).statusCode, 405);
  assert.equal((await call(routes, asset, 'HEAD')).body, undefined);
  for (const [name, type] of [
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
  ]) {
    const url = '/api/usage-stats/card-assets/' + name;
    assert.equal(routes.has(url), true, 'Claude 素材与许可有独立分发入口：' + name);
    const response = await call(routes, url);
    assert.equal(response.statusCode, 200, name);
    assert.equal(response.headers['Content-Type'], type, name);
    assert.ok(response.body.length > 0, name);
  }
  assert.equal(routes.has('/api/usage-stats/card-assets/../package.json'), false);
  for (const denied of [401, 403, 503]) {
    const fenced = await setup(denied);
    assert.equal((await call(fenced, asset)).statusCode, denied);
    assert.equal((await call(fenced, url, 'POST', {})).statusCode, denied);
  }
  assert.equal((await call(await setup(undefined, true), asset)).statusCode, 503);
  console.log('cards-host: PASS (manual upgrade / concurrency / restart / assets / auth)');
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => {
  // 后台扫描可能仍在写快照；临时目录清理失败不影响结论。
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {}
});
