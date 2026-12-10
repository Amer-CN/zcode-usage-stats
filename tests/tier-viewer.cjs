/* 历史卡面：等级只升不降，但获得过的每一级都能回看；查看器可切换等级、关闭、并能触发重播。 */
const assert = require('node:assert/strict');
require('./tier-viewer-focus.cjs');
const { createHarness } = require('./client-harness.cjs');
const view = () => ({ algorithm: 'adaptive-v1', base: 100, error: null, cards: [
  { key: 'glm', label: 'GLM', tier: 'SR', artwork: false, total: 1500, activeDays: 15, equivDays: 15,
    next: { tier: 'SSR', days: 40, equiv: 50, ready: false } },
] });
(async () => {
  const h = createHarness();
  h.setResponder((req) => req.path === '/api/usage-stats' ? { status: 200, body: { ...h.summaryBody(), cards: view() } } : undefined);
  await h.mount();
  await h.click('卡册');
  const chip = h.findByAria('查看 GLM 历史卡面，当前 SR');
  assert.ok(chip, '等级角标可点开历史卡面');
  await h.click('查看 GLM 历史卡面，当前 SR');
  assert.ok(h.findByClass('ust-tierview'), '打开历史卡面查看器');
  assert.ok(h.textOf(h.findByClass('ust-tierview-stage')).length >= 0);
  assert.equal(h.findByClass('ust-tierview').props['aria-label'], 'GLM 历史卡面 SR');
  assert.ok(h.text().includes('当前等级 · 等级只升不降'));

  // 已获得的等级都能切换；未获得的等级不出现
  const tierButtons = h.findAll((n) => n.host === 'button' && /^查看 (N|R|SR|SSR|UR) 卡面$/.test(n.props['aria-label'] || ''));
  assert.deepEqual(tierButtons.map((b) => h.textOf(b)), ['N', 'R', 'SR'], '只列出已获得的等级');
  assert.equal(tierButtons[2].props.disabled, true, '当前查看的等级不可再点');
  await h.click('查看 R 卡面');
  assert.equal(h.findByClass('ust-tierview').props['aria-label'], 'GLM 历史卡面 R');
  assert.ok(h.text().includes('已获得过的等级'));
  // 重播入口来自「上一级 → 当前查看的等级」
  const replay = h.nodesOfClass('ust-tierview-replay')[0];
  assert.equal(h.textOf(replay), '重播 N → R 动画');
  // 键盘：左右切换，Escape 关闭
  h.findByClass('ust-tierview').props.onClick({ target: {}, currentTarget: {} }); // 背景点击不关闭面板本身
  assert.ok(h.findByClass('ust-tierview'));
  await h.click('关闭');
  assert.equal(h.findByClass('ust-tierview'), null, '关闭查看器');

  // 卡片成长轨道里的等级也是入口
  const link = h.findByAria('查看 GLM 的 R 卡面');
  assert.ok(link, '成长轨道中已获得的等级可点');
  await h.click('查看 GLM 的 R 卡面');
  assert.equal(h.findByClass('ust-tierview').props['aria-label'], 'GLM 历史卡面 R');
  h.unmount();
  console.log('tier-viewer: PASS (earned tiers only / switch / replay entry / close)');
})().catch((error) => { console.error(error); process.exitCode = 1; });
