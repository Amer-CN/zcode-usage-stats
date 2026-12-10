/* Atomic persistence never overwrites an existing state file after replace failure. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
(async () => {
  const { atomicWrite } = await import(pathToFileURL(path.join(__dirname, '../lib/index.mjs')).href);
  assert.equal(typeof atomicWrite, 'function', 'atomicWrite is testable at its I/O boundary');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atomic-write-safe-'));
  const target = path.join(dir, 'usage-stats-cards.json');
  const temp = target + '.tmp';
  fs.writeFileSync(target, '{"revision":7,"modelFamilies":{"hungerg":"step"}}');
  const renameError = Object.assign(new Error('target busy'), { code: 'EPERM' });
  await assert.rejects(atomicWrite(target, '{"revision":8}', {
    mkdir: (...args) => fs.promises.mkdir(...args),
    writeFile: (...args) => fs.promises.writeFile(...args),
    rename: async () => { throw renameError; },
  }), /target busy/);
  assert.equal(fs.readFileSync(target, 'utf8'), '{"revision":7,"modelFamilies":{"hungerg":"step"}}', 'existing state is not truncated on rename failure');
  assert.equal(fs.readFileSync(temp, 'utf8'), '{"revision":8}', 'the new candidate stays separate and recoverable');
  await atomicWrite(target, '{"revision":9}', {
    mkdir: (...args) => fs.promises.mkdir(...args),
    writeFile: (...args) => fs.promises.writeFile(...args),
    rename: (...args) => fs.promises.rename(...args),
  });
  assert.equal(fs.readFileSync(target, 'utf8'), '{"revision":9}', 'a successful atomic rename publishes the new state');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('atomic-write: PASS (rename failure preserves prior file / successful replacement publishes new state)');
})().catch((error) => { console.error(error); process.exitCode = 1; });
