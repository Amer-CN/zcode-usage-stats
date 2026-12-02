/* 卡册等级门槛 adaptive-v1：家族归并、B/d/e、只允许逐级手动升级 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const core = await import(pathToFileURL(path.join(__dirname, '..', 'lib', 'tier-core.mjs')).href);
  const { familyOf, familyMetrics, eligibleIndex, checkUpgrade, normalizeCardState, buildCards, TIER_CODES } = core;

  let checks = 0;
  const check = (name, fn) => {
    fn();
    checks++;
    console.log('  ok  ' + name);
  };

  // n 天，每天 deepseek 用 ds、其他用 other
  const mkDays = (n, ds, other = 0, otherModel = 'glm-4.6') =>
    Array.from({ length: n }, (_, i) => {
      const byModel = [];
      if (ds) byModel.push({ model: 'deepseek-v4', total: ds });
      if (other) byModel.push({ model: otherModel, total: other });
      return { date: `2026-01-${String(i + 1).padStart(2, '0')}`, total: ds + other, byModel };
    });

  check('家族归并：前缀 / 供应商 / 后缀 / 未知家族', () => {
    assert.equal(familyOf('deepseek-v4-pro').key, 'deepseek');
    assert.equal(familyOf('[特价]DeepSeek-V3.2').key, 'deepseek');
    assert.equal(familyOf('openrouter/deepseek/deepseek-chat:free').key, 'deepseek');
    assert.equal(familyOf('glm-4.6').key, 'glm');
    assert.equal(familyOf('kimi-k2').key, 'kimi');
    assert.equal(familyOf('gpt-5-codex').key, 'gpt');
    assert.equal(familyOf('claude-opus-4').key, 'claude');
    assert.equal(familyOf('hy3-preview').key, 'hunyuan');
    assert.equal(familyOf('muse-large').key, 'muse');
    assert.equal(familyOf('').key, 'unknown');
  });

  check('B 取有用量日子的中位数；d 过滤 1% B 以下的日子', () => {
    const days = mkDays(10, 100, 0.5); // B=100.5，glm 每天 0.5 < 1.005
    const m = familyMetrics(days);
    assert.equal(m.base, 100.5);
    const glm = m.families.find((f) => f.key === 'glm');
    assert.equal(glm.activeDays, 0);
    assert.equal(m.families[0].key, 'deepseek');
    assert.equal(m.families[0].activeDays, 10);
  });

  check('多个 deepseek 模型同日合并为一个活跃日', () => {
    const days = [{ date: '2026-01-01', total: 10, byModel: [{ model: 'deepseek-v4', total: 5 }, { model: 'deepseek-chat', total: 5 }] }];
    const m = familyMetrics(days);
    assert.equal(m.families.length, 1);
    assert.equal(m.families[0].activeDays, 1);
    assert.equal(m.families[0].models.length, 2);
  });

  check('用量够但天数不够不能升（一次性灌量）', () => {
    const days = mkDays(6, 100);
    days.push({ date: '2026-02-01', total: 100000, byModel: [{ model: 'deepseek-v4', total: 100000 }] });
    const ds = familyMetrics(days).families[0];
    assert.ok(ds.equivDays > 150);
    assert.equal(ds.activeDays, 7);
    assert.equal(TIER_CODES[eligibleIndex(ds)], 'R');
  });

  check('天数够但等效天数不够不能升（偶尔用的副模型）', () => {
    const days = mkDays(100, 100, 2);
    const glm = familyMetrics(days).families.find((f) => f.key === 'glm');
    assert.equal(glm.activeDays, 100);
    assert.equal(TIER_CODES[eligibleIndex(glm)], 'N');
  });

  check('单模型持续用：90 天到不了 UR，150 天到 UR', () => {
    assert.equal(TIER_CODES[eligibleIndex(familyMetrics(mkDays(90, 100)).families[0])], 'SSR');
    assert.equal(TIER_CODES[eligibleIndex(familyMetrics(mkDays(150, 100)).families[0])], 'UR');
  });

  check('升级校验：只允许 +1 且达标', () => {
    const ds = familyMetrics(mkDays(150, 100)).families[0];
    assert.deepEqual(checkUpgrade('N', 'R', ds), { ok: true });
    assert.equal(checkUpgrade('N', 'SR', ds).reason, 'skip');
    assert.equal(checkUpgrade('SR', 'R', ds).reason, 'already');
    assert.equal(checkUpgrade('N', 'PR', ds).reason, 'unknown-tier');
    const small = familyMetrics(mkDays(10, 100)).families[0];
    assert.equal(checkUpgrade('R', 'SR', small).reason, 'not-eligible');
  });

  check('卡片视图：从 N 起步，标出可升级与只升不降', () => {
    const days = mkDays(20, 100);
    let view = buildCards(days, normalizeCardState(null));
    const ds = view.cards[0];
    assert.equal(ds.tier, 'N');
    assert.equal(ds.artwork, true);
    assert.equal(ds.eligible, 'SR');
    assert.equal(ds.next.tier, 'R');
    assert.equal(ds.next.ready, true);
    // 已升到 SSR 的家族，数据回落也保持 SSR
    view = buildCards(mkDays(3, 100), normalizeCardState({ families: { deepseek: { tier: 'SSR', history: [] } } }));
    assert.equal(view.cards[0].tier, 'SSR');
    assert.equal(view.cards[0].next.ready, false);
  });

  check('状态规整：非法等级 / 键 / 历史丢弃', () => {
    const s = normalizeCardState({ families: { deepseek: { tier: 'PR', history: [{ tier: 'R', at: 1 }, { tier: 'X', at: 2 }] }, '../x': { tier: 'R' } } });
    assert.equal(s.algorithm, 'adaptive-v1');
    assert.deepEqual(Object.keys(s.families), ['deepseek']);
    assert.equal(s.families.deepseek.tier, 'N');
    assert.equal(s.families.deepseek.history.length, 1);
  });

  check('原型名家族与非有限用量不污染结果', () => {
    const days = [{ date: '2026-01-01', total: 10, byModel: [{ model: 'constructor', total: 10 }, { model: 'x', total: Infinity }] }];
    const v = buildCards(days, normalizeCardState({ revision: 3, families: { constructor: { tier: 'R', history: [] } } }));
    assert.equal(v.revision, 3);
    assert.deepEqual(v.cards.map((c) => [c.key, c.tier]), [['constructor', 'R']]);
    assert.equal(buildCards(days, null).cards[0].tier, 'N');
  });

  check('空数据不崩溃', () => {
    const v = buildCards([], null);
    assert.equal(v.base, 0);
    assert.equal(v.cards.length, 0);
  });

  console.log(`tier-core: ${checks} checks passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
