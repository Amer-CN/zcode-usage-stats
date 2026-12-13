// Canonical history retention and same-source revision integration checks.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const script = path.join(__dirname, 'persistence-recovery.cjs');
let failed = false;
const cases = ['canonical-high-delete-low', 'canonical-snapshot-state-missing', 'canonical-snapshot-state-mismatch', 'canonical-snapshot-legacy-ver', 'canonical-same-version-size', 'canonical-same-version-mtime', 'canonical-fractional-mtime', 'canonical-same-version-path', 'canonical-same-path-revision'];
for (const name of cases) {
  const result = spawnSync(process.execPath, [script, name], { stdio: 'inherit', timeout: 15000 });
  if (result.error) console.error(result.error);
  if (result.status !== 0) failed = true;
}
console.log(`canonical-retention: ${failed ? 'FAIL' : `${cases.length}/${cases.length} cases passed`}`);
process.exitCode = failed ? 1 : 0;
