/* 卡册页签、未制作卡面升级门槛、空态和旧宿主兼容。卡面 DOM 另由 cards-browser 验证。 */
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
  const cards = view();
  h.setResponder((req) => req.path === '/api/usage-stats'
    ? { status: 200, body: { ...h.summaryBody(), cards } }
    : undefined);
  await h.mount();
  assert.equal(h.findByClass('ust-album'), null, '统计默认，不挂载卡面');
  assert.equal(h.requests('/api/usage-stats/cards/upgrade').length, 0, '不能自动升级');
  await h.click('卡册');
  assert.ok(h.findByClass('ust-album'));
  assert.equal(h.nodesOfClass('ust-card-back').length, 2);
  assert.equal(h.findByText('Claude 素材与许可')?.props.href, '/api/usage-stats/card-assets/SOURCE.claude.md');
  assert.equal(h.findByText('GPT 素材与许可')?.props.href, '/api/usage-stats/card-assets/SOURCE.gpt.md');
  const rules = h.textOf(h.findByClass('ust-album-rules'));
  assert.match(rules, /ZipZipPipe/, 'the card discloses the creator attribution');
  assert.match(rules, /GPT 素材与许可/, 'the card directs users to its source record');
  assert.doesNotMatch(rules, /GPT 角色素材目前仅供本机使用/, 'historical local integration scope is not presented as the creator’s restriction');
  assert.equal(h.findByClass('ust-album-ready'), null, 'unfinished artwork never counts as upgradeable');
  assert.equal(h.findByText('暂不可升级')?.props.disabled, true, 'eligible family without art stays blocked');
  assert.ok(h.text().includes('卡面待制作'));
  assert.ok(h.text().includes('个人日用量基准：100'));
  await h.click('暂不可升级');
  assert.equal(h.requests('/api/usage-stats/cards/upgrade').length, 0, 'blocked artwork family never sends an upgrade request');
  assert.equal(h.text().includes('GLM 已升级至 R'), false);
  await h.click('统计');
  assert.equal(h.findByClass('ust-album'), null);
  assert.ok(h.findByClass('ust-stats-content'));
  h.unmount();
  const ready = createHarness();
  const renderNode = ready.renderer.renderNode;
  ready.renderer.renderNode = function(node, location) {
    if (node?.props?.className === 'ust-card-face') node = { ...node, props: { ...node.props, ref: null } };
    return renderNode.call(this, node, location);
  };
  const readyCards = { ...view(), cards: [...view().cards,
    { key: 'gpt', label: 'GPT', tier: 'N', artwork: true, total: 14700, activeDays: 210, equivDays: 210,
      next: { tier: 'R', days: 7, equiv: 5, ready: true } },
  ] };
  ready.setResponder((req) => {
    if (req.path === '/api/usage-stats') return { status: 200, body: { ...ready.summaryBody(), cards: readyCards } };
    if (req.path === '/api/usage-stats/cards/upgrade') {
      readyCards.cards = readyCards.cards.map((card) => card.key === 'gpt'
        ? { ...card, tier: 'R', next: { tier: 'SR', days: 15, equiv: 15, ready: true } } : card);
      return { status: 200, body: { ok: true, cards: readyCards } };
    }
    return undefined;
  });
  await ready.mount(); await ready.click('卡册');
  const gpt = ready.findByAria('GPT 收藏卡');
  assert.ok(gpt, 'GPT appears as its own family in the album');
  assert.ok(ready.findIn(gpt, (node) => ready.hasClass(node, 'ust-card-face')), 'ready GPT artwork selects the finished-card host; cards-browser verifies its imperative DOM mount');
  assert.equal(ready.findIn(gpt, (node) => ready.hasClass(node, 'ust-card-back')), null, 'ready GPT artwork no longer uses a waiting card back');
  assert.equal(ready.nodesOfClass('ust-card-back').length, 2, 'unfinished families keep their own waiting backs');
  assert.equal(ready.textOf(ready.findByClass('ust-album-ready')), '1 张可升级', 'ready GPT artwork counts without promoting unfinished eligible families');
  assert.equal(ready.findByText('升级至 R')?.props.disabled, false);
  assert.equal(ready.requests('/api/usage-stats/cards/upgrade').length, 0, 'ready GPT artwork still requires a manual upgrade');
  await ready.click('升级至 R');
  const upgrades = ready.requests('/api/usage-stats/cards/upgrade');
  assert.equal(upgrades.length, 1);
  assert.equal(upgrades[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(upgrades[0].options.body), { family: 'gpt', tier: 'R' });
  assert.ok(ready.text().includes('GPT 已升级至 R'));
  assert.ok(ready.findByAria('查看 GPT 历史卡面，当前 R'), 'the saved GPT tier is visible in the album');
  ready.unmount();
  const empty = createHarness();
  empty.setResponder((req) => req.path === '/api/usage-stats' ? { status: 200, body: { ...empty.summaryBody(), cards: { ...view(), cards: [] } } } : undefined);
  await empty.mount(); await empty.click('卡册');
  assert.ok(empty.text().includes('开始使用模型后'));
  empty.unmount();
  const legacy = createHarness(); await legacy.mount(); await legacy.click('卡册');
  assert.ok(legacy.text().includes('请重启 DSH 宿主'));
  legacy.unmount();
  console.log('cards-ui: PASS (tabs / GPT ready artwork and manual upgrade / source links / artwork upgrade gate / empty / old host)');
})().catch((error) => { console.error(error); process.exitCode = 1; });
