/* 真实客户端的分布与常驻榜单：只替换 HTTP 边界。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHarness, paths } = require('./client-harness.cjs');

const insightsPath = '/api/usage-stats/insights';
const requests = (h, view) => h.requests(insightsPath).filter((req) => req.params.get('view') === view);
const heading = (h) => {
  const panels = h.nodesOfClass('ust-top-sessions');
  assert.equal(panels.length, 1, '同一时间只有一个常驻榜单');
  return h.textOf(h.findIn(panels[0], (n) => n.host === 'h2'));
};

async function navigation() {
  const h = createHarness();
  await h.mount();
  await h.click('全部');
  const header = h.find((n) => n.host === 'header');
  const iconPaths = (container) => {
    const svg = h.findIn(container, (n) => n.host === 'svg');
    assert.ok(svg, '图标包含 SVG');
    const segments = svg.children.filter((n) => n.host === 'path').map((n) => n.props.d);
    assert.ok(segments.length > 0, '图标包含绘制路径');
    return segments;
  };
  const statsIcon = iconPaths(h.findIn(header, (n) => n.props.id === 'ust-tab-stats'));
  const albumIcon = iconPaths(h.findIn(header, (n) => n.props.id === 'ust-tab-album'));
  const titleIcon = () => iconPaths(h.findByClass('ust-brand-mark'));
  assert.notDeepEqual(statsIcon, albumIcon, '统计与卡册使用不同图标');
  assert.deepEqual(titleIcon(), statsIcon, '统计页标题图标与统计页签一致');
  assert.equal(h.findByClass('ust-local'), null);
  const rank = requests(h, 'sessions').at(-1);
  assert.ok(rank, '进入统计就用所选窗口请求真实会话排行');
  assert.equal(rank.params.get('from'), '2026-11-20');
  assert.equal(rank.params.get('to'), '2026-11-22');
  assert.equal(rank.params.get('generation'), 'gen-1');
  assert.equal(rank.options.credentials, 'same-origin');
  const overview = h.findByAria('全部历史总览');
  assert.ok(overview, '历史指标区保留可访问名称');
  assert.equal(h.findIn(overview, (node) => node.host === 'h2'), null, '历史指标区不再占用单独标题行');
  assert.equal(h.findIn(overview, (node) => h.hasClass(node, 'ust-scope')), null, '历史范围不再占用单独说明行');
  assert.equal(h.find((node) => h.textOf(node) === '历史总览' || h.textOf(node) === '全部历史 · 不受日期筛选影响'), null,
    '被压缩的标题与范围说明不残留在页面可见文字中');
  const overviewMetrics = h.nodesOfClass('ust-metric').filter((metric) => h.findIn(overview, (node) => node === metric));
  assert.deepEqual(overviewMetrics.map((metric) => h.textOf(h.findIn(metric, (node) => h.hasClass(node, 'ust-metric-label')))),
    ['累计 Token', '单日峰值', '最长会话', '当前连续', '最长连续'], '压缩历史总览后五项长期指标仍完整可读');
  const cumulativeMetric = overviewMetrics.find((metric) => h.textOf(metric).includes('累计 Token'));
  const windowMetric = h.nodesOfClass('ust-metric').find((metric) => h.textOf(metric).includes('窗口 Token'));
  assert.deepEqual(iconPaths(cumulativeMetric), ['M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20z', 'M8 8h8', 'M12 8v8'],
    '累计 Token 使用单枚带 T 标记的令牌图标');
  assert.deepEqual(iconPaths(windowMetric), iconPaths(cumulativeMetric), '窗口 Token 与累计 Token 使用相同的令牌图标');
  assert.equal(heading(h), '消耗最高的会话');
  assert.equal(h.nodesOfClass('ust-sess').length, 5, '排行榜默认只展示前五名');
  assert.ok(h.findByClass('ust-ranking-list'), '排行榜列表使用独立滚动区域');
  assert.equal(h.textOf(h.findByClass('ust-drill-more')), '查看更多排名');
  assert.equal(h.textOf(h.nodesOfClass('ust-sess-label')[0]), 'beta 会话');
  assert.equal(h.textOf(h.nodesOfClass('ust-sess-label')[1]), '重构明细接口：稳定会话标题');
  const requestsBeforeMore = requests(h, 'sessions').length;
  await h.click('查看更多排名');
  assert.equal(requests(h, 'sessions').length, requestsBeforeMore + 1, '查看更多请求下一页');
  assert.equal(requests(h, 'sessions').at(-1).params.get('offset'), '5');
  assert.equal(h.renderer.focusedClassName, 'ust-drill-list ust-ranking-list', '加载更多后焦点进入可滚动的排行榜列表');
  assert.equal(h.nodesOfClass('ust-sess').length, 10, '第一次查看更多只追加五名');
  assert.equal(h.textOf(h.findByClass('ust-drill-more')), '查看更多排名');
  await h.click('查看更多排名');
  assert.equal(requests(h, 'sessions').at(-1).params.get('offset'), '10');
  assert.equal(h.nodesOfClass('ust-sess').length, 15, '下一页也只揭示五名');
  const tabs = h.findByClass('ust-insight-tabs');
  assert.deepEqual(tabs.children.filter((n) => n.host === 'button').map((n) => h.textOf(n)), ['模型', '项目']);
  assert.ok(h.findByAria('模型用量刻度环'));
  await h.click('选择模型 model-b');
  assert.equal(heading(h), '项目明细');
  assert.equal(h.findByClass('ust-ranking-list'), null, '下钻明细恢复普通页面滚动');
  await h.click('查看项目 C:\\work\\beta\\app');
  assert.equal(heading(h), '会话明细');
  await h.click('返回项目列表');
  assert.equal(heading(h), '项目明细');
  await h.click('返回排行榜');
  assert.equal(heading(h), '消耗最高的会话');

  await h.click('项目');
  assert.equal(requests(h, 'projects').at(-1).params.get('to'), '2026-11-22');
  assert.ok(h.findByAria('选择项目 C:\\work\\alpha\\app'));
  assert.ok(h.findByAria('选择项目 C:\\work\\beta\\app'));
  await h.click('选择项目 C:\\work\\beta\\app');
  assert.equal(heading(h), '模型明细');
  assert.equal(requests(h, 'models').at(-1).params.get('project'), paths.BETA);
  await h.type('搜索模型', 'model-b');
  assert.equal(requests(h, 'models').at(-1).params.get('q'), 'model-b');
  await h.click('查看模型 model-b');
  assert.equal(heading(h), '会话明细');
  const intersection = h.detailRequests('sessions').at(-1);
  assert.equal(intersection.params.get('project'), paths.BETA);
  assert.equal(intersection.params.get('model'), 'model-b');
  await h.click('返回模型列表');
  assert.equal(heading(h), '模型明细');
  assert.equal(h.findByAria('搜索模型').props.value, 'model-b');
  await h.click('返回排行榜');
  assert.equal(heading(h), '消耗最高的会话');
  await h.click('选择项目 C:\\work\\alpha\\app');
  await h.click('查看模型 model-a');
  await h.click('清除筛选');
  assert.equal(heading(h), '消耗最高的会话');
  await h.click('选择项目 C:\\work\\alpha\\app');
  await h.click('模型');
  assert.equal(heading(h), '消耗最高的会话');
  await h.click('卡册');
  assert.deepEqual(titleIcon(), albumIcon, '切到卡册后，标题图标与卡册页签一致');
  assert.equal(h.findByClass('ust-distribution'), null);
  assert.equal(h.findByClass('ust-top-sessions'), null);
  assert.equal(h.findByClass('ust-album-intro'), null);
  await h.click('统计');
  assert.deepEqual(titleIcon(), statsIcon, '返回统计后恢复统计页签图标');
  h.unmount();
}

async function staleAndPending() {
  const h = createHarness();
  await h.mount();
  await h.click('全部');
  await h.click('项目');
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  h.setResponder((req) => req.params.get('view') === 'models' && req.params.get('project') === paths.ALPHA ? pending : undefined);
  await h.click('选择项目 C:\\work\\alpha\\app');
  await h.click('选择项目 C:\\work\\beta\\app');
  release({ status: 200, body: { ok: true, generation: 'gen-1', models: [{ key: 'wrong', label: '迟到的旧项目', total: 7 }] } });
  await h.flush();
  assert.equal(h.findByAria('查看模型 迟到的旧项目'), null, '慢响应不能覆盖刚打开的项目');
  await h.click('返回排行榜');
  let staleCount = 0;
  h.setGeneration('gen-2');
  h.setResponder((req) => {
    if (req.path === insightsPath && req.params.get('generation') === 'gen-1') {
      staleCount++;
      return { status: 409, body: { ok: false, stale: true } };
    }
  });
  await h.click('查看更多排名');
  assert.equal(staleCount, 1);
  assert.equal(requests(h, 'sessions').at(-1).params.get('generation'), 'gen-2');
  assert.equal(requests(h, 'sessions').at(-1).params.get('offset'), '0');
  assert.equal(requests(h, 'projects').at(-1).params.get('generation'), 'gen-2', '排行遇到过期时可见的项目分布也更新');
  assert.equal(h.nodesOfClass('ust-sess').length, 5, '快照恢复后排行榜重新从前五名展示');
  h.unmount();
}

async function oldHost() {
  const h = createHarness();
  h.setResponder((req) => req.path === insightsPath ? { status: 404, body: {} } : undefined);
  await h.mount();
  await h.click('全部');
  assert.equal(heading(h), '消耗最高的会话');
  assert.ok(h.textOf(h.findByClass('ust-top-sessions')).includes('重启 DSH'), '新客户端遇到旧宿主时给出恢复方式');
  h.resetResponder();
  await h.click('重试');
  assert.equal(h.nodesOfClass('ust-sess').length, 5);
  h.unmount();
}

function rankingScrollStyle() {
  const css = fs.readFileSync(path.join(__dirname, '..', 'build', 'panel.css'), 'utf8');
  const rule = /\.ust-ranking-list\s*\{([^}]*)\}/.exec(css);
  assert.ok(rule, '排行榜列表有独立的滚动样式');
  assert.match(rule[1], /max-height\s*:/, '排行榜高度有上限');
  assert.match(rule[1], /overflow-y\s*:\s*auto/, '超出部分在排行榜内部滚动');
  assert.match(rule[1], /scrollbar-gutter\s*:\s*stable/, '追加排名前就为滚动条预留宽度');
  assert.match(rule[1], /--ust-ranking-height/, '排行榜高度按首批行高和当前视口共同限制');
}

(async () => {
  rankingScrollStyle();
  await navigation();
  await staleAndPending();
  await oldHost();
  console.log('frontend-ui: PASS (live ranking / two dimensions / symmetric navigation / paging / stale generation and late responses)');
})().catch((error) => { console.error(error); process.exitCode = 1; });
