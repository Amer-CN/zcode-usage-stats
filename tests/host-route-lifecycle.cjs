// Run plugin mount/unmount against a shared route registry, without a server.
// Optional CORDIS_TEST_ENTRY uses the installed Cordis Context instead of the
// standalone effect harness; on Desktop run it with Electron's ASAR-aware Node.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { syncBuiltinESMExports } = require('node:module');
const { test } = require('node:test');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'host-route-lifecycle-'));
process.env.DSH_HOME = path.join(tmp, 'home');
process.env.USAGE_STATS_CACHE_DIR = path.join(tmp, 'cache');
process.env.USAGE_STATS_SESSIONS_ROOT = path.join(tmp, 'sessions');
process.env.USAGE_STATS_NO_WORKERS = '1';
process.env.USAGE_CACHE = '';
const activeIO = new Set();
const originalReadFile = fsp.readFile;
fsp.readFile = (...args) => {
  const operation = originalReadFile(...args);
  activeIO.add(operation);
  operation.then(() => activeIO.delete(operation), () => activeIO.delete(operation));
  return operation;
};
syncBuiltinESMExports();
const Context = process.env.CORDIS_TEST_ENTRY ? require(process.env.CORDIS_TEST_ENTRY).Context : null;
const entry = pathToFileURL(path.join(__dirname, '../lib/index.mjs')).href;
let serial = 0;

function registry() {
  const routes = new Map();
  return { routes,
    register(route) {
      const key = route.kind + ':' + route.path;
      if (routes.has(key)) throw new Error('duplicate ' + key);
      routes.set(key, route);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        if (routes.get(key) === route) routes.delete(key);
      };
    },
  };
}

async function mount(table, rejection) {
  const plugin = await import(entry + '?route-lifecycle=' + serial++);
  const connection = { requestRejection() { return rejection; } };
  if (Context) {
    const root = new Context();
    root.provide('webServer', table);
    root.provide('connection', connection);
    const fiber = root.plugin(plugin);
    let activationError;
    try { await fiber; } catch (error) { activationError = error; }
    return { failed: Boolean(activationError), activationError, async dispose() { await root.fiber.dispose(); } };
  }
  const cleanups = [];
  const ctx = { webServer: table, connection, effect(acquire) {
    const cleanup = acquire();
    if (typeof cleanup === 'function') cleanups.push(cleanup);
    return cleanup;
  } };
  let disposed = false;
  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    for (const cleanup of cleanups.reverse()) await cleanup();
  };
  try { plugin.apply(ctx); return { failed: false, dispose }; }
  catch (activationError) { await dispose(); return { failed: true, activationError, dispose }; }
}

function pluginRoutes(table) {
  return [...table.routes.values()].filter((route) => route.path.startsWith('/api/usage-stats'));
}
async function settledIO() {
  while (activeIO.size) await Promise.allSettled([...activeIO]);
  await new Promise((resolve) => setImmediate(resolve));
  if (activeIO.size) return settledIO();
}

test('every API and asset route is released before repeated plugin mounts', async () => {
  const table = registry();
  const other = { kind: 'exact', path: '/unrelated', handler() {} };
  const releaseOther = table.register(other);
  let instance;
  try {
    for (let pass = 0; pass < 3; pass++) {
      instance = await mount(table, 403);
      assert.equal(instance.failed, false, 'plugin mounts without duplicate paths');
      const routes = pluginRoutes(table);
      const paths = new Set(routes.map((route) => route.path));
      for (const endpoint of ['/api/usage-stats', '/api/usage-stats/version', '/api/usage-stats/cards/upgrade',
        '/api/usage-stats/cards/model-family', '/api/usage-stats/detail', '/api/usage-stats/detail/sessions', '/api/usage-stats/insights']) {
        assert.ok(paths.has(endpoint), 'registered public API ' + endpoint);
      }
      assert.ok(paths.has('/api/usage-stats/card-assets/claude-mark.svg'), 'asset routes are owned too');
      const response = { statusCode: 0, end(body) { this.body = body; } };
      for (const route of routes) {
        await route.handler({ method: 'GET', url: route.path, headers: {} }, response);
        assert.equal(response.statusCode, 403, 'authentication stays before every handler');
      }
      await instance.dispose();
      await instance.dispose();
      instance = null;
      assert.equal(table.routes.size, 1, 'unmount releases all plugin routes');
      assert.equal(table.routes.get('exact:/unrelated'), other, 'unmount preserves foreign route ownership');
    }
  } finally { await instance?.dispose(); releaseOther(); await settledIO(); }
});

test('failed activation releases earlier API and asset registrations', async () => {
  const table = registry();
  const other = { kind: 'exact', path: '/api/usage-stats/version', handler() {} };
  const releaseOther = table.register(other);
  let failed, recovered;
  try {
    failed = await mount(table, 403);
    assert.equal(failed.failed, true, 'late occupied version route fails activation');
    assert.match(failed.activationError.message, /duplicate exact:\/api\/usage-stats\/version/);
    assert.equal(table.routes.size, 1, 'activation failure releases earlier acquisitions without an explicit unmount');
    await failed.dispose();
    assert.equal(table.routes.size, 1, 'failed plugin must not strand earlier API/asset routes');
    assert.equal(table.routes.get('exact:/api/usage-stats/version'), other, 'failure cleanup preserves the conflicting foreign route');
    releaseOther();
    recovered = await mount(table, 403);
    assert.equal(recovered.failed, false, 'clean retry activates after the foreign conflict is removed');
    await recovered.dispose();
    assert.equal(table.routes.size, 0);
  } finally { await failed?.dispose(); await recovered?.dispose(); releaseOther(); await settledIO(); }
});

test.after(async () => {
  await settledIO();
  fsp.readFile = originalReadFile;
  syncBuiltinESMExports();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  console.log('host-route-lifecycle mode: ' + (Context ? 'installed Cordis Context' : 'standalone effect harness'));
});
