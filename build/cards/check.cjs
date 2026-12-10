const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { buildCards } = require('./build.cjs');
const root = path.resolve(__dirname, '../..');
const ref = path.join(__dirname, 'reference');
const failures = [];
const normalizeText = (value) => value.replace(/\r\n/g, '\n');
const digest = (file) => {
  const data = fs.readFileSync(file);
  const normalized = /\.(png|ttf)$/i.test(file) ? data : Buffer.from(normalizeText(data.toString('utf8')));
  return crypto.createHash('sha256').update(normalized).digest('hex');
};
const manifest = JSON.parse(fs.readFileSync(path.join(ref, 'manifest.json'), 'utf8'));
const referenceNames = fs.readdirSync(ref).filter((name) => name !== 'manifest.json').sort();
if (JSON.stringify(referenceNames) !== JSON.stringify(Object.keys(manifest.files).sort())) failures.push('build/cards/reference/manifest.json (file set)');
for (const [name, expected] of Object.entries(manifest.files)) {
  const source = path.join(ref, name);
  if (!fs.existsSync(source) || digest(source) !== expected) failures.push('build/cards/reference/' + name);
}
const rendered = buildCards({ write: false });
const allowPath = path.join(root, 'lib/card-assets.mjs');
if (!fs.existsSync(allowPath) || normalizeText(fs.readFileSync(allowPath, 'utf8')) !== normalizeText(rendered.allowlist)) {
  failures.push('lib/card-assets.mjs');
}
for (const [name, mime] of Object.entries(rendered.assets)) {
  const source = path.join(ref, name), deployed = path.join(root, 'assets/cards', name);
  if (!fs.existsSync(source)) { failures.push('build/cards/reference/' + name); continue; }
  if (mime === 'image/png' || mime === 'font/ttf') {
    if (!fs.existsSync(deployed) || !fs.readFileSync(source).equals(fs.readFileSync(deployed))) failures.push('assets/cards/' + name);
  } else if (!fs.existsSync(deployed) || normalizeText(fs.readFileSync(source, 'utf8')) !== normalizeText(fs.readFileSync(deployed, 'utf8'))) {
    failures.push('assets/cards/' + name);
  }
}
if (failures.length) {
  console.error('Card artifact check failed (read-only):\n' + [...new Set(failures)].map((file) => ' - ' + file).join('\n'));
  process.exitCode = 1;
} else console.log('Card artifact check: PASS (read-only)');
