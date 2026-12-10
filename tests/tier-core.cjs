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

  check('Claude 系列别名：Opus、Sonnet、Haiku 按独立词归并', () => {
    assert.equal(familyOf('Quick Opus 5.5 · quick2').key, 'claude');
    assert.deepEqual([
      'sonnet-preview-2026-01',
      'relay/Haiku 3.5:free',
      'anthropic.claude-opus-5-5',
      'opus',
      'Sonnet',
      'HAIKU',
    ].map((model) => familyOf(model).key), ['claude', 'claude', 'claude', 'claude', 'claude', 'claude']);
    assert.equal(familyOf('octopus-bridge-v1').label, 'octopus-bridge-v1');
    assert.equal(familyOf('sonnetary-v1').label, 'sonnetary-v1');
    assert.notEqual(familyOf('octopus-bridge-v1').key, familyOf('sonnetary-v1').key);
  });

  check('Claude 系列别名跨模型名合并用量、模型清单与活跃日', () => {
    const metrics = familyMetrics([
      { date: '2026-12-01', total: 100, byModel: [
        { model: 'Quick Opus 5.5 · quick2', total: 40 },
        { model: 'Sonnet Preview', total: 60 },
      ] },
      { date: '2026-12-02', total: 100, byModel: [
        { model: 'relay/Haiku 3.5:free', total: 100 },
      ] },
    ]);
    assert.deepEqual(metrics.families.map(({ key, total, activeDays, models }) => ({ key, total, activeDays, models })), [{
      key: 'claude', total: 200, activeDays: 2,
      models: ['Quick Opus 5.5 · quick2', 'Sonnet Preview', 'relay/Haiku 3.5:free'],
    }]);
  });

  check('新识别的别名迁移旧家族最高卡级与历史', () => {
    const days = [{ date: '2026-12-01', total: 200, byModel: [
      { model: 'Quick Opus 5.5 · quick2', total: 100 },
      { model: 'Sonnet', total: 100 },
    ] }];
    const saved = normalizeCardState({ families: {
      quick: { tier: 'R', history: [{ tier: 'R', at: 1 }] },
      sonnet: { tier: 'SR', history: [{ tier: 'R', at: 1 }, { tier: 'SR', at: 2 }] },
    } });
    const cards = buildCards(days, saved).cards;
    assert.deepEqual(cards.map((card) => [card.key, card.tier]), [['claude', 'SR']]);
    const migrated = core.preserveReclassifiedCardTiers(days, saved);
    assert.equal(migrated.families.claude.tier, 'SR');
    assert.deepEqual(migrated.families.claude.history, [{ tier: 'R', at: 1 }, { tier: 'SR', at: 2 }]);
    assert.equal(migrated.families.quick.tier, 'R');
    assert.equal(migrated.families.sonnet.tier, 'SR');
  });

  check('别名重分类同时兼容两代旧家族规则，保留最高卡级', () => {
    const days = [{ date: '2026-12-01', total: 100, byModel: [
      { model: 'deepseek/gemini-opus', total: 100 },
    ] }];
    const saved = normalizeCardState({ families: {
      deepseek: { tier: 'R', history: [{ tier: 'R', at: 1 }] },
      gemini: { tier: 'SSR', history: [{ tier: 'SSR', at: 3 }] },
    } });
    const migrated = core.preserveReclassifiedCardTiers(days, saved);
    assert.equal(migrated.families.claude.tier, 'SSR');
    assert.deepEqual(migrated.families.claude.history, [{ tier: 'R', at: 1 }, { tier: 'SSR', at: 3 }]);
    assert.equal(saved.families.claude, undefined, '不改变调用者的原状态');
    assert.equal(migrated.families.gemini.tier, 'SSR');
  });

  check('Claude 已有更高卡级仍合并旧别名升级历史', () => {
    const days = [{ date: '2026-12-01', total: 100, byModel: [
      { model: 'Quick Opus 5.5 · quick2', total: 100 },
    ] }];
    const saved = normalizeCardState({ families: {
      quick: { tier: 'R', history: [{ tier: 'R', at: 1 }] },
      claude: { tier: 'SR', history: [{ tier: 'SR', at: 2 }] },
    } });
    const migrated = core.preserveReclassifiedCardTiers(days, saved);
    assert.equal(migrated.families.claude.tier, 'SR');
    assert.deepEqual(migrated.families.claude.history, [{ tier: 'R', at: 1 }, { tier: 'SR', at: 2 }]);
    assert.deepEqual(core.preserveReclassifiedCardTiers(days, migrated), migrated, '重复读取迁移结果保持幂等');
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
    assert.equal(familyOf('muse-large').label, 'muse-large');
    assert.notEqual(familyOf('muse-large').key, familyOf('muse-preview').key);
    assert.equal(familyOf('').key, 'unknown');
  });

  check('精确模型优先于冲突供应商前缀，Claude 三支归同一家族', () => {
    assert.deepEqual([
      'deepseek/claude-sonnet-4-6',
      'gpt/claude-opus-4-6',
      'provider/claude-haiku-4-5',
    ].map((model) => familyOf(model).key), ['claude', 'claude', 'claude']);
    assert.equal(familyOf('provider/custom-model-v1').label, 'provider/custom-model-v1');
    assert.notEqual(familyOf('provider/custom-model-v1').key, familyOf('provider/custom-model-v2').key);
    assert.equal(familyOf('opus').key, 'claude');
    assert.equal(familyOf('sonnet').key, 'claude');
    assert.equal(familyOf('haiku').key, 'claude');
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

  check('Claude 模型共用一张已制作卡面，保留逐级手动升级和其他家族卡背', () => {
    const days = Array.from({ length: 150 }, (_, index) => ({
      date: new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
      total: 100,
      byModel: [
        { model: 'gpt/claude-opus-4-6', total: 50 },
        { model: 'deepseek/claude-sonnet-4-6', total: 20 },
        { model: 'claude-haiku-4-5', total: 10 },
        { model: 'glm-4.6', total: 20 },
      ],
    }));
    let view = buildCards(days, null);
    assert.deepEqual(view.cards.map((card) => [card.key, card.artwork]), [['claude', true], ['glm', false]]);
    assert.equal(view.cards[0].tier, 'N');
    assert.equal(view.cards[0].total, 12000);
    assert.deepEqual(view.cards[0].next, { tier: 'R', days: 7, equiv: 5, ready: true });
    assert.equal(checkUpgrade('N', 'UR', view.cards[0]).reason, 'skip');
    view = buildCards(days, normalizeCardState({ families: { claude: { tier: 'R', history: [] } } }));
    assert.equal(view.cards[0].tier, 'R');
    assert.deepEqual(view.cards[0].next, { tier: 'SR', days: 15, equiv: 15, ready: true });
  });

  check('模型家族重分类时保留此前手动获得的最高等级', () => {
    const days = [{ date: '2026-12-01', total: 100, byModel: [{ model: 'deepseek/claude-sonnet-4-6', total: 100 }] }];
    const saved = normalizeCardState({ revision: 4, families: {
      deepseek: { tier: 'SSR', history: [{ tier: 'R', at: 1 }, { tier: 'SR', at: 2 }, { tier: 'SSR', at: 3 }] },
    } });
    const view = buildCards(days, saved);
    assert.deepEqual(view.cards.map((card) => [card.key, card.tier]), [['claude', 'SSR']]);
    const migrated = core.preserveReclassifiedCardTiers(days, saved);
    assert.equal(migrated.families.claude.tier, 'SSR');
    assert.deepEqual(migrated.families.claude.history, saved.families.deepseek.history);
    assert.equal(migrated.families.deepseek.tier, 'SSR', '源家族历史仍保留');
    const noDowngrade = buildCards(days, normalizeCardState({ families: {
      deepseek: { tier: 'SSR', history: [] }, claude: { tier: 'SR', history: [] },
    } }));
    assert.equal(noDowngrade.cards[0].tier, 'SSR', '新家族已有较低等级时也不覆盖成较低等级');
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
    assert.deepEqual(v.cards.map((c) => [c.key, c.tier]), [[familyOf('constructor').key, 'R']]);
    assert.equal(buildCards(days, null).cards[0].tier, 'N');
  });

  check('极大有限计数在家族累计与 B/d/e 中保持有限', () => {
    const view = familyMetrics([{ date: '2026-12-01', total: 1e308,
      byModel: [{ model: 'deepseek-v4', total: 1e308 }, { model: 'deepseek-chat', total: 1e308 }] }]);
    assert.equal(view.base, Number.MAX_SAFE_INTEGER);
    assert.equal(view.families[0].total, Number.MAX_SAFE_INTEGER);
    assert.ok(Number.isFinite(view.families[0].equivDays));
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
