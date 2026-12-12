// No profile access or dependency installation. Resolve from the current DSH
// installation anchor inside its own (possibly ASAR-aware Electron) runtime.
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const executable = process.env.DSH_NODE_EXECUTABLE;
const installDir = process.env.DSH_INSTALL_DIR;
const required = process.env.DSH_COMPAT_REQUIRED === '1';

function run(script, args) {
  const result = spawnSync(executable, ['-e', script, '--', ...args], {
    cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 30000,
    maxBuffer: 1024 * 1024, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error || result.signal || result.status !== 0) {
    console.error('DSH compatibility: FAIL', result.error?.message || result.signal || result.status);
    process.exit(result.status > 0 ? result.status : 1);
  }
}

if (!executable && !installDir && !required) {
  console.log('SKIP DSH installed-runtime compatibility (DSH_NODE_EXECUTABLE / DSH_INSTALL_DIR unset)');
} else if (!executable || !installDir) {
  console.error('DSH compatibility: FAIL — provide both DSH_NODE_EXECUTABLE and DSH_INSTALL_DIR');
  process.exitCode = 1;
} else {
  const setup = [
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    'const installDir = process.argv[1];',
    "const manifest = JSON.parse(fs.readFileSync(path.join(installDir, 'package.json'), 'utf8'));",
    "if (manifest.name !== '@deepseek-ai/dsh' || typeof manifest.version !== 'string') throw new Error('Not a DSH installation anchor');",
    'process.env.DSH_TEST_INSTALL_DIR = installDir;',
    "process.env.CORDIS_TEST_ENTRY = require.resolve('@deepseek-ai/cordis', { paths: [installDir] });",
  ].join('\n');
  run(setup + "\nconsole.log('DSH installed runtime: ' + manifest.version);", [installDir]);
  for (const file of ['host-auth-integration.cjs', 'host-route-lifecycle.cjs']) {
    console.log('DSH installed suite: ' + file);
    run(setup + '\nrequire(process.argv[2]);', [installDir, path.join(__dirname, file)]);
  }
  console.log('DSH compatibility: PASS');
}
