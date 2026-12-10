/* User chooses exact model family in the assembled client; synthetic data only. */
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { createHarness } = require('./client-harness.cjs');
const endpoint = '/api/usage-stats/cards/model-family';
const plain = (value) => JSON.parse(JSON.stringify(value));
(async () => {
  const core = await import(pathToFileURL(path.join(__dirname, '../lib/tier-core.mjs')).href);
  const days = [{ date: '2026-12-01', total: 160, byModel: [
    { model: 'hungerg', total: 100 }, { model: 'HungerG', total: 20 }, { model: 'qwen-preview', total: 40 }, { model: 'step-model', total: 60 },
  ] }];
  const h = createHarness();
  let state = core.emptyCardState(), fail = false, stale = false;
  const view = () => core.buildCards(days, state);
  h.setResponder((req) => {
    if (req.path === '/api/usage-stats') return { status: 200, body: { ...h.summaryBody(), cards: view() } };
    if (req.path === endpoint) {
      const input = JSON.parse(req.options.body);
      if (fail) return { status: 500, body: { ok: false, error: 'write-failed' } };
      if (stale) { state.revision++; stale = false; return { status: 409, body: { ok: false, error: 'stale-revision', cards: view() } }; }
      assert.equal(input.revision, state.revision);
      const change = core.setModelFamily(days, state, input.model, input.family);
      assert.equal(change.ok, true); state = change.state;
      return { status: 200, body: { ok: true, cards: view() } };
    }
  });
  const choose = async (label, value) => {
    const select = h.findByAria(label); assert.ok(select, label);
    select.props.onChange({ target: { value } }); await h.flush();
  };
  await h.mount(); await h.click('卡册');
  assert.ok(h.findByClass('ust-model-mapping'), 'manual attribution panel exists');
  assert.ok(h.nodeList.indexOf(h.findByClass('ust-album-grid')) < h.nodeList.indexOf(h.findByClass('ust-model-mapping')),
    'the model attribution controls stay after the album cards so cards lead the first viewport');
  assert.ok(h.nodeList.indexOf(h.findByClass('ust-model-mapping')) < h.nodeList.indexOf(h.findByClass('ust-album-rules')),
    'manual attribution remains discoverable before the explanatory rules');
  assert.ok(h.text().includes('匿名模型不自动推断'));
  assert.equal(h.findByAria('为 hungerg 选择厂商').props.value, '', 'nothing is preselected or inferred');
  assert.equal(h.findByAria('保存 hungerg 的归属').props.disabled, true);
  assert.equal(h.findByAria('为 qwen-preview 选择厂商'), null, 'automatically known models are hidden by default');
  assert.equal(h.requests(endpoint).length, 0, 'opening the panel never saves any mapping');
  await choose('为 hungerg 选择厂商', 'step');
  await h.type('搜索模型名称', 'nomatch');
  assert.equal(h.findByAria('为 hungerg 选择厂商'), null);
  await h.type('搜索模型名称', '');
  assert.equal(h.findByAria('为 hungerg 选择厂商').props.value, 'step', 'filtering preserves an unsaved draft');
  await h.click('保存 hungerg 的归属');
  assert.deepEqual(plain(JSON.parse(h.requests(endpoint)[0].options.body)), { model: 'hungerg', family: 'step', revision: 0 });
  assert.ok(h.findByAria('Step 收藏卡'), 'the target family is displayed immediately');
  assert.ok(h.text().includes('hungerg 已归入 Step'));
  assert.equal(h.findByAria('为 HungerG 选择厂商').props.value, '', 'case variant has not been mapped');
  assert.equal(h.findByAria('保存 hungerg 的归属').props.disabled, true, 'unchanged mapping is not resubmitted');
  await h.click('移除 hungerg 的手动归属');
  assert.equal(h.requests(endpoint).length, 2);
  assert.equal(JSON.parse(h.requests(endpoint)[1].options.body).family, null);
  assert.equal(h.findByAria('Step 收藏卡').props['aria-label'], 'Step 收藏卡');
  assert.equal(h.findByAria('Step 收藏卡').children.length > 0, true, 'automatic Step model remains after removing hungerg mapping');
  assert.equal(h.findByAria('为 hungerg 选择厂商').props.value, '');
  assert.ok(h.text().includes('已移除 hungerg 的手动归属'));
  fail = true;
  await choose('为 hungerg 选择厂商', 'step');
  await h.click('保存 hungerg 的归属');
  assert.ok(h.text().includes('保存失败'));
  assert.equal(h.findByAria('为 hungerg 选择厂商').props.value, 'step', 'failed save retains the draft for retry');
  assert.equal(h.findByAria('保存 hungerg 的归属').props.disabled, false);
  fail = false; stale = true;
  await h.click('保存 hungerg 的归属');
  assert.ok(h.text().includes('已更新，请检查后重试'));
  assert.equal(h.findByAria('为 hungerg 选择厂商').props.value, 'step', 'a revision conflict never discards the chosen target');
  await h.click('保存 hungerg 的归属');
  assert.ok(h.findByAria('Step 收藏卡'));
  await h.click('全部模型');
  assert.ok(h.findByAria('为 qwen-preview 选择厂商'), 'a known model can be corrected explicitly');
  await choose('为 qwen-preview 选择厂商', 'glm');
  await h.click('保存 qwen-preview 的归属');
  assert.ok(h.findByAria('GLM 收藏卡'));
  h.unmount();

  const staleHarness = createHarness();
  const staleState = core.normalizeCardState({ revision: 5, families: {
    step: { tier: 'UR', history: [{ tier: 'UR', at: 5 }] },
  } });
  const currentCards = core.buildCards(days, staleState);
  staleHarness.setResponder((req) => {
    if (req.path === '/api/usage-stats') return { status: 200, body: { ...staleHarness.summaryBody(), cards: currentCards } };
    if (req.path === endpoint) return { status: 409, body: { ok: false, error: 'stale-revision', cards: { ...currentCards, revision: 4,
      cards: currentCards.cards.map((card) => card.key === 'step' ? { ...card, tier: 'N' } : card) } } };
    return undefined;
  });
  await staleHarness.mount(); await staleHarness.click('卡册');
  const staleSelect = staleHarness.findByAria('为 hungerg 选择厂商');
  staleSelect.props.onChange({ target: { value: 'step' } }); await staleHarness.flush();
  await staleHarness.click('保存 hungerg 的归属');
  assert.ok(staleHarness.findByAria('查看 Step 历史卡面，当前 UR'), 'late older mapping response cannot roll back a newer tier');
  assert.equal(staleHarness.findByAria('为 hungerg 选择厂商').props.value, 'step', 'revision conflict preserves the selected draft');
  assert.ok(staleHarness.text().includes('归属或卡级已更新'));
  staleHarness.unmount();

  const legacy = createHarness();
  legacy.setResponder((req) => req.path === '/api/usage-stats'
    ? { status: 200, body: { ...legacy.summaryBody(), cards: { cards: [], revision: 0 } } } : undefined);
  await legacy.mount(); await legacy.click('卡册');
  assert.ok(legacy.text().includes('请重启 DSH 宿主以加载模型归属功能'));
  assert.equal(legacy.requests(endpoint).length, 0);
  legacy.unmount();
  console.log('model-mapping-ui: PASS (explicit selection / no inference / save+remove / exact ID / filter drafts / failure+retry / revision conflict / legacy host)');
})().catch((error) => { console.error(error); process.exitCode = 1; });
