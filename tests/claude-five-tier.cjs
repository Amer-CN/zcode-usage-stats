const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '../build/cards/reference');
const page = fs.readFileSync(path.join(root, 'claude-tiers.html'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'card-tiers.css'), 'utf8');
const core = fs.readFileSync(path.join(root, 'model-card-core.js'), 'utf8');
const spine = fs.readFileSync(path.join(root, 'archive-spine-v5.js'), 'utf8');
const portrait = fs.readFileSync(path.join(root, 'claude-apprentice-cutout.png'));
const required = (condition, message) => assert.ok(condition, message);
const tiers = [...page.matchAll(/data-display-tier="([A-Z]+)"/g)].map((match) => match[1]);

required(JSON.stringify(tiers) === JSON.stringify(['N', 'R', 'SR', 'SSR', 'UR']), `expected one same-page N→R→SR→SSR→UR comparison, found ${tiers.join(', ')}`);
required((core.match(/data-card-unit=/g) || []).length === 0, 'cards must be mounted by the existing tier renderer rather than hard-coded markup');
required(/art: 'claude-apprentice-cutout\.png', width: 941, height: 1672, face: '0\.50584485 0\.11901914 0\.05844846 0\.03588517'/.test(core), 'approved cutout dimensions and face coordinates must remain bound to Claude');
required(require('node:crypto').createHash('sha256').update(portrait).digest('hex') === '7b75520c07d14e575358a6d7cf4054a08110813fcdbc60bcddca629f0642bd30', 'portrait must match the approved user-supplied transparent PNG');
required(/nickname: '大小姐'/.test(core), 'approved Claude nickname must remain 大小姐');
required(/\.original-scale-study\[data-model="claude"\]\s*\{[^}]*--art-left:\s*-39\.557067px;[^}]*--art-top:\s*-10\.573433px;[^}]*--art-width:\s*418\.2px;[^}]*--art-height:\s*743\.071626px;[^}]*\}/s.test(styles), 'all Claude tiers must share the approved B character geometry');
required(/--art-rest-sampling:\s*1\.2872/.test(styles), 'all tiers must preserve B raster sampling geometry');
required(/\.original-scale-study\[data-model="claude"\]\[data-display-tier="UR"\] \.character-art\s*\{[^}]*mask-image:\s*linear-gradient\(to right, transparent 3px, #000 12px, #000 calc\(100% - 12px\), transparent calc\(100% - 3px\)\)/s.test(styles), 'UR must retain B feather edge');
required(!/\.original-scale-study\[data-model="claude"\]\s+\.character-art\s*\{[^}]*mask-image:/s.test(styles), 'low tiers must not inherit feather masking');
required((spine.match(/boundary:viewport\.roundedBox\(10,10,330,466,9\),printBehindArt:true/g) || []).length === 4, 'N–SSR must all retain the contained art window and frame-after-art order');
required(/N:Object\.freeze\(\{code:'N'[^]*?flat:true/s.test(spine), 'N must remain flat');
required(/profile\.code==='UR'\?viewport\.CLAUDE_UR_HEM:profile\.boundary/.test(spine), 'only UR may use the approved hem boundary');

console.log(`PASS_CLAUDE_FIVE_TIER_CONFORMANCE: ${tiers.join(' → ')}, shared original cutout/B geometry, contained lower tiers and UR-only feather`);
