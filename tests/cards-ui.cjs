/* 卡册页签、升级、失败重试、空态和旧宿主兼容。卡面 DOM 另由 cards-browser 验证。 */
const assert = require('node:assert/strict');
const { createHarness } = require('./client-harness.cjs');
const view = () => ({ algorithm: 'adaptive-v1', base: 100, error: null, cards: [
  { key: 'glm', label: 'GLM', tier: 'N', artwork: false, total: 1500, activeDays: 15, equivDays: 15,
    next: { tier: 'R', days: 7, equiv: 5, ready: true } },
  { key: 'qwen', label: 'Qwen', tier: 'N', artwork: false, total: 10, activeDays: 1, equivDays: .1,
    next: { tier: 'R', days: 7, equiv: 5, ready: false } },
] });
(async () => {
  const h = createHarness();
  let cards = view(), fail = false;
  h.setResponder((req) => {
    if (req.path === '/api/usage-stats') return { status: 200, body: { ...h.summaryBody(), cards } };
    if (req.path === '/api/usage-stats/cards/upgrade') {
      assert.equal(req.options.method, 'POST');
      assert.equal(req.options.headers['Content-Type'], 'application/json');
      assert.deepEqual(JSON.parse(req.options.body), { family: 'glm', tier: cards.cards[0].next.tier });
      if (fail) return { status: 500, body: { ok: false, error: 'write-failed' } };
      cards = view(); cards.revision = 1; cards.cards[0].tier = 'R'; cards.cards[0].next = { tier: 'SR', days: 15, equiv: 15, ready: true };
      return { status: 200, body: { ok: true, cards } };
    }
  });
  await h.mount();
  assert.equal(h.findByClass('ust-album'), null, '统计默认，不挂载卡面');
  assert.equal(h.requests('/api/usage-stats/cards/upgrade').length, 0, '不能自动升级');
  await h.click('卡册');
  assert.ok(h.findByClass('ust-album'));
  assert.equal(h.findByText('Claude 素材与许可')?.props.href, '/api/usage-stats/card-assets/SOURCE.claude.md');
  assert.equal(h.nodesOfClass('ust-card-back').length, 2);
  assert.equal(h.findByText('尚未达标').props.disabled, true);
  assert.ok(h.text().includes('个人日用量基准：100'));
  await h.click('升级至 R');
  assert.ok(h.text().includes('GLM 已升级至 R'));
  assert.ok(h.findByText('升级至 SR'));
  // 升级成功后到达的旧轮询（revision 更小）不能把 R 回写成 N。
  const stale = view();
  h.setResponder((req) => {
    if (req.path === '/api/usage-stats') return { status: 200, body: { ...h.summaryBody(), cards: { ...stale, revision: 0 } } };
    if (req.path === '/api/usage-stats/cards/upgrade') return fail ? { status: 500, body: { ok: false, error: 'write-failed' } } : undefined;
  });
  await h.click('刷新');
  assert.ok(h.findByText('升级至 SR'), '旧轮询未回退等级');
  fail = true;
  await h.click('升级至 SR');
  assert.ok(h.text().includes('升级未完成，请刷新后重试'));
  assert.equal(h.findByText('升级至 SR').props.disabled, false, '失败后允许重试');
  await h.click('统计');
  assert.equal(h.findByClass('ust-album'), null);
  assert.ok(h.findByClass('ust-stats-content'));
  h.unmount();
  const empty = createHarness();
  empty.setResponder((req) => req.path === '/api/usage-stats' ? { status: 200, body: { ...empty.summaryBody(), cards: { ...view(), cards: [] } } } : undefined);
  await empty.mount(); await empty.click('卡册');
  assert.ok(empty.text().includes('开始使用模型后'));
  empty.unmount();
  const legacy = createHarness(); await legacy.mount(); await legacy.click('卡册');
  assert.ok(legacy.text().includes('请重启 DSH 宿主'));
  legacy.unmount();
  console.log('cards-ui: PASS (tabs / manual upgrade / retry / empty / old host)');
})().catch((error) => { console.error(error); process.exitCode = 1; });
