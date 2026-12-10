/* Manual exact-model family mapping: no inference, safe family-tier migration. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

(async () => {
  const core = await import(pathToFileURL(path.join(__dirname, '..', 'lib', 'tier-core.mjs')).href);
  const { familyOf, familyMetrics, emptyCardState, normalizeCardState, buildCards, FAMILY_OPTIONS, setModelFamily } = core;
  let checks = 0;
  const check = (name, fn) => { fn(); checks++; console.log('  ok  ' + name); };

  check('人工映射优先且只命中大小写敏感的完整模型 ID', () => {
    const maps = { hungerg: 'step' };
    assert.equal(familyOf('hungerg', maps).key, 'step');
    assert.notEqual(familyOf('HungerG', maps).key, 'step');
    assert.notEqual(familyOf('hungerg-preview', maps).key, 'step');
    assert.notEqual(familyOf('HungerG', maps).key, familyOf('hungerg-preview', maps).key);
    assert.equal(familyOf('Step-3-preview', maps).key, 'step');
  });

  check('未知匿名名称只在手动映射后合并，原始模型清单仍分别可见', () => {
    const days = [{ date: '2026-12-01', total: 90, byModel: [
      { model: 'hungerg', total: 40 },
      { model: 'HungerG', total: 30 },
      { model: 'hungerg-preview', total: 20 },
    ] }];
    assert.deepEqual(familyMetrics(days).families.map(({ key, total, models }) => ({ key, total, models })), [
      { key: familyOf('hungerg').key, total: 40, models: ['hungerg'] },
      { key: familyOf('HungerG').key, total: 30, models: ['HungerG'] },
      { key: familyOf('hungerg-preview').key, total: 20, models: ['hungerg-preview'] },
    ]);
    assert.equal(new Set(familyMetrics(days).families.map(({ key }) => key)).size, 3, 'unidentified IDs never coalesce by shared first word');
    const mapped = familyMetrics(days, { hungerg: 'step' });
    assert.deepEqual(mapped.families.map(({ key, total, activeDays, models }) => ({ key, total, activeDays, models })), [
      { key: 'step', total: 40, activeDays: 1, models: ['hungerg'] },
      { key: familyOf('HungerG').key, total: 30, activeDays: 1, models: ['HungerG'] },
      { key: familyOf('hungerg-preview').key, total: 20, activeDays: 1, models: ['hungerg-preview'] },
    ]);
  });

  check('旧版共享匿名卡级不会复制给每个拆分后的精确模型', () => {
    const days = [{ date: '2026-12-01', total: 200, byModel: [
      { model: 'hungerg', total: 100 }, { model: 'hungerg-preview', total: 100 },
    ] }];
    const state = normalizeCardState({ families: {
      hungerg: { tier: 'SSR', history: [{ tier: 'SSR', at: 1 }] },
    } });
    const cards = buildCards(days, state).cards;
    assert.deepEqual(cards.map((card) => [card.models, card.tier]), [
      [['hungerg'], 'N'], [['hungerg-preview'], 'N'],
    ]);
  });

  check('映射面板不会被异常计数污染', () => {
    const view = buildCards([{ date: '2026-12-01', total: 100, byModel: [
      { model: 'hungerg', total: '10' }, { model: 'hungerg', total: Infinity }, { model: 'hungerg', total: -2 },
    ] }], null);
    assert.equal(view.mapping.models[0].total, 10);
    assert.equal(Number.isFinite(view.mapping.models[0].total), true);
  });

  check('目标家族列表只暴露真实家族且包含 Step', () => {
    assert.ok(FAMILY_OPTIONS.some(({ key, label }) => key === 'step' && label === 'Step'));
    assert.ok(FAMILY_OPTIONS.every(({ key }) => key !== 'unknown' && key !== '__proto__'));
  });

  check('mapping 视图显示原始 ID、自动归属、当前归属与手动标记', () => {
    const days = [{ date: '2026-12-01', total: 100, byModel: [
      { model: 'hungerg', total: 40 },
      { model: 'anthropic.claude-opus-5-5', total: 60 },
    ] }];
    const view = buildCards(days, normalizeCardState({ modelFamilies: { hungerg: 'step' }, mappedModels: ['hungerg'] }));
    assert.deepEqual(view.mapping.models.map(({ model, total, automatic, family, manual }) => ({ model, total, automatic, family, manual })), [
      { model: 'anthropic.claude-opus-5-5', total: 60,
        automatic: { key: 'claude', label: 'Claude', known: true }, family: { key: 'claude', label: 'Claude' }, manual: false },
      { model: 'hungerg', total: 40,
        automatic: { key: familyOf('hungerg').key, label: 'hungerg', known: false }, family: { key: 'step', label: 'Step' }, manual: true },
    ]);
    assert.equal(view.cards.find((card) => card.key === 'step').total, 40);
  });

  check('首次映射仅从单模型来源家族迁等级和历史，目标等级不降', () => {
    const days = [{ date: '2026-12-01', total: 100, byModel: [{ model: 'hungerg', total: 100 }] }];
    const original = normalizeCardState({ revision: 4, families: {
      hungerg: { tier: 'SR', history: [{ tier: 'R', at: 1 }, { tier: 'SR', at: 2 }] },
      step: { tier: 'R', history: [{ tier: 'R', at: 3 }] },
    } });
    const result = setModelFamily(days, original, 'hungerg', 'step');
    assert.equal(result.ok, true);
    assert.equal(result.state.revision, 5);
    assert.equal(result.state.families.step.tier, 'SR');
    assert.deepEqual(result.state.families.step.history, [
      { tier: 'R', at: 1 }, { tier: 'SR', at: 2 }, { tier: 'R', at: 3 },
    ]);
    assert.equal(result.state.families.hungerg.tier, 'SR', '来源历史保留');
    assert.equal(original.modelFamilies.hungerg, undefined, '输入状态不被原地修改');
  });

  check('首次映射不拆分共享匿名家族的等级', () => {
    const days = [{ date: '2026-12-01', total: 200, byModel: [
      { model: 'hungerg', total: 100 }, { model: 'hungerg-preview', total: 100 },
    ] }];
    const state = normalizeCardState({ families: {
      hungerg: { tier: 'SSR', history: [{ tier: 'SSR', at: 1 }] },
    } });
    const result = setModelFamily(days, state, 'hungerg', 'step');
    assert.equal(result.ok, true);
    assert.equal(result.state.families.step, undefined);
    assert.equal(result.state.families.hungerg.tier, 'SSR');
  });

  check('改配、撤销、重新添加都不转移既有家族等级', () => {
    const days = [{ date: '2026-12-01', total: 100, byModel: [{ model: 'hungerg', total: 100 }] }];
    let state = emptyCardState();
    let result = setModelFamily(days, state, 'hungerg', 'step');
    assert.equal(result.ok, true);
    state = normalizeCardState({ ...result.state, families: {
      ...result.state.families,
      step: { tier: 'SR', history: [{ tier: 'SR', at: 1 }] },
    } });
    result = setModelFamily(days, state, 'hungerg', 'glm');
    assert.equal(result.ok, true);
    assert.equal(result.state.families.glm, undefined, '旧 Step 等级不得转到 GLM');
    state = result.state;
    result = setModelFamily(days, state, 'hungerg', null);
    assert.equal(result.ok, true);
    assert.equal(result.state.modelFamilies.hungerg, undefined);
    assert.equal(result.state.families.step.tier, 'SR', '撤销不删除旧目标等级');
    result = setModelFamily(days, result.state, 'hungerg', 'step');
    assert.equal(result.ok, true);
    assert.equal(result.state.families.step.tier, 'SR', '重加只保留原目标已有等级，不从其他来源再搬级');
  });

  check('映射仅接受已观察模型、已存在厂商家族与有效模型名', () => {
    const days = [{ date: '2026-12-01', total: 1, byModel: [{ model: 'hungerg', total: 1 }] }];
    const state = emptyCardState();
    assert.equal(setModelFamily(days, state, 'unseen', 'step').error, 'unknown-model');
    assert.equal(setModelFamily(days, state, 'hungerg', 'custom-vendor').error, 'unknown-family');
    assert.equal(setModelFamily(days, state, '', 'step').error, 'invalid-model');
    assert.equal(setModelFamily(days, state, 'x'.repeat(513), 'step').error, 'invalid-model');
    assert.equal(setModelFamily(days, state, 'hungerg', '__proto__').error, 'unknown-family');
  });

  check('空/旧状态和原型名映射保持安全且可序列化', () => {
    const old = normalizeCardState({ revision: 2, families: { step: { tier: 'R', history: [] } } });
    assert.deepEqual(old.modelFamilies, Object.create(null));
    assert.deepEqual(old.mappedModels, []);
    const days = [{ date: '2026-12-01', total: 1, byModel: [{ model: 'constructor', total: 1 }] }];
    const saved = setModelFamily(days, old, 'constructor', 'step');
    assert.equal(saved.ok, true);
    assert.equal(saved.state.modelFamilies.constructor, 'step');
    assert.equal(JSON.parse(JSON.stringify(saved.state)).modelFamilies.constructor, 'step');
    assert.equal(buildCards(days, saved.state).cards.find((card) => card.key === 'step').total, 1);
  });

  console.log(`model-mapping-core: ${checks} checks passed`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
