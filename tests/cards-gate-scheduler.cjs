const { spawnSync } = require('node:child_process');
const run = (command, label, extraEnv = {}) => {
  console.log(label);
  const result = spawnSync(command, { shell: true, stdio: 'inherit', env: { ...process.env, ...extraEnv } });
  if (result.error) { console.error(result.error); process.exit(result.status || 1); }
  if (result.status) process.exit(result.status);
};
run(process.env.CARD_GATE_BASE_CMD || 'node tests/cards-model-sync.cjs', 'BASE cards-model-sync');
if (process.env.SKIP_BROWSER) {
  console.log('SKIP BASE and REACT browser suites (SKIP_BROWSER)');
} else {
  run(process.env.CARD_GATE_BROWSER_CMD || 'node tests/cards-browser.cjs', 'BASE cards-browser', { REACT_DIR: '', CARD_REACT_DIR: '' });
  if (process.env.REACT_DIR || process.env.CARD_REACT_DIR) {
    if (process.env.CARD_REACT_DIR) run(process.env.CARD_GATE_REACT_CMD || 'node tests/cards-browser.cjs', 'REACT cards-browser', { CARD_REACT_DIR: process.env.CARD_REACT_DIR });
    for (const script of ['frontend-browser.cjs', 'upgrade-sweep-browser.cjs', 'model-mapping-browser.cjs']) {
      run(process.env.CARD_GATE_REACT_CMD || `node tests/${script}`, 'REACT ' + script);
    }
  } else console.log('SKIP REACT browser suites (REACT_DIR/CARD_REACT_DIR unset)');
}
