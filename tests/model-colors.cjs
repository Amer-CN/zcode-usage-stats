/* 模型配色规则：同屏最多 5 个色相、「其他」为中性灰、色槽跟模型不跟名次、图例聚焦只突出一个模型。 */
const assert = require('node:assert/strict');
const { createHarness } = require('./client-harness.cjs');

const swatchSlot = (h, root, cls) => {
  const node = h.findIn(root, (n) => /\bust-c[bfs](\d|-other)\b/.test(String(n.props.className || '')) && h.hasClass(n, cls));
  return node ? /\bust-c[bfs](\d|-other)\b/.exec(node.props.className)[1] : null;
};
const legendSlots = (h) => Object.fromEntries(h.nodesOfClass('ust-legend-item')
  .map((item) => [h.textOf(item), swatchSlot(h, item, 'ust-legend-dot')]));
const listSlots = (h) => Object.fromEntries(h.nodesOfClass('ust-model')
  .map((row) => [h.textOf(h.findIn(row, (n) => h.hasClass(n, 'ust-model-name'))), swatchSlot(h, row, 'ust-model-dot')]));

(async () => {
  // 8 个模型：前 4 个各占一个色相，其余 4 个并成灰色「其他」
  const h = createHarness();
  await h.mount();
  await h.click('全部');
  const legend = legendSlots(h);
  assert.deepEqual(Object.values(legend), ['0', '1', '2', '3', '-other'], '图例 4 个色相 + 灰色其他');
  assert.ok(Object.keys(legend)[4].startsWith('其他 4 个模型'));
  assert.deepEqual(listSlots(h), legend, '模型列表与趋势图例同一模型同色');
  const tickSlots = new Set(h.nodesOfClass('ust-tick').map((n) => /ust-cs(\d|-other)/.exec(n.props.className)[1]));
  assert.deepEqual([...tickSlots].sort(), ['-other', '0', '1', '2', '3'], '刻度环与图例用同一组色槽');

  // 图例聚焦：悬停 / 键盘聚焦一个模型，其余模型的柱段退后
  const segsOf = (slot) => h.nodesOfClass('ust-bar-seg').filter((n) => h.hasClass(n, 'ust-cf' + slot));
  await h.hover('model-b');
  assert.ok(segsOf(1).every((n) => !h.hasClass(n, 'is-dim')), '被聚焦模型保持原色');
  assert.ok(segsOf(0).every((n) => h.hasClass(n, 'is-dim')) && segsOf('-other').every((n) => h.hasClass(n, 'is-dim')), '其余模型退后');
  await h.leave('model-b');
  assert.equal(h.nodesOfClass('is-dim').length, 0, '离开后恢复');
  await h.focus('model-c');
  assert.ok(segsOf(0).every((n) => h.hasClass(n, 'is-dim')) && segsOf(2).every((n) => !h.hasClass(n, 'is-dim')), '键盘聚焦同样生效');
  await h.blur('model-c');
  h.unmount();

  // 色槽跟模型走：窗口内名次变化时，历史上的老模型不换色
  const day = (date, rows) => ({ date, turns: 1, total: rows.reduce((s, [, t]) => s + t, 0),
    byModel: rows.map(([model, total]) => ({ model, total, input: total, output: 0, cacheRead: 0, cacheWrite: 0 })) });
  const days = [day('2026-11-20', [['alpha', 9000], ['beta', 3000], ['gamma', 1000]]), day('2026-11-21', [['gamma', 800], ['beta', 500]])];
  const s = createHarness();
  s.setResponder((req) => req.path === '/api/usage-stats' ? { status: 200, body: { ...s.summaryBody(), days } } : undefined);
  await s.mount();
  await s.click('全部');
  assert.deepEqual(legendSlots(s), { alpha: '0', beta: '1', gamma: '2' });
  await s.click('自定义');
  await s.type('开始日期', '2026-11-21');
  await s.type('结束日期', '2026-11-21');
  await s.click('应用');
  assert.deepEqual(legendSlots(s), { gamma: '2', beta: '1' }, 'gamma 在窗口里排第一也保留自己的颜色');
  s.unmount();
  console.log('model-colors: PASS (≤4 hues + gray other / same slot in trend, ring and list / legend focus / slots follow the model)');
})().catch((error) => { console.error(error); process.exitCode = 1; });
