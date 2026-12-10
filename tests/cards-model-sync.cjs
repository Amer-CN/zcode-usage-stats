const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');
const reference = path.join(root, 'build/cards/reference');
const read = (name) => fs.readFileSync(path.join(reference, name), 'utf8');
const canonicalBytes = (name, file) => {
  const data = fs.readFileSync(file);
  return /\.(png|ttf)$/.test(name) ? data : Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'));
};
const hash = (name) => crypto.createHash('sha256').update(canonicalBytes(name, path.join(reference, name))).digest('hex');

(async () => {
  const { ARTWORK_FAMILIES, familyOf, buildCards } = await import(pathToFileURL(path.join(root, 'lib/tier-core.mjs')).href);
  assert.deepEqual([...ARTWORK_FAMILIES], ['deepseek', 'claude', 'gpt']);
  const days = [{ date: '2026-12-08', total: 300, byModel: [
    { model: 'openai/gpt-5.2', total: 100 }, { model: 'relay/chatgpt-4o', total: 100 }, { model: 'claude-opus-4-6', total: 100 },
  ] }];
  assert.equal(familyOf('openai/gpt-5.2').key, 'gpt');
  const cards = buildCards(days, null).cards;
  assert.equal(cards.filter((card) => card.key === 'gpt').length, 1);
  assert.equal(cards.find((card) => card.key === 'gpt').artwork, true);
  assert.equal(cards.find((card) => card.key === 'claude').artwork, true);
  assert.equal(hash('claude-apprentice-cutout.png'), '7b75520c07d14e575358a6d7cf4054a08110813fcdbc60bcddca629f0642bd30');
  assert.equal(hash('gpt-dragon-cutout.png'), 'bcbf1ede56df90f77f25e6abfc1c9530ca06a0e38acaeff887c4223533516327');
  assert.equal(hash('claude-tier-parity.css'), '0186e259bbc3b2cfc46ee48dc25bd0e0d0558f1ddeed332e4bf40e756cab04ee');
  assert.equal(hash('gpt-tiers.css'), 'd62cd4cb259b2345a0fe1459884ebbf451201d2bc30176eb483d1f3e74f3c57a');
  const manifest = JSON.parse(read('manifest.json'));
  assert.deepEqual(Object.keys(manifest.files).sort(), fs.readdirSync(reference).filter((name) => name !== 'manifest.json').sort());
  for (const [name, expected] of Object.entries(manifest.files)) {
    const data = fs.readFileSync(path.join(reference, name));
    const bytes = /\.(png|ttf)$/.test(name) ? data : Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'));
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), expected, 'production manifest: ' + name);
  }
  const context = { window: {} };
  vm.runInNewContext(read('model-card-core.js'), context);
  const gpt = context.window.ModelCard.materialOf('gpt');
  assert.equal(gpt.art, 'gpt-dragon-cutout.png');
  assert.equal(gpt.width, 3072);
  assert.equal(gpt.height, 5504);
  assert.equal(gpt.nickname, '龙娘');
  assert.equal(context.window.ModelCard.materialOf('claude').nickname, '大小姐');
  const { css, runtime } = require('../build/cards/build.cjs').buildCards({ write: false });
  const { CARD_ASSETS } = await import(pathToFileURL(path.join(root, 'lib/card-assets.mjs')).href + '?model-sync');
  for (const name of ['claude-reading-room-mask.svg', 'gpt-dragon-cutout.png', 'gpt-openai-mark.svg',
    'gpt-openai-mark-pattern.svg', 'gpt-openai-mark-foil.svg', 'gpt-scale-engraving.svg',
    'noto-serif-sc-longniang-600.ttf', 'SOURCE.gpt.md', 'SOURCE.gpt-mark.md', 'LICENSE.NotoSerifSC-GPT.txt']) {
    assert.ok(CARD_ASSETS[name], 'asset is served: ' + name);
    assert.deepEqual(canonicalBytes(name, path.join(root, 'assets/cards', name)), canonicalBytes(name, path.join(reference, name)), 'published asset matches the reference: ' + name);
  }
  for (const name of ['claude-reading-room-mask.svg', 'gpt-openai-mark-foil.svg', 'gpt-scale-engraving.svg', 'noto-serif-sc-longniang-600.ttf']) {
    assert.ok(css.includes('/api/usage-stats/card-assets/' + name), 'CSS uses the host route: ' + name);
    assert.ok(!css.includes('url("' + name + '")'), 'no relative asset URL: ' + name);
  }
  assert.ok(runtime.includes('/api/usage-stats/card-assets/gpt-dragon-cutout.png'));
  assert.ok(runtime.indexOf('window.FullArtStudy=') < runtime.indexOf('delete root.dataset.claudeParityReady'));
  assert.ok(runtime.indexOf('delete root.dataset.claudeParityReady') < runtime.indexOf('const units='));
  assert.ok(runtime.includes('root.dataset.gptFinish = "aligned"'));
  assert.ok(runtime.includes('root.dataset.gptHierarchy = "quiet"'));
  assert.ok(css.includes('folio-room-press'));
  assert.ok(css.includes('data-gpt-hierarchy="quiet"'));
  assert.ok(!runtime.includes('gpt-obsidian-hall.svg'));
  console.log('cards-model-sync: PASS (GPT family / approved PNGs / Claude parity / bundled materials and host assets)');
})().catch((error) => { console.error(error); process.exitCode = 1; });
