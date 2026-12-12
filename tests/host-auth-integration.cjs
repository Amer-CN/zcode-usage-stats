// Opt-in installed-runtime test: DSH Electron with ELECTRON_RUN_AS_NODE=1.
// Uses the actual WebServer + Connection, a temporary profile and own credential.
const assert = require('node:assert/strict');
const path = require('node:path');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { createFixture } = require('./helpers/auth-fixture.cjs');

async function main() {
  const anchor = process.env.DSH_TEST_INSTALL_DIR;
  assert.ok(anchor || process.env.DSH_TEST_NODE_MODULES, 'DSH_TEST_INSTALL_DIR points at the installed DSH package');
  const installed = (name) => anchor
    ? require(require.resolve('@deepseek-ai/' + name, { paths: [anchor] }))
    : require(path.join(process.env.DSH_TEST_NODE_MODULES, '@deepseek-ai', name));
  const { Context } = installed('cordis');
  const { WebServer } = installed('dsh-host-webserver');
  const connection = installed('dsh-client-connection');
  const fixture = createFixture();
  const root = new Context();
  try {
    await root.plugin(WebServer, { host: '127.0.0.1', port: 0 });
    await root.plugin(connection);
    const plugin = await import(fixture.entry + '?installed-auth');
    const cookie = 'synthetic-usage-auth=' + randomUUID();
    let usage, owner, guest, authentications = 0;
    await root.inject(['connection', 'connection.authentication', 'webServer'], (ctx) => {
      owner = ctx.connection.createPeer({ principal: { kind: 'owner' } });
      guest = ctx.connection.createPeer({ principal: { kind: 'synthetic-guest' } });
      ctx['connection.authentication'].register({ authenticate(request) {
        authentications++;
        if (request.headers.cookie !== cookie) return undefined;
        return request.headers['x-synthetic-guest'] === '1' ? guest : owner;
      } });
      usage = ctx.plugin(plugin);
    });
    await usage;
    const port = root.webServer.port;
    async function request(endpoint, extra = {}, method = 'GET') {
      return await new Promise((resolve, reject) => {
        const req = http.request({ hostname: '127.0.0.1', port, path: endpoint, method,
          headers: { host: '127.0.0.1:' + port, cookie, ...extra } }, (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (part) => { body += part; });
          res.on('error', reject);
          res.on('end', () => resolve({ status: res.statusCode, body }));
        });
        req.setTimeout(3000, () => req.destroy(new Error('synthetic request timed out')));
        req.on('error', reject);
        req.end();
      });
    }
    for (const [endpoint, status] of [
      ['/api/usage-stats', 200], ['/api/usage-stats/version', 200],
      ['/api/usage-stats/cards/upgrade', 405], ['/api/usage-stats/cards/model-family', 405],
      ['/api/usage-stats/detail', 409], ['/api/usage-stats/detail/sessions', 409], ['/api/usage-stats/insights', 409],
      ['/api/usage-stats/card-assets/claude-mark.svg', 200],
    ]) {
      const before = authentications;
      const res = await request(endpoint);
      assert.equal(res.status, status, endpoint + ': ' + res.body);
      assert.equal(authentications - before, 1, 'one source/credential admission per request');
      if (endpoint === '/api/usage-stats') assert.equal(JSON.parse(res.body).generation, 'synthetic-auth');
      if (endpoint.includes('claude-mark.svg')) assert.match(res.body, /<svg/);
    }
    for (const endpoint of ['/api/usage-stats', '/api/usage-stats/cards/upgrade', '/api/usage-stats/card-assets/claude-mark.svg']) {
      assert.equal((await request(endpoint, { cookie: '' }, 'POST')).status, 401, 'anonymous cannot read or write');
      assert.equal((await request(endpoint, { origin: 'https://untrusted.example' }, 'POST')).status, 403, 'cross-origin refused');
      assert.equal((await request(endpoint, { host: 'untrusted.example' }, 'POST')).status, 403, 'DNS-rebinding authority refused');
      assert.equal((await request(endpoint, { 'x-synthetic-guest': '1' }, 'POST')).status, 403, 'authenticated non-owner refused');
    }
    assert.equal((await request('/api/usage-stats/cards/upgrade', {}, 'POST')).status, 415, 'owner reaches existing JSON/content-type guard');
    await usage.dispose();
    assert.equal((await request('/api/usage-stats')).status, 404, 'unload releases the plugin route');
    await owner.dispose();
    assert.equal((await request('/api/usage-stats')).status, 401, 'revoked credential refused even on the remaining API prefix');
    console.log('host-auth-integration: PASS (installed WebServer + Connection, owner / no cookie / source / guest / revoked / disposal)');
  } finally {
    await root.fiber.dispose();
    await fixture.cleanup();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
