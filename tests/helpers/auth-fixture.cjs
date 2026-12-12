const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { syncBuiltinESMExports } = require('node:module');

// A fresh published synthetic snapshot avoids scanning or contacting updates.
function createFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-auth-'));
  const cache = path.join(tmp, 'cache');
  fs.mkdirSync(cache, { recursive: true });
  Object.assign(process.env, {
    DSH_HOME: path.join(tmp, 'home'), USAGE_STATS_CACHE_DIR: cache,
    USAGE_STATS_SESSIONS_ROOT: path.join(tmp, 'sessions'), USAGE_CACHE: '',
  });
  const generatedAt = Date.now();
  fs.writeFileSync(path.join(cache, 'usage-stats-snapshot.json'), JSON.stringify({
    schemaVersion: 1, generation: 'synthetic-auth', generatedAt,
    summary: { ok: true, schemaVersion: 4, generatedAt, days: [], totals: [] }, sessions: [], legacy: {},
  }));
  fs.writeFileSync(path.join(cache, 'usage-stats-version.json'), JSON.stringify({
    checkedAt: generatedAt, latest: '0.3.0', error: null, source: 'synthetic',
  }));
  const reads = new Set();
  const originalRead = fsp.readFile;
  fsp.readFile = (...args) => {
    const promise = originalRead(...args);
    reads.add(promise);
    promise.then(() => reads.delete(promise), () => reads.delete(promise));
    return promise;
  };
  syncBuiltinESMExports();
  return { cache, entry: pathToFileURL(path.join(__dirname, '../../lib/index.mjs')).href,
    async cleanup() {
      do {
        await Promise.allSettled([...reads]);
        await new Promise((resolve) => setImmediate(resolve));
      } while (reads.size);
      fsp.readFile = originalRead;
      syncBuiltinESMExports();
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    },
  };
}
function peer(kind = 'owner', aborted = false) {
  const controller = new AbortController();
  if (aborted) controller.abort();
  return { id: 'synthetic-peer', principal: { kind }, signal: controller.signal };
}
module.exports = { createFixture, peer };
