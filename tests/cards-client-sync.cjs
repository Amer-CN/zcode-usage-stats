const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const generated = path.join(root, 'build/client.new.js');
const shipped = path.join(root, 'lib/client.js');
if (!fs.existsSync(generated) || !fs.existsSync(shipped)) {
  console.error('Client artifact check failed: missing build/client.new.js or lib/client.js');
  process.exit(1);
}
const normalize = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
if (normalize(generated) !== normalize(shipped)) {
  console.error('Client artifact check failed: lib/client.js differs from assembled build/client.new.js');
  process.exit(1);
}
console.log('Client artifact check: PASS (read-only)');
