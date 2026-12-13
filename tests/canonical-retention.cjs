// Canonical history retention and same-source revision integration checks.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const script = path.join(__dirname, 'persistence-recovery.cjs');
let failed = false;
for (const name of ['canonical-high-delete-low', 'canonical-same-path-revision']) {
  const result = spawnSync(process.execPath, [script, name], { stdio: 'inherit', timeout: 15000 });
  if (result.error) console.error(result.error);
  if (result.status !== 0) failed = true;
}
console.log(`canonical-retention: ${failed ? 'FAIL' : '2/2 cases passed'}`);
process.exitCode = failed ? 1 : 0;
