const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createFixture, peer } = require('./helpers/auth-fixture.cjs');
const fixture = createFixture();
let serial = 0;
async function mount(connection) {
  const routes = new Map();
  const cleanups = [];
  const plugin = await import(fixture.entry + '?auth=' + serial++);
  plugin.apply({ connection,
    effect(acquire) { const release = acquire(); cleanups.push(release); return release; },
    webServer: { register(route) { routes.set(route.path, route); return () => routes.delete(route.path); } },
  });
  return { routes, dispose() { for (const release of cleanups.reverse()) release(); } };
}
async function call(route, caller, method = 'GET') {
  const response = { statusCode: 200, body: '', writeHead(status, headers) { this.statusCode = status; this.headers = headers; },
    end(body) { this.body = body; } };
  await route.handler({ url: route.path, method, headers: {} }, response, caller);
  return response;
}

test('admitted owner accesses every API and asset without removed requestRejection', async () => {
  const host = await mount({ admit() { throw new Error('must not authenticate twice'); } });
  try {
    const expected = new Map([
      ['/api/usage-stats', 200], ['/api/usage-stats/version', 200],
      ['/api/usage-stats/cards/upgrade', 405], ['/api/usage-stats/cards/model-family', 405],
      ['/api/usage-stats/detail', 409], ['/api/usage-stats/detail/sessions', 409], ['/api/usage-stats/insights', 409],
    ]);
    for (const endpoint of expected.keys()) assert.ok(host.routes.has(endpoint), endpoint);
    assert.ok(host.routes.has('/api/usage-stats/card-assets/claude-mark.svg'));
    for (const route of host.routes.values()) {
      const response = await call(route, peer());
      assert.equal(response.statusCode, expected.get(route.path) ?? 200, route.path);
      if (route.path === '/api/usage-stats') assert.equal(JSON.parse(response.body).generation, 'synthetic-auth');
    }
  } finally { host.dispose(); }
});

test('protected route policy is explicit for all APIs and assets', async () => {
  const host = await mount({});
  try { for (const route of host.routes.values()) assert.equal(route.auth, 'required', route.path); }
  finally { host.dispose(); }
});

test('non-owner and revoked peers cannot read or write even when legacy auth would allow', async () => {
  const host = await mount({ requestRejection() { throw new Error('must not downgrade an admitted peer'); } });
  try {
    for (const route of host.routes.values()) {
      for (const [caller, status] of [[peer('guest'), 403], [peer('owner', true), 401], [{ principal: { kind: 'owner' } }, 401], [{}, 403], [null, 403]]) {
        assert.equal((await call(route, caller, 'POST')).statusCode, status, route.path);
      }
    }
  } finally { host.dispose(); }
});

test('legacy trust refusal and fail-closed missing authentication remain intact', async () => {
  for (const status of [401, 403, 503, undefined]) {
    const host = await mount({ requestRejection() { return status; } });
    try { assert.equal((await call(host.routes.get('/api/usage-stats/cards/upgrade'))).statusCode, status ?? 405); }
    finally { host.dispose(); }
  }
  const host = await mount(undefined);
  try { for (const route of host.routes.values()) assert.equal((await call(route)).statusCode, 503); }
  finally { host.dispose(); }
});
test.after(() => fixture.cleanup());
