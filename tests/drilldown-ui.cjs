/* 下钻 UI 行为测试：模型 → 项目 → 会话
 *
 * 全部用合成 fixtures（tests/client-harness.cjs），不读本机真实数据：
 * 8 个模型（环形图必然折出「其他 4 个模型」）、3 天固定日期（不依赖「今天」）、
 * 同名不同路径项目、没有 cwd 的会话、只有历史汇总的 legacy 行、第二页 nextOffset: 50。
 *
 * 断言方式：看渲染出的文字/属性 + 看实际发出的 fetch URL（不 mock 组件，只 mock 网络）。
 */
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHarness, paths } = require("./client-harness.cjs");

const TESTS = [];
function test(name, fn) { TESTS.push({ name, fn }); }

// 全部 tab 下的窗口首尾（fixture 日期，稳定）——测试自己算同样的键
function allWindow(h) {
  const dates = h.data.dates.slice().sort();
  return { from: dates[0], to: dates[dates.length - 1] };
}

// 打开页面 → 切到「全部」，让窗口 = fixture 的固定日期区间
async function boot() {
  const h = createHarness();
  await h.mount();
  await h.click("全部");
  return h;
}

function metricValue(h, label) {
  const metric = h.nodesOfClass("ust-metric").find((n) => h.textOf(n).indexOf(label) >= 0);
  if (!metric) return null;
  const value = h.findIn(metric, (n) => h.hasClass(n, "ust-metric-value"));
  return value ? h.textOf(value) : null;
}

function projectAria(h, key) {
  const row = h.data.projects.find((r) => r.key === key);
  return "查看项目 " + ((row && (row.cwd || row.label)) || key);
}

async function openAlphaSessions(h) {
  await h.click("选择模型 model-a");
  await h.click(projectAria(h, paths.ALPHA));
  return h;
}

function activeTabs(h) {
  const rangebox = h.findByClass("ust-rangebox");
  return h.findAll((n) => h.hasClass(n, "ust-tab") && h.hasClass(n, "active") && h.findIn(rangebox, (child) => child === n))
    .map((n) => h.textOf(n));
}

function deferredResponse() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

// ── Task 5：下钻返回改为带 SVG 箭头的文字链接 ────────────────
test("testBackControlUsesSvgTextLinkAndKeepsNavigationContract", async () => {
  const h = await boot();
  const assertTextLink = (button, label) => {
    assert.ok(button, "显示" + label + "控件");
    assert.equal(button.host, "button", "返回仍是原生 button");
    assert.ok(h.hasClass(button, "ust-drill-back"), "保留下钻返回样式钩子");
    assert.equal(h.hasClass(button, "ust-btn"), false, "不再使用通用按钮样式");
    assert.equal(h.hasClass(button, "ust-btn--ghost"), false, "不再使用幽灵按钮样式");
    assert.equal(h.textOf(button), label, "可见文案不带文本箭头");
    const arrow = h.findIn(button, (node) => node.host === "svg");
    assert.ok(arrow && arrow.props["aria-hidden"] === "true", "装饰性 SVG 箭头不进入辅助技术树");
    assert.ok(h.findIn(arrow, (node) => node.host === "path"), "SVG 内绘制箭头路径");
    assert.equal(typeof button.props.onClick, "function", "保留点击处理");
  };

  await h.click("选择模型 model-a");
  let back = h.findByAria("返回排行榜");
  assertTextLink(back, "返回排行榜");
  const projectsBeforeModelBack = h.detailRequests("projects").length;
  await h.click("返回排行榜");
  assert.equal(h.findByAria("搜索项目"), null, "点击返回模型关闭项目层");
  assert.equal(h.detailRequests("projects").length, projectsBeforeModelBack, "返回模型不重复请求项目");

  await h.click("选择模型 model-a");
  await h.click(projectAria(h, paths.ALPHA));
  back = h.findByAria("返回项目列表");
  assertTextLink(back, "返回项目");
  const projectsBeforeProjectBack = h.detailRequests("projects").length;
  const sessionsBeforeProjectBack = h.detailRequests("sessions").length;
  await h.click("返回项目列表");
  assert.ok(h.findByAria("搜索项目"), "点击返回项目回到项目层");
  assert.equal(h.findByAria("搜索会话"), null, "返回项目后关闭会话层");
  assert.equal(h.detailRequests("projects").length, projectsBeforeProjectBack, "返回项目不重复请求项目");
  assert.equal(h.detailRequests("sessions").length, sessionsBeforeProjectBack, "返回项目不重复请求会话");
});

test("testBackControlStyleIsTransparentBorderlessThemedAndMobileSized", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "build", "panel.css"), "utf8");
  const rules = [...css.matchAll(/\.ust-drill-back\s*\{([^}]*)\}/g)].map((match) => match[1]);
  assert.ok(rules.length > 0, "存在下钻返回样式");
  const declarations = rules.join(";");
  const borders = [...declarations.matchAll(/border\s*:\s*([^;]+)/g)].map((match) => match[1].trim());
  assert.ok(borders.every((value) => /^(?:0|0px|none)$/.test(value)), "下钻返回的所有规则均无边框");
  assert.ok(/background\s*:\s*transparent/.test(declarations), "下钻返回使用透明背景");

  const hover = /\.ust-drill-back:hover\s*\{([^}]*)\}/.exec(css);
  assert.ok(hover && /color\s*:\s*var\(--accent\)/.test(hover[1]), "悬停使用主题强调色");
  const focus = /\.ust-drill-back:focus-visible\s*\{([^}]*)\}/.exec(css);
  assert.ok(focus && /outline\s*:\s*2px\s+solid\s+var\(--accent\)/.test(focus[1]), "键盘焦点使用清晰的主题轮廓");

  const mobile = /@media\s*\(max-width:\s*680px\)\s*\{[\s\S]*?\.ust-drill-back\s*\{([^}]*)\}/.exec(css);
  assert.ok(mobile && /min-height\s*:\s*44px/.test(mobile[1]), "移动端返回控件最小高度为 44px");
});

// ── 1. 精确模型 + 日期窗口 + 层级导航 ───────────────────────
test("testExactModelDateWindowAndNavigationPreserveSelection", async () => {
  const h = await boot();
  const { from, to } = allWindow(h);

  await h.click("选择模型 model-a");
  const projects = h.detailRequests("projects");
  assert.equal(projects.length, 1, "选一个模型只发一次项目请求");
  assert.equal(projects[0].params.get("generation"), "gen-1", "项目请求带 summary 的 generation");
  assert.equal(projects[0].params.get("model"), "model-a", "项目请求带精确模型 ID");
  assert.equal(projects[0].params.get("from"), from, "from = 当前窗口第一个日期键");
  assert.equal(projects[0].params.get("to"), to, "to = 当前窗口最后一个日期键");
  assert.equal(projects[0].options.credentials, "same-origin", "同源凭据");

  // 打开项目 → 会话请求沿用同一个快照/模型/窗口/项目
  await h.click(projectAria(h, paths.ALPHA));
  const sessions = h.detailRequests("sessions");
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].params.get("generation"), "gen-1");
  assert.equal(sessions[0].params.get("model"), "model-a");
  assert.equal(sessions[0].params.get("from"), from);
  assert.equal(sessions[0].params.get("to"), to);
  assert.equal(sessions[0].params.get("project"), paths.ALPHA);
  assert.equal(sessions[0].options.credentials, "same-origin");

  // 返回项目：回到项目层，不重复拉项目（同一签名）
  await h.click("返回项目列表");
  assert.ok(h.findByAria("搜索项目"), "回到项目层（有项目搜索框）");
  assert.equal(h.detailRequests("projects").length, 1, "返回项目不重复请求");
  assert.equal(h.detailRequests("sessions").length, 1);

  // 返回根层：同一区域恢复会话排行，范围 tab 不变。
  await h.click("返回排行榜");
  assert.equal(h.findByAria("搜索项目"), null, "回到模型层后没有项目面板");
  assert.ok(h.textOf(h.findByClass("ust-top-sessions")).includes("消耗最高的会话"), "常驻榜单恢复");
  assert.ok(activeTabs(h).indexOf("全部") >= 0, "日期范围 tab 没有被下钻改变");

  // 换一个模型：新请求，窗口仍是同一个
  await h.key("选择模型 model-b", "Enter");
  const next = h.detailRequests("projects");
  assert.equal(next.length, 2, "换模型触发新项目请求");
  assert.equal(next[1].params.get("model"), "model-b");
  assert.equal(next[1].params.get("from"), from);
  assert.equal(next[1].params.get("to"), to);
  assert.ok(h.findByAria("搜索项目"), "换模型后停在项目层");
});

// ── 2. 折叠的「其他 N 个模型」暴露精确子模型 ────────────────
test("testFoldedOtherExposesExactChildModels", async () => {
  const h = await boot();
  const models = h.data.models; // 按用量降序 = model-a … model-h
  const tail = models.slice(4); // 环形图折起后剩下 4 个
  const foldLabel = "其他 " + tail.length + " 个模型";
  assert.ok(h.text().indexOf(foldLabel) >= 0, "环形图折出了「其他 N 个模型」");
  assert.equal(h.findByAria("选择模型 " + tail[0]), null, "折叠时子模型按钮不可见");

  // 展开：键盘 Enter 即可
  await h.key("展开其他 " + tail.length + " 个模型", "Enter");
  assert.equal(h.detailRequests("projects").length, 0, "展开折叠行不发起下钻请求");
  for (const model of tail) assert.ok(h.findByAria("选择模型 " + model), "展开后可见子模型 " + model);

  // 选择子模型 → 请求的是精确子模型 ID，绝不是折叠标签
  await h.click("选择模型 " + tail[1]);
  const reqs = h.detailRequests("projects");
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0].params.get("model"), tail[1]);
  assert.notEqual(reqs[0].params.get("model"), foldLabel);
});

// ── 3. 项目展开沿用同一快照；项目搜索走服务端 q ──────────────
test("testProjectExpansionRequestsSessionsWithSameSnapshot", async () => {
  const h = await boot();
  const { from, to } = allWindow(h);

  await h.click("选择模型 model-a");

  // 没有 cwd 的保留键含 NUL：必须 URL 编码，且原样回显
  await h.click(projectAria(h, paths.UNAVAILABLE));
  const unavailable = h.detailRequests("sessions");
  assert.equal(unavailable.length, 1);
  assert.equal(unavailable[0].params.get("project"), paths.UNAVAILABLE);
  assert.ok(unavailable[0].url.indexOf("project=%00unavailable") >= 0, "NUL 键被编码成 %00");
  await h.click("返回项目列表");

  // 项目搜索 = 服务端 q，不改窗口/模型/代次
  await h.type("搜索项目", "alpha");
  const projects = h.detailRequests("projects");
  assert.equal(projects.length, 2);
  const search = projects[projects.length - 1];
  assert.equal(search.params.get("q"), "alpha");
  assert.equal(search.params.get("model"), "model-a");
  assert.equal(search.params.get("from"), from);
  assert.equal(search.params.get("to"), to);
  assert.equal(search.params.get("generation"), "gen-1");

  // 打开项目后：会话请求仍是同一个快照
  await h.click(projectAria(h, paths.ALPHA));
  const sessions = h.detailRequests("sessions");
  const last = sessions[sessions.length - 1];
  assert.equal(last.params.get("generation"), "gen-1");
  assert.equal(last.params.get("model"), "model-a");
  assert.equal(last.params.get("from"), from);
  assert.equal(last.params.get("to"), to);
  assert.equal(last.params.get("project"), paths.ALPHA);
});

// ── 4. 搜索只过滤自己那一层 ─────────────────────────────────
test("testSearchFiltersOnlyTheirLevel", async () => {
  const h = await boot();
  const tokenBefore = metricValue(h, "窗口 Token");
  assert.ok(tokenBefore, "仪表盘窗口 Token 指标存在");

  await h.click("选择模型 model-a");
  const projectsBefore = h.detailRequests("projects").length;
  const sessionsBefore = h.detailRequests("sessions").length;
  const summaryBefore = h.requests("/api/usage-stats").length;

  await h.type("搜索项目", "beta");
  assert.equal(h.detailRequests("projects").length, projectsBefore + 1, "项目搜索发一次项目请求");
  assert.equal(h.detailRequests("projects").slice(-1)[0].params.get("q"), "beta");
  assert.equal(h.detailRequests("sessions").length, sessionsBefore, "项目搜索不触发会话请求");
  assert.equal(h.requests("/api/usage-stats").length, summaryBefore, "项目搜索不重载 summary");
  assert.equal(metricValue(h, "窗口 Token"), tokenBefore, "项目搜索不改变窗口 Token");

  await h.click(projectAria(h, paths.BETA));
  const sessionsAfterOpen = h.detailRequests("sessions").length;
  const projectsAfterOpen = h.detailRequests("projects").length;

  await h.type("搜索会话", "sess-b1");
  const sessions = h.detailRequests("sessions");
  assert.equal(sessions.length, sessionsAfterOpen + 1, "会话搜索发一次会话请求");
  assert.equal(sessions[sessions.length - 1].params.get("q"), "sess-b1");
  assert.equal(sessions[sessions.length - 1].params.get("project"), paths.BETA, "会话搜索保持同一项目");
  assert.equal(sessions[sessions.length - 1].params.get("model"), "model-a");
  assert.equal(h.detailRequests("projects").length, projectsAfterOpen, "会话搜索不触发项目请求");
  assert.equal(metricValue(h, "窗口 Token"), tokenBefore, "会话搜索不改变窗口 Token");
});

// ── 5. 会话展开显示四个 token 桶 + DSH 口径缓存命中率，且没有「打开会话」动作 ───────────
test("testSessionExpansionShowsBucketsAndCacheHitWithoutOpenAction", async () => {
  const h = await boot();
  await h.click("选择模型 model-a");
  await h.click(projectAria(h, paths.ALPHA));
  assert.ok(h.text().indexOf("sess-1") >= 0, "label 为 null 的会话回退显示 id");
  assert.ok(h.text().indexOf("最近活动") >= 0, "有 last 的会话显示最近活动");
  assert.equal(h.findByClass("ust-buckets"), null, "默认不展开明细");

  await h.click("展开会话 sess-1");
  const buckets = h.nodesOfClass("ust-bucket");
  assert.equal(buckets.length, 5, "四个 token 桶 + 缓存命中率各一格");
  const pairs = {};
  for (const bucket of buckets) {
    const label = h.findIn(bucket, (n) => h.hasClass(n, "ust-bucket-lab"));
    const value = h.findIn(bucket, (n) => h.hasClass(n, "ust-bucket-val"));
    pairs[h.textOf(label)] = h.textOf(value);
  }
  assert.deepEqual(pairs, { 输入: "100", 输出: "20", 缓存读: "300", 缓存写: "40", 缓存命中: "68.18%" });

  // 没有打开/跳转会话的动作
  const list = h.findByClass("ust-drill-list");
  assert.ok(list, "会话列表存在");
  const html = h.htmlOf(list);
  assert.ok(!/<a[\s>]/.test(html), "会话列表里没有链接");
  assert.ok(!/href=/.test(html), "会话列表里没有 href");
  assert.ok(!/打开/.test(h.textOf(list)), "会话列表里没有「打开会话」动作");

  // 折叠后桶消失
  await h.click("收起会话 sess-1");
  assert.equal(h.findByClass("ust-buckets"), null, "折叠后明细隐藏");
});

test("testCacheHitShowsDashWhenPromptTokensAreZero", async () => {
  const h = createHarness();
  h.setResponder((req) => {
    if (req.path !== "/api/usage-stats/detail/sessions") return undefined;
    const body = h.sessionsBody(req);
    return {
      status: 200,
      body: {
        ...body,
        sessions: [{ id: "sess-1", label: null, last: 0, total: 20, input: 0, output: 20, cacheRead: 0, cacheWrite: 0, projectKey: paths.ALPHA }],
        nextOffset: null,
      },
    };
  });
  await h.mount();
  await h.click("全部");
  await h.click("选择模型 model-a");
  await h.click(projectAria(h, paths.ALPHA));
  await h.click("展开会话 sess-1");
  const hit = h.nodesOfClass("ust-bucket").find((bucket) => h.textOf(bucket).indexOf("缓存命中") >= 0);
  assert.ok(hit, "显示缓存命中率格");
  const value = h.findIn(hit, (n) => h.hasClass(n, "ust-bucket-val"));
  assert.equal(h.textOf(value), "—", "提示词 token 分母为 0 时显示未知");
});

// ── Task 2：DSH 标题、ID 复制与独立明细展开 ──────────────────
for (const [name, clipboardOptions] of [
  ["ClipboardSuccess", {}],
  ["FallbackWithoutClipboard", { clipboardAvailable: false }],
  ["FallbackAfterRejection", { clipboardError: new Error("clipboard denied") }],
]) {
  // Catch moving the SessionName guard back to passive effects: the real button
  // becomes interactive after layout commit, before its first passive setup.
  test("testSessionName" + name + "BeforePassiveEffectsKeepsVisibleFeedback", async () => {
    let clicked = false;
    const h = createHarness({
      ...clipboardOptions,
      async onLayoutCommit(view) {
        if (clicked) return;
        const button = view.findByAria("复制会话 ID sess-2");
        if (!button) return;
        clicked = true;
        const operation = button.props.onClick();
        assert.equal(typeof operation.then, "function", "真实 onClick 保留 Promise");
        await operation;
      },
    });
    await h.mount();
    assert.equal(clicked, true, "在会话名称第一次提交后立即复制");
    assert.deepEqual(h.copiedText, ["sess-2"]);
    assert.equal(h.textOf(h.findByClass("ust-sess-copied")), "已复制会话ID");
    h.unmount();
  });
}

test("testSessionNamePrefersDshTitleAndFallsBackToLabelOrId", async () => {
  const h = await boot();
  await openAlphaSessions(h);

  const titled = h.findByAria("复制会话 ID sess-2");
  assert.ok(titled, "有标题的会话名称是显式复制按钮");
  assert.equal(titled.host, "button", "会话名称使用真实 button");
  assert.equal(h.textOf(titled), "重构明细接口：稳定会话标题", "优先显示 DSH 标题");
  assert.equal(h.textOf(h.findByAria("复制会话 ID sess-1")), "sess-1", "没有标题与旧标签时回退到完整 ID");

  await h.click("返回项目列表");
  await h.click(projectAria(h, paths.BETA));
  assert.equal(h.textOf(h.findByAria("复制会话 ID sess-b1")), "beta 会话", "兼容没有 titles 映射的旧会话标签");
});

test("testSessionNameHasNoHoverOrFocusTooltip", async () => {
  const h = await boot();
  await openAlphaSessions(h);
  const action = "复制会话 ID sess-2";
  const button = h.findByAria(action);

  assert.ok(button, "会话名称仍是复制按钮");
  assert.equal(h.findByClass("ust-sess-tip"), null, "不渲染会话浮层");
  assert.equal(button.props["aria-describedby"], undefined, "名称不再关联 tooltip");
  assert.equal(button.props.onMouseEnter, undefined, "名称没有悬停处理函数");
  assert.equal(button.props.onFocus, undefined, "名称没有聚焦浮层处理函数");
  assert.equal(button.props.onBlur, undefined, "名称没有失焦浮层处理函数");
});

test("testSessionNameCopiesExactIdShowsTimedStatusAndKeepsDetailsIndependent", async () => {
  const h = await boot();
  await openAlphaSessions(h);
  const action = "复制会话 ID sess-2";

  await h.click(action);
  assert.deepEqual(h.copiedText, ["sess-2"], "复制的是稳定 ID，而不是标题或旧标签");
  assert.equal(h.findByClass("ust-sess-tip"), null, "名称没有浮层");
  const copied = h.findByClass("ust-sess-copied");
  assert.ok(copied, "复制成功后显示行内状态");
  assert.equal(copied.props.role, "status", "复制状态使用 status 语义");
  assert.equal(h.textOf(copied), "已复制会话ID");

  await h.click("展开会话 sess-1");
  const buckets = h.nodesOfClass("ust-bucket");
  assert.equal(buckets.length, 5, "复制名称不会妨碍另一行展开四桶与缓存命中");
  const pairs = {};
  for (const bucket of buckets) {
    pairs[h.textOf(h.findIn(bucket, (n) => h.hasClass(n, "ust-bucket-lab")))] =
      h.textOf(h.findIn(bucket, (n) => h.hasClass(n, "ust-bucket-val")));
  }
  assert.deepEqual(pairs, { 输入: "100", 输出: "20", 缓存读: "300", 缓存写: "40", 缓存命中: "68.18%" });
  assert.deepEqual(h.copiedText, ["sess-2"], "展开明细不触发复制");

  await new Promise((resolve) => setTimeout(resolve, 1650));
  await h.flush();
  assert.equal(h.findByClass("ust-sess-copied"), null, "复制状态在 1600 ms 后消失");
});

test("testSessionNameClipboardApiRejectionAndFallbackFailureNeverShowSuccess", async () => {
  const h = createHarness({ clipboardError: new Error("clipboard denied"), copyFallbackResult: false });
  await h.mount();
  await h.click("全部");
  await openAlphaSessions(h);
  const action = "复制会话 ID sess-2";

  await h.click(action);
  assert.deepEqual(h.copiedText, [], "拒绝时没有记录成功写入");
  assert.equal(h.findByClass("ust-sess-copied"), null, "拒绝时不显示已复制会话ID");
  assert.equal(h.findByClass("ust-sess-tip"), null, "失败时也不显示浮层");
});

test("testSessionNameUsesTextareaFallbackAfterClipboardApiRejection", async () => {
  const h = createHarness({ clipboardError: new Error("clipboard denied"), copyFallbackResult: true });
  await h.mount();
  await h.click("全部");
  await openAlphaSessions(h);
  const action = "复制会话 ID sess-2";

  await h.click(action);
  assert.deepEqual(h.copiedText, ["sess-2"], "API 拒绝后继续尝试 textarea 回退");
  assert.equal(h.textOf(h.findByClass("ust-sess-copied")), "已复制会话ID", "回退成功后才显示状态");
  assert.equal(h.findByClass("ust-sess-tip"), null, "回退成功也没有浮层");
});

test("testSessionNameUsesTextareaFallbackWhenClipboardApiIsUnavailable", async () => {
  const h = createHarness({ clipboardAvailable: false, copyFallbackResult: true });
  await h.mount();
  await h.click("全部");
  await openAlphaSessions(h);
  const action = "复制会话 ID sess-2";

  await h.click(action);
  assert.deepEqual(h.copiedText, ["sess-2"], "旧浏览器回退复制完整稳定 ID");
  assert.equal(h.textOf(h.findByClass("ust-sess-copied")), "已复制会话ID", "回退成功后才显示状态");
});

test("testSessionNameTextareaFallbackFailureNeverShowsSuccess", async () => {
  const h = createHarness({ clipboardAvailable: false, copyFallbackResult: false });
  await h.mount();
  await h.click("全部");
  await openAlphaSessions(h);
  const action = "复制会话 ID sess-2";

  await h.click(action);
  assert.deepEqual(h.copiedText, [], "execCommand 失败时没有记录成功写入");
  assert.equal(h.findByClass("ust-sess-copied"), null, "回退失败时不显示已复制会话ID");
});

test("testSessionNameRapidCopyIgnoresStaleCompletionAndTimer", async () => {
  const writes = [];
  const h = createHarness({
    clipboardWriteText: (text) => new Promise((resolve, reject) => writes.push({ text, resolve, reject })),
    copyFallbackResult: false,
  });
  await h.mount();
  await h.click("全部");
  await openAlphaSessions(h);
  const action = "复制会话 ID sess-2";

  await h.click(action);
  await h.click(action);
  assert.equal(writes.length, 2, "两次点击各发起一次复制");

  writes[1].reject(new Error("latest copy failed"));
  await h.flush();
  assert.equal(h.findByClass("ust-sess-copied"), null, "最新复制失败时不显示成功");

  writes[0].resolve();
  await h.flush();
  assert.deepEqual(h.copiedText, ["sess-2"], "第一次写入本身成功");
  assert.equal(h.findByClass("ust-sess-copied"), null, "旧请求完成不能覆盖最新失败状态");
  assert.equal(h.scheduledTimers.filter((timer) => timer.ms === 1600).length, 0, "旧请求完成不能安排状态定时器");
});

test("testSessionNameUnmountBeforeCopyResolutionDoesNotScheduleTimer", async () => {
  const writes = [];
  const h = createHarness({
    clipboardWriteText: (text) => new Promise((resolve) => writes.push({ text, resolve })),
  });
  await h.mount();
  await h.click("全部");
  await openAlphaSessions(h);
  const action = "复制会话 ID sess-2";

  await h.click(action);
  assert.equal(writes.length, 1, "复制请求处于等待状态");
  await h.click("返回项目列表");
  assert.equal(h.findByAria(action), null, "会话名称已卸载");

  writes[0].resolve();
  await h.flush();
  assert.equal(h.findByClass("ust-sess-copied"), null, "卸载后完成不渲染成功状态");
  assert.equal(h.scheduledTimers.filter((timer) => timer.ms === 1600).length, 0, "卸载后完成不安排定时器");
});

test("testSessionTitlesMergeAcrossPagesWithoutDuplicateRows", async () => {
  const h = createHarness();
  const row = (id, label, total) => ({
    id, label, last: 0, total, input: total, output: 0, cacheRead: 0, cacheWrite: 0, projectKey: paths.ALPHA,
  });
  const first = row("sess-title-a", "旧标签 A", 20);
  const second = row("sess-title-b", "旧标签 B", 10);
  h.setResponder((req) => {
    if (req.path !== "/api/usage-stats/detail/sessions") return null;
    const offset = Number(req.params.get("offset") || 0);
    return {
      status: 200,
      body: {
        ok: true,
        generation: "gen-1",
        sessions: offset === 0 ? [first] : [first, second],
        nextOffset: offset === 0 ? 1 : null,
        titles: { "sess-title-a": "标题 A", "sess-title-b": "标题 B" },
      },
    };
  });
  await h.mount();
  await h.click("全部");
  await openAlphaSessions(h);
  assert.equal(h.textOf(h.findByAria("复制会话 ID sess-title-a")), "标题 A");

  await h.click("加载更多");
  assert.equal(h.nodesOfClass("ust-sess").length, 2, "跨页重复行仍只渲染一次");
  assert.deepEqual(h.nodesOfClass("ust-sess-label").map((n) => h.textOf(n)), ["标题 A", "标题 B"], "两页标题都合并到对应稳定 ID");
});

// ── Task 4：挂载自动刷新，旧快照先行，非阻塞状态气泡 ──────────
test("testMountPublishesOldSnapshotThenPollsForNewGeneration", async () => {
  const h = createHarness();
  let summaryCalls = 0;
  h.setResponder((req) => {
    if (req.path !== "/api/usage-stats") return null;
    summaryCalls++;
    if (summaryCalls === 1) {
      h.setGeneration("gen-2");
      return { status: 200, body: { ...h.summaryBody("gen-1"), refreshing: true } };
    }
    const body = h.summaryBody("gen-2");
    body.summary.totalTokens += 10000;
    return { status: 200, body: { ...body, refreshing: false } };
  });
  await h.mount();

  const summaries = h.requests("/api/usage-stats");
  assert.equal(summaries.length, 1, "挂载先发出一次强制刷新");
  assert.equal(summaries[0].url, "/api/usage-stats?refresh=1");
  const totalMetric = h.nodesOfClass("ust-metric").find((node) => h.textOf(node).includes("累计 Token"));
  assert.equal(h.textOf(h.findIn(totalMetric, (node) => h.hasClass(node, "ust-metric-value"))), "2.16万", "等待期间立即显示旧快照");
  const bubble = h.findByClass("ust-refresh-bubble");
  assert.ok(bubble, "旧快照等待新代次时显示状态气泡");
  assert.equal(bubble.props.role, "status");
  assert.ok(h.textOf(bubble).includes("正在获取最新统计数据…"));
  assert.ok(h.textOf(bubble).includes("当前显示上次结果"));
  assert.ok(h.findIn(bubble, (node) => h.hasClass(node, "ust-refresh-spinner")), "气泡带加载指示");
  assert.equal(h.pollTimers.filter((timer) => !timer.cancelled && timer.ms === 1200).length, 1, "等待下一次轮询");

  await h.advanceTime(1200);
  const polls = h.requests("/api/usage-stats");
  assert.equal(polls.length, 2, "1200ms 后继续轮询");
  assert.equal(polls[1].url, "/api/usage-stats", "后续轮询不带 refresh=1");
  assert.equal(polls[1].params.has("refresh"), false);
  const refreshedTotalMetric = h.nodesOfClass("ust-metric").find((node) => h.textOf(node).includes("累计 Token"));
  assert.equal(h.textOf(h.findIn(refreshedTotalMetric, (node) => h.hasClass(node, "ust-metric-value"))), "3.16万", "新代次替换旧快照");
  assert.equal(h.findByClass("ust-refresh-bubble"), null, "新快照到达后移除气泡");
  assert.equal(h.pollTimers.filter((timer) => !timer.cancelled).length, 0, "完成后没有残留轮询定时器");
});

test("testFastMountRefreshLeavesNoBubbleOrPollTimer", async () => {
  const h = createHarness();
  await h.mount();
  assert.equal(h.requests("/api/usage-stats")[0].url, "/api/usage-stats?refresh=1");
  assert.equal(h.findByClass("ust-refresh-bubble"), null, "快速响应不遗留气泡");
  assert.equal(h.pollTimers.filter((timer) => !timer.cancelled).length, 0, "快速响应不启动轮询");
  await h.advanceTime(5000);
  assert.equal(h.requests("/api/usage-stats").length, 1, "面板空闲后没有周期请求");
});

test("testUnmountDuringRefreshPollCancelsTimerAcrossRepeatedOpenClose", async () => {
  for (let cycle = 0; cycle < 3; cycle++) {
    const h = createHarness();
    let summaryCalls = 0;
    h.setResponder((req) => {
      if (req.path !== "/api/usage-stats") return null;
      summaryCalls++;
      if (summaryCalls === 1) return { status: 200, body: { ...h.summaryBody("gen-1"), refreshing: true } };
      return { status: 200, body: { ...h.summaryBody("gen-2"), refreshing: false } };
    });
    await h.mount();
    assert.equal(h.pollTimers.filter((timer) => !timer.cancelled && timer.ms === 1200).length, 1, "刷新等待期间有一个轮询定时器");
    const requestsBeforeUnmount = h.requests("/api/usage-stats").length;

    h.unmount();
    assert.equal(h.unmounted, true, "面板已卸载");
    assert.equal(h.pollTimers.filter((timer) => !timer.cancelled && timer.ms === 1200).length, 0, "卸载立即取消活跃轮询");
    await h.advanceTime(1200);
    assert.equal(h.requests("/api/usage-stats").length, requestsBeforeUnmount, "卸载后不再发起轮询请求");
    assert.equal(h.postUnmountStateUpdates, 0, "卸载后没有状态更新");
    assert.equal(h.pollTimers.filter((timer) => !timer.cancelled).length, 0, "重复开关面板不积累轮询定时器");
  }
});

test("testUnmountBeforeRefreshResponseSuppressesStateAndPollTimer", async () => {
  const h = createHarness();
  const response = deferredResponse();
  h.setResponder((req) => req.path === "/api/usage-stats" ? response.promise : null);
  await h.mount();
  assert.equal(h.inflight, 1, "挂载刷新请求尚未完成");

  h.unmount();
  response.resolve({ status: 200, body: { ...h.summaryBody("gen-1"), refreshing: true } });
  await h.flush();
  assert.equal(h.postUnmountStateUpdates, 0, "迟到的刷新响应不更新已卸载视图");
  assert.equal(h.pollTimers.filter((timer) => !timer.cancelled && timer.ms === 1200).length, 0, "迟到的 refreshing 响应不安排新轮询");
  assert.equal(h.requests("/api/usage-stats").length, 1, "卸载后不继续刷新");
});

test("testFirstInstallPendingKeepsSkeletonAndProgressWithoutOldDataBubble", async () => {
  const h = createHarness();
  let summaryCalls = 0;
  h.setResponder((req) => {
    if (req.path !== "/api/usage-stats") return null;
    summaryCalls++;
    if (summaryCalls === 1) {
      return { status: 200, body: { ok: false, pending: true, progress: { done: 2, total: 5 } } };
    }
    return { status: 200, body: h.summaryBody("gen-1") };
  });
  await h.mount();
  assert.equal(h.nodesOfClass("ust-skeleton").length, 2, "首次安装保留骨架");
  assert.ok(h.text().includes("正在扫描会话 2/5"), "首次安装显示扫描进度");
  assert.equal(h.findByClass("ust-refresh-bubble"), null, "没有旧快照时不显示旧数据气泡");

  await h.advanceTime(1200);
  assert.equal(h.nodesOfClass("ust-skeleton").length, 0, "快照发布后离开骨架");
  assert.equal(h.findByClass("ust-refresh-bubble"), null, "首次快照不需要旧数据气泡");
  assert.equal(h.requests("/api/usage-stats")[1].url, "/api/usage-stats");
});

test("testAutomaticGenerationChangeResetsSessionDrilldownToFirstPage", async () => {
  const h = await boot();
  await openAlphaSessions(h);
  await h.click("加载更多");
  assert.equal(h.detailRequests("sessions")[1].params.get("offset"), "50", "先翻到旧代次第二页");
  const sessionsBefore = h.detailRequests("sessions").length;
  const freshRow = { id: "sess-auto-g2", label: "自动刷新后的会话", last: 0, total: 10, input: 10, output: 0, cacheRead: 0, cacheWrite: 0, projectKey: paths.ALPHA };
  let summaryCalls = 0;
  h.setGeneration("gen-2");
  h.setResponder((req) => {
    if (req.path === "/api/usage-stats") {
      summaryCalls++;
      if (summaryCalls === 1) return { status: 200, body: { ...h.summaryBody("gen-1"), refreshing: true } };
      return { status: 200, body: { ...h.summaryBody("gen-2"), refreshing: false } };
    }
    if (req.path === "/api/usage-stats/detail/sessions" && req.params.get("generation") === "gen-2") {
      return { status: 200, body: { ok: true, generation: "gen-2", sessions: [freshRow], nextOffset: null, titles: {} } };
    }
    return null;
  });
  await h.click("刷新");
  assert.equal(h.detailRequests("sessions").length, sessionsBefore, "新代次未发布前保留旧明细");
  assert.ok(h.findByClass("ust-refresh-bubble"), "手动刷新等待新代次时也显示气泡");

  await h.advanceTime(1200);
  const afterRefresh = h.detailRequests("sessions").slice(sessionsBefore);
  assert.equal(afterRefresh.length, 1, "新代次只重取一次会话明细");
  assert.equal(afterRefresh[0].params.get("offset"), "0", "自动换代次后回到第一页");
  assert.equal(afterRefresh[0].params.get("generation"), "gen-2");
  assert.deepEqual(h.nodesOfClass("ust-sess-label").map((node) => h.textOf(node)), ["自动刷新后的会话"], "旧代次所有分页行已清除");
  assert.equal(h.findByClass("ust-refresh-bubble"), null);
});

test("testDetail409CannotFinishForcedRefreshOrPublishStalePoll", async () => {
  const h = createHarness();
  const forcedPoll = deferredResponse();
  let summaryCalls = 0;
  let projectCalls = 0;
  h.setResponder((req) => {
    if (req.path === "/api/usage-stats") {
      summaryCalls++;
      if (summaryCalls === 1) return { status: 200, body: { ...h.summaryBody("gen-1"), refreshing: true } };
      if (summaryCalls === 2) return forcedPoll.promise;
      const body = h.summaryBody("gen-2");
      body.summary.totalTokens += 1;
      return { status: 200, body: { ...body, refreshing: false } };
    }
    if (req.path === "/api/usage-stats/detail") {
      projectCalls++;
      if (projectCalls === 1) return { status: 409, body: { ok: false, stale: true } };
      return { status: 200, body: h.projectsBody(req, "gen-2") };
    }
    return null;
  });
  await h.mount();
  await h.click("全部");
  await h.advanceTime(1200);
  assert.equal(h.inflight, 1, "强制刷新的第二次 summary 响应被延迟");

  await h.click("选择模型 model-a");
  assert.equal(summaryCalls, 3, "409 恢复已读取更新的 summary");
  assert.ok(h.findByClass("ust-refresh-bubble"), "409 恢复不能提前结束强制刷新气泡");
  const refresh = h.find((node) => typeof node.props.onClick === "function" && node.props.title === "重新扫描本机全部会话记录");
  assert.ok(refresh, "刷新按钮存在");
  assert.equal(refresh.props.disabled, true, "强制刷新仍在等待时不能重新点击");

  forcedPoll.resolve({ status: 200, body: { ...h.summaryBody("gen-1"), refreshing: false } });
  await h.flush();
  const totalMetric = h.nodesOfClass("ust-metric").find((node) => h.textOf(node).includes("累计 Token"));
  assert.equal(h.textOf(h.findIn(totalMetric, (node) => h.hasClass(node, "ust-metric-value"))), "2.16万", "迟到的旧轮询响应不能覆盖新快照");
  assert.equal(h.findByClass("ust-refresh-bubble"), null, "强制刷新自己的轮询完成后才移除气泡");
});

test("testBackDuring409ReloadStillRefetchesProjectsForNewGeneration", async () => {
  const h = await boot();
  await h.click("选择模型 model-a");
  assert.equal(h.detailRequests("projects").length, 1, "项目层先加载 gen-1");
  const recovery = deferredResponse();
  let sessionCalls = 0;
  h.setResponder((req) => {
    if (req.path === "/api/usage-stats") return recovery.promise;
    if (req.path === "/api/usage-stats/detail/sessions") {
      sessionCalls++;
      if (sessionCalls === 1) return { status: 409, body: { ok: false, stale: true } };
      return { status: 200, body: h.sessionsBody(req, "gen-2") };
    }
    return null;
  });
  await h.click(projectAria(h, paths.ALPHA));
  assert.equal(h.inflight, 1, "会话 409 的 summary 恢复被延迟");

  await h.click("返回项目列表");
  assert.equal(h.detailRequests("projects").length, 1, "返回时暂时复用同签名项目缓存");
  recovery.resolve({ status: 200, body: h.summaryBody("gen-2") });
  await h.flush();

  const projects = h.detailRequests("projects");
  assert.equal(projects.length, 2, "旧会话 owner 已取消时，项目层仍须为新代次重取");
  assert.equal(projects[1].params.get("generation"), "gen-2");
  assert.ok(h.findByAria(projectAria(h, paths.ALPHA)), "新代次项目行可见， drilldown 不留空白");
});

test("testReselectDuring409JoinsPendingRecovery", async () => {
  const h = await boot();
  const recovery = deferredResponse();
  const summariesBefore = h.requests("/api/usage-stats").length;
  h.setResponder((req) => {
    if (req.path === "/api/usage-stats") return recovery.promise;
    if (req.path === "/api/usage-stats/detail" && req.params.get("generation") === "gen-1") {
      return { status: 409, body: { ok: false, stale: true } };
    }
  });

  await h.click("选择模型 model-a");
  await h.click("返回排行榜");
  await h.click("选择模型 model-a");
  assert.equal(h.detailRequests("projects").length, 2, "两次选择均已收到 409");
  assert.equal(h.requests("/api/usage-stats").length, summariesBefore + 1, "重选时沿用在途的恢复请求");
  const panel = h.findByClass("ust-top-sessions");
  assert.ok(h.findIn(panel, (node) => node.props.role === "status"), "等待共用的恢复请求时应显示加载状态");
  assert.equal(h.findIn(panel, (node) => node.props.role === "alert"), null, "恢复未完成时不显示失败");

  recovery.resolve({ status: 200, body: h.summaryBody("gen-2") });
  await h.flush();
  assert.equal(h.detailRequests("projects").at(-1).params.get("generation"), "gen-2");
  assert.ok(h.findByAria(projectAria(h, paths.ALPHA)), "重选后的项目明细可在新快照中读取");
});

test("testSuccessful409RecoverySurvivesLaterFailedRefreshPoll", async () => {
  const h = createHarness();
  const recovery = deferredResponse();
  const poll = deferredResponse();
  let summaryCalls = 0;
  h.setResponder((req) => {
    if (req.path === "/api/usage-stats") {
      summaryCalls++;
      if (summaryCalls === 1) return { status: 200, body: { ...h.summaryBody("gen-1"), refreshing: true } };
      return summaryCalls === 2 ? recovery.promise : poll.promise;
    }
    if (req.path === "/api/usage-stats/detail" && req.params.get("generation") === "gen-1") {
      return { status: 409, body: { ok: false, stale: true } };
    }
  });

  await h.mount();
  await h.click("全部");
  await h.click("选择模型 model-a");
  assert.equal(summaryCalls, 2, "明细 409 已发起恢复");
  await h.advanceTime(1200);
  assert.equal(summaryCalls, 3, "强制刷新的下一次轮询在恢复之后发出");

  const fresh = h.summaryBody("gen-2");
  fresh.summary.totalTokens = 90_000;
  recovery.resolve({ status: 200, body: fresh });
  await h.flush();
  poll.resolve({ status: 500, body: { ok: false } });
  await h.flush();
  assert.equal(metricValue(h, "累计 Token"), "9万", "晚发轮询失败时保留已经成功恢复的汇总");
  assert.equal(h.detailRequests("projects").at(-1).params.get("generation"), "gen-2");
  assert.ok(h.findByAria(projectAria(h, paths.ALPHA)), "项目明细按已恢复的快照展示");
  assert.equal(h.findByClass("ust-refresh-bubble"), null);
});

test("testRefreshBubbleStyleIsFixedNonBlockingAndReducedMotionSafe", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "build", "panel.css"), "utf8");
  const rule = /\.ust-refresh-bubble\s*\{([^}]*)\}/.exec(css);
  assert.ok(rule, "存在刷新气泡样式");
  assert.ok(/position\s*:\s*fixed/.test(rule[1]), "气泡固定定位");
  assert.ok(/right\s*:/.test(rule[1]) && /bottom\s*:/.test(rule[1]), "气泡位于右下角");
  assert.ok(/pointer-events\s*:\s*none/.test(rule[1]), "气泡不拦截指针");
  assert.ok(/max-width\s*:/.test(rule[1]), "窄屏有最大宽度约束");
  assert.ok(/var\(--surface\)/.test(rule[1]) && /var\(--ink\)/.test(rule[1]), "气泡使用明暗主题令牌");
  assert.ok(/prefers-reduced-motion:\s*reduce[^{]*\{\s*\.ust-refresh-spinner\s*\{\s*animation:\s*none/.test(css), "减少动态效果时停止 spinner");
});

// ── 6. 409：重载 summary 一次 + 重试一次；再 409 就报错 ──────
test("testStaleGenerationReloadsSummaryAndRetriesOnce", async () => {
  // 6a. 第一次 detail 409 → 重载 summary（gen-2）→ 重试成功
  const h = createHarness();
  let summaryCalls = 0;
  let detailCalls = 0;
  h.setResponder((req) => {
    if (req.path === "/api/usage-stats") {
      summaryCalls++;
      return { status: 200, body: h.summaryBody(summaryCalls === 1 ? "gen-1" : "gen-2") };
    }
    if (req.path === "/api/usage-stats/detail") {
      detailCalls++;
      if (detailCalls === 1) return { status: 409, body: { ok: false, stale: true } };
      if (req.params.get("generation") !== "gen-2") return { status: 409, body: { ok: false, stale: true } };
      return { status: 200, body: h.projectsBody(req, "gen-2") };
    }
    return null;
  });
  await h.mount();
  await h.click("全部");
  await h.click("选择模型 model-a");

  assert.equal(summaryCalls, 2, "summary 初次 1 次 + 409 后重载 1 次");
  assert.equal(detailCalls, 2, "detail 首试 1 次 + 重试 1 次");
  assert.equal(h.detailRequests("projects").length, 2);
  assert.ok(h.findByAria(projectAria(h, paths.ALPHA)), "重试成功后渲染项目行");
  assert.ok(h.text().indexOf("api/usage-stats/detail?generation=gen-2") === -1, "页面上不出现 raw URL");

  // 6b. 两次 409 → 恰好两次 detail、一次 summary 重载、可见错误 + 重试动作
  const h2 = createHarness();
  let summaryCalls2 = 0;
  let detailCalls2 = 0;
  h2.setResponder((req) => {
    if (req.path === "/api/usage-stats") {
      summaryCalls2++;
      return { status: 200, body: h2.summaryBody(summaryCalls2 === 1 ? "gen-1" : "gen-2") };
    }
    if (req.path.startsWith("/api/usage-stats/detail")) {
      detailCalls2++;
      return { status: 409, body: { ok: false, stale: true } };
    }
    return null;
  });
  await h2.mount();
  await h2.click("全部");
  await h2.click("选择模型 model-a");

  assert.equal(detailCalls2, 2, "最多两次 detail 尝试");
  assert.equal(summaryCalls2, 2, "只重载一次 summary");
  assert.ok(/加载失败/.test(h2.text()), "可见错误状态");
  const retry = h2.findByText("重试");
  assert.ok(retry, "错误状态带重试动作");
  assert.equal(typeof retry.props.onClick, "function");
  await h2.flush();
  assert.equal(detailCalls2, 2, "停稳后不再自发重试（没有死循环）");
});

// ── 7. 换日期范围重置下钻 ───────────────────────────────────
test("testDateRangeChangeResetsDrilldown", async () => {
  const h = await boot();
  await h.click("选择模型 model-a");
  await h.click(projectAria(h, paths.ALPHA));
  assert.ok(h.findByAria("搜索会话"), "处于会话层");
  const projectsBefore = h.detailRequests("projects").length;

  // 自定义区间（固定日期，避开「今天」）
  await h.click("自定义");
  await h.type("开始日期", "2026-11-20");
  await h.type("结束日期", "2026-11-21");
  await h.click("应用");

  assert.ok(h.textOf(h.findByClass("ust-top-sessions")).includes("消耗最高的会话"), "换范围后在同一榜单显示所选日期的会话");
  assert.equal(h.findByAria("搜索项目"), null, "换范围后回到模型层");
  assert.equal(h.detailRequests("projects").length, projectsBefore, "换范围本身不发 detail 请求");

  // 新窗口 = 新日期键
  await h.click("选择模型 model-a");
  const req = h.detailRequests("projects").slice(-1)[0];
  assert.equal(req.params.get("from"), "2026-11-20");
  assert.equal(req.params.get("to"), "2026-11-21");
  assert.equal(req.params.get("generation"), "gen-1");

  // 再切预设 tab 同样关闭下钻
  await h.click("近 7 天");
  assert.equal(h.findByAria("搜索项目"), null, "切 tab 也关闭下钻");
});

// ── Task 3：记住并校验日期范围 ──────────────────────────────
const RANGE_STORAGE_KEY = "zcode-usage-stats:range:v1";

test("testEmptyStorageSelectsToday", async () => {
  const h = createHarness();
  await h.mount();
  assert.deepEqual(activeTabs(h), ["今天"], "空存储默认选中今天");
  assert.ok(h.text().includes("按小时的用量分布"), "今天按单日小时窗口渲染");
  assert.ok(h.text().includes("00:00") && h.text().includes("23:00"), "单日窗口覆盖 24 小时");
});

test("testStoredYesterdayRestoresPresetAndWindow", async () => {
  const h = createHarness();
  h.storage.setItem(RANGE_STORAGE_KEY, JSON.stringify({ id: "yesterday" }));
  await h.mount();
  assert.deepEqual(activeTabs(h), ["昨天"], "恢复昨天 tab");
  assert.ok(h.text().includes("按小时的用量分布"), "昨天按单日小时窗口渲染");
  assert.ok(h.text().includes("00:00") && h.text().includes("23:00"), "单日窗口覆盖 24 小时");
});

test("testStoredCustomRangeRestoresTabInputsAndWindow", async () => {
  const h = createHarness();
  h.storage.setItem(RANGE_STORAGE_KEY, JSON.stringify({ id: "custom", from: "2026-11-20", to: "2026-11-21" }));
  await h.mount();
  assert.deepEqual(activeTabs(h), ["自定义"], "恢复自定义 tab");
  assert.equal(h.findByAria("开始日期").props.value, "2026-11-20", "恢复开始日期");
  assert.equal(h.findByAria("结束日期").props.value, "2026-11-21", "恢复结束日期");

  await h.click("选择模型 model-a");
  const req = h.detailRequests("projects")[0];
  assert.equal(req.params.get("from"), "2026-11-20");
  assert.equal(req.params.get("to"), "2026-11-21");
});

test("testMalformedStoredRangesFallBackToToday", async () => {
  const cases = [
    ["malformed JSON", "{"],
    ["unknown id", JSON.stringify({ id: "last90" })],
    ["reversed custom dates", JSON.stringify({ id: "custom", from: "2026-11-21", to: "2026-11-20" })],
    ["impossible custom date", JSON.stringify({ id: "custom", from: "2026-02-30", to: "2026-11-21" })],
    ["invalid date text", JSON.stringify({ id: "custom", from: "2026-11-20", to: "not-a-date" })],
    ["missing custom endpoint", JSON.stringify({ id: "custom", from: "2026-11-20" })],
    ["non-object JSON", "null"],
  ];
  for (const [label, stored] of cases) {
    const h = createHarness();
    h.storage.setItem(RANGE_STORAGE_KEY, stored);
    await h.mount();
    assert.deepEqual(activeTabs(h), ["今天"], label + " 回退到今天");
  }
});

test("testStorageExceptionsDoNotPreventMountingOrChangingRanges", async () => {
  const h = createHarness({ storageError: new Error("storage denied") });
  await h.mount();
  assert.deepEqual(activeTabs(h), ["今天"], "读取异常时仍可挂载并回退到今天");

  await h.click("昨天");
  assert.deepEqual(activeTabs(h), ["昨天"], "写入异常不阻止切换预设");

  await h.click("自定义");
  await h.type("开始日期", "2026-11-20");
  await h.type("结束日期", "2026-11-21");
  await h.click("应用");
  assert.deepEqual(activeTabs(h), ["自定义"], "写入异常不阻止应用自定义范围");
  await h.click("选择模型 model-a");
  const req = h.detailRequests("projects")[0];
  assert.equal(req.params.get("from"), "2026-11-20");
  assert.equal(req.params.get("to"), "2026-11-21");
});

test("testChangingRangeWritesNewValue", async () => {
  const h = createHarness();
  await h.mount();
  assert.equal(h.storage.getItem(RANGE_STORAGE_KEY), null, "挂载不写入默认值");

  await h.click("昨天");
  assert.equal(h.storage.getItem(RANGE_STORAGE_KEY), JSON.stringify({ id: "yesterday" }), "预设范围写入存储");

  await h.click("自定义");
  await h.type("开始日期", "2026-11-20");
  await h.type("结束日期", "2026-11-21");
  await h.click("应用");
  assert.equal(h.storage.getItem(RANGE_STORAGE_KEY), JSON.stringify({ id: "custom", from: "2026-11-20", to: "2026-11-21" }), "自定义范围写入存储");
});

test("testInvalidCustomRangeCannotBeAppliedOrPersisted", async () => {
  const h = createHarness();
  await h.mount();
  await h.click("自定义");
  await h.type("开始日期", "2026-02-30");
  await h.type("结束日期", "2026-11-21");
  const apply = h.findByText("应用");
  assert.equal(apply.props.disabled, true, "不存在的日期不能应用");
  assert.deepEqual(activeTabs(h), ["今天"], "无效输入不改变当前范围");
  assert.equal(h.storage.getItem(RANGE_STORAGE_KEY), null, "无效输入不写入存储");
});

// ── bonus：legacy / 工作目录不可用 老实呈现 ─────────────────
test("testLegacyAndUnavailableRowsRenderHonestly", async () => {
  const h = await boot();
  await h.click("选择模型 model-a");

  // 工作目录不可用：用服务端标签，不伪造路径
  const unavailable = h.findByAria(projectAria(h, paths.UNAVAILABLE));
  assert.ok(unavailable, "工作目录不可用行存在");
  assert.ok(h.textOf(unavailable).indexOf(paths.UNAVAILABLE_LABEL) >= 0);
  assert.equal(h.findIn(unavailable, (n) => h.hasClass(n, "ust-drill-path")), null, "不渲染路径行");
  assert.ok(!/[A-Za-z]:\\/.test(h.textOf(unavailable)), "没有伪造工作目录");

  // legacy 行：服务端标签、无路径、无会话数
  const legacy = h.findByAria(projectAria(h, paths.LEGACY));
  assert.ok(legacy, "归属不可用行存在");
  assert.ok(h.textOf(legacy).indexOf(paths.LEGACY_LABEL) >= 0);
  assert.equal(h.findIn(legacy, (n) => h.hasClass(n, "ust-drill-path")), null, "legacy 行没有路径");
  assert.ok(h.textOf(legacy).indexOf("会话数") < 0, "legacy 行没有会话数");

  // 打开 legacy → 解释性空态（不是转圈）
  await h.click(projectAria(h, paths.LEGACY));
  assert.equal(h.detailRequests("sessions").length, 1, "仍然按契约请求一次（服务端说了算）");
  assert.ok(/只保留历史汇总/.test(h.text()), "给出「只有历史汇总」的解释");
  assert.ok(!/正在加载会话明细/.test(h.text()), "不是永远加载中");
});

// ── bonus：会话分页追加 ─────────────────────────────────────
test("testSessionsPaginationAppendsNextPage", async () => {
  const h = await boot();
  await h.click("选择模型 model-a");
  await h.click(projectAria(h, paths.ALPHA));
  const first = h.detailRequests("sessions");
  assert.equal(first.length, 1);
  assert.equal(first[0].params.get("offset"), "0");
  assert.ok(h.findByText("加载更多"), "还有下一页时显示加载更多");

  await h.click("加载更多");
  const pages = h.detailRequests("sessions");
  assert.equal(pages.length, 2);
  assert.equal(pages[1].params.get("offset"), "50");
  assert.equal(pages[1].params.get("generation"), "gen-1");
  assert.equal(pages[1].params.get("model"), "model-a");
  assert.equal(pages[1].params.get("from"), first[0].params.get("from"));
  assert.equal(pages[1].params.get("to"), first[0].params.get("to"));
  assert.equal(pages[1].params.get("project"), paths.ALPHA);
  assert.ok(h.findByAria("复制会话 ID sess-f49"), "第二页的行被追加");
  assert.equal(h.textOf(h.findByAria("复制会话 ID sess-f49")), "第二页会话标题", "第二页返回的 titles 映射到新追加行");
  assert.ok(h.text().indexOf("sess-1") >= 0, "第一页的行还在（追加而不是替换）");
  assert.equal(h.findByText("加载更多"), null, "没有下一页后不再显示加载更多");
});

// ── bonus：手动刷新后明细按新代次重取（不混代显示） ─────────
test("testManualRefreshRefetchesDetailWithNewGeneration", async () => {
  const h = await boot();
  await h.click("选择模型 model-a");
  assert.equal(h.detailRequests("projects").length, 1);
  assert.equal(h.detailRequests("projects")[0].params.get("generation"), "gen-1");

  h.setGeneration("gen-2"); // 刷新后服务端发布新快照
  await h.click("刷新");

  const refreshes = h.requests("/api/usage-stats").filter((r) => r.params.get("refresh") === "1");
  assert.equal(refreshes.length, 2, "挂载和手动刷新各发一次 refresh=1");
  assert.equal(refreshes[1].url, "/api/usage-stats?refresh=1", "手动刷新仍使用强制刷新参数");
  const reqs = h.detailRequests("projects");
  assert.equal(reqs.length, 2, "刷新后明细按新代次重取");
  assert.equal(reqs[1].params.get("generation"), "gen-2");
  assert.equal(reqs[1].params.get("model"), "model-a");
});

// ── fix round 1：刷新/换快照时分页必须回到第一页，绝不跨代拼行 ──
test("testRefreshResetsSessionPagingWithoutMixingGenerations", async () => {
  const h = await boot();
  await h.click("选择模型 model-a");
  await h.click(projectAria(h, paths.ALPHA));
  assert.equal(h.detailRequests("sessions")[0].params.get("offset"), "0");
  await h.click("加载更多");
  assert.equal(h.detailRequests("sessions")[1].params.get("offset"), "50", "翻到第二页");

  // 服务端发布 gen-2：第一页只有 2 条、nextOffset 60，第二页 1 条 —— 与 gen-1 的行完全不同
  const g2 = (id, label, total) => ({
    id, label, last: 0, total,
    input: Math.round(total / 2), output: Math.round(total / 10),
    cacheRead: total - Math.round(total / 2) - Math.round(total / 10), cacheWrite: 0,
    projectKey: paths.ALPHA,
  });
  h.setGeneration("gen-2");
  h.setResponder((req) => {
    if (req.path !== "/api/usage-stats/detail/sessions") return null;
    if (req.params.get("generation") !== "gen-2") return { status: 409, body: { ok: false, stale: true } };
    const offset = Number(req.params.get("offset") || 0);
    if (offset === 0) {
      return { status: 200, body: { ok: true, generation: "gen-2", nextOffset: 60, sessions: [g2("sess-g2a", "新一代会话 A", 900), g2("sess-g2b", null, 400)] } };
    }
    if (offset === 60) {
      return { status: 200, body: { ok: true, generation: "gen-2", nextOffset: null, sessions: [g2("sess-g2c", "新一代会话 C", 100)] } };
    }
    return { status: 200, body: { ok: true, generation: "gen-2", nextOffset: null, sessions: [] } };
  });
  const before = h.detailRequests("sessions").length;
  await h.click("刷新");

  const afterRefresh = h.detailRequests("sessions").slice(before);
  assert.equal(afterRefresh.length, 1, "刷新后只重取一次会话明细");
  assert.equal(afterRefresh[0].params.get("offset"), "0", "刷新后从第一页重取，而不是 offset=50");
  assert.equal(afterRefresh[0].params.get("generation"), "gen-2", "刷新后用新代次重取");
  assert.ok(!afterRefresh.some((r) => r.params.get("offset") === "50"), "没有把 offset=50 再取一遍");

  const labelsAfter = h.nodesOfClass("ust-sess-label").map((n) => h.textOf(n));
  assert.deepEqual(labelsAfter, ["新一代会话 A", "sess-g2b"], "渲染的是 gen-2 的第一页");
  assert.equal(new Set(labelsAfter).size, labelsAfter.length, "没有重复行");
  assert.equal(h.nodesOfClass("ust-sess").length, 2, "没有旧代的页残留");
  assert.equal(h.text().indexOf("重构明细接口"), -1, "gen-1 第一页的行已清除");
  assert.equal(h.text().indexOf("sess-f49"), -1, "gen-1 第二页的行已清除");

  // 新代次的 nextOffset 继续可用
  await h.click("加载更多");
  const paged = h.detailRequests("sessions").slice(-1)[0];
  assert.equal(paged.params.get("offset"), "60", "按 gen-2 的 nextOffset 继续翻页");
  assert.equal(paged.params.get("generation"), "gen-2");
  assert.equal(paged.params.get("project"), paths.ALPHA);
  const labelsPaged = h.nodesOfClass("ust-sess-label").map((n) => h.textOf(n));
  assert.equal(labelsPaged.length, 3, "第二页被追加");
  assert.equal(new Set(labelsPaged).size, labelsPaged.length, "追加后仍无重复");
  assert.ok(labelsPaged.indexOf("新一代会话 C") >= 0);
});

// ── fix round 1：分页中途重试回到第一页 ─────────────────────
test("testRetryAtPagedOffsetRestartsFromFirstPage", async () => {
  const h = await boot();
  await h.click("选择模型 model-a");
  await h.click(projectAria(h, paths.ALPHA));
  assert.equal(h.detailRequests("sessions")[0].params.get("offset"), "0");

  // 第二页失败 → 错误状态 + 重试
  h.setResponder((req) => {
    if (req.path === "/api/usage-stats/detail/sessions" && req.params.get("offset") === "50") {
      return { status: 500, body: { ok: false, error: "boom" } };
    }
    return null;
  });
  await h.click("加载更多");
  assert.equal(h.detailRequests("sessions").slice(-1)[0].params.get("offset"), "50");
  assert.ok(/加载失败/.test(h.text()), "第二页失败给出错误状态");
  assert.ok(h.findByText("重试"), "错误状态带重试动作");

  const before = h.detailRequests("sessions").length;
  await h.click("重试");
  const after = h.detailRequests("sessions").slice(before);
  assert.equal(after.length, 1, "重试只发一次请求");
  assert.equal(after[0].params.get("offset"), "0", "分页中途重试从第一页重取，而不是 offset=50");
  assert.equal(after[0].params.get("generation"), "gen-1");
  assert.equal(h.nodesOfClass("ust-sess").length, 50, "渲染的是第一页");
});

// ── fix round 1：翻页途中换代次 → 丢弃该页、回第一页，不拼旧行 ──
test("testStalePageDuringPagingRestartsFromFirstPage", async () => {
  const h = await boot();
  await h.click("选择模型 model-a");
  await h.click(projectAria(h, paths.ALPHA));
  assert.equal(h.detailRequests("sessions")[0].params.get("generation"), "gen-1");

  // 服务端换代：旧分页失效，新一代应直接重取第一页。
  h.setGeneration("gen-2");
  const freshRow = { id: "sess-new", label: "换代后的会话", last: 0, total: 10, input: 10, output: 0, cacheRead: 0, cacheWrite: 0, projectKey: paths.ALPHA };
  h.setResponder((req) => {
    if (req.path !== "/api/usage-stats/detail/sessions") return null;
    if (req.params.get("generation") !== "gen-2") return { status: 409, body: { ok: false, stale: true } };
    return { status: 200, body: { ok: true, generation: "gen-2", nextOffset: null, sessions: [freshRow] } };
  });
  await h.click("加载更多");

  const reqs = h.detailRequests("sessions").slice(1);
  assert.equal(reqs[0].params.get("offset"), "50");
  assert.equal(reqs[0].params.get("generation"), "gen-1");
  assert.equal(reqs.length, 2, "只取旧代次的翻页和新代次的首页");
  const restart = reqs[reqs.length - 1];
  assert.equal(restart.params.get("offset"), "0", "换代次后回到第一页");
  assert.equal(restart.params.get("generation"), "gen-2");
  const labels = h.nodesOfClass("ust-sess-label").map((n) => h.textOf(n));
  assert.deepEqual(labels, ["换代后的会话"], "只显示新代次的页一");
  assert.equal(h.nodesOfClass("ust-sess").length, 1, "旧页的行没有残留");
});

// ── Task 2：所有 token 展示使用万/亿/万亿 ────────────────────
const LARGE_MODELS = ["model-a", "model-b", "model-c", "model-d", "model-e", "model-f", "model-g", "model-h"];
const largeModelRows = (values) => LARGE_MODELS.map((model, index) => ({
  model, color: "#1D5FD0", total: values[index], input: values[index], output: 0, cacheRead: 0, cacheWrite: 0,
}));
const LARGE_DAYS = [
  { date: "2026-11-20", total: 12_340_000, turns: 3, byModel: largeModelRows([9_000_000, 1_000_000, 500_000, 400_000, 300_000, 300_000, 400_000, 440_000]) },
  { date: "2026-11-21", total: 223_410_000, turns: 3, byModel: largeModelRows([160_000_000, 30_000_000, 15_000_000, 7_000_000, 5_000_000, 3_000_000, 2_000_000, 1_410_000]) },
  { date: "2026-11-22", total: 22_341_000_000, turns: 3, byModel: largeModelRows([16_500_000_000, 3_000_000_000, 1_500_000_000, 600_000_000, 400_000_000, 200_000_000, 141_000_000, 0]) },
];
const LARGE_TOTALS = largeModelRows([16_669_000_000, 3_031_000_000, 1_515_500_000, 607_400_000, 405_300_000, 203_300_000, 143_400_000, 1_850_000]);
const LARGE_RAW_VALUES = [
  "44882000000", "44,882,000,000", "22341000000", "22,341,000,000",
  "22576750000", "22,576,750,000", "7525583333.333333", "7,525,583,333.333333",
  "18669000000", "18,669,000,000", "16669000000", "16,669,000,000", "12340000", "12,340,000",
];

async function bootLargeTokens() {
  const h = createHarness();
  h.setResponder((req) => {
    if (req.path === "/api/usage-stats") {
      const base = h.summaryBody("gen-1");
      return {
        status: 200,
        body: {
          ...base,
          sessionCount: 12_345,
          messageCount: 678_901,
          summary: { ...base.summary, totalTokens: 44_882_000_000, peakDayTokens: 22_341_000_000 },
          grandTotal: 22_576_750_000,
          topModel: { name: "model-a", color: "#1D5FD0", tokens: 16_669_000_000, percent: 74 },
          totals: LARGE_TOTALS,
          days: LARGE_DAYS,
          warnings: [],
        },
      };
    }
    if (req.path === "/api/usage-stats/detail") {
      return {
        status: 200,
        body: {
          ok: true, generation: "gen-1", model: "model-a", from: "2026-11-20", to: "2026-11-22",
          projects: [{ key: paths.ALPHA, label: "app", cwd: "C:\\work\\alpha\\app", total: 18_669_000_000, input: 10_000_000_000, output: 1_000_000_000, cacheRead: 7_000_000_000, cacheWrite: 669_000_000, sessionCount: 12_345 }],
        },
      };
    }
    if (req.path === "/api/usage-stats/detail/sessions") {
      return {
        status: 200,
        body: {
          ok: true, generation: "gen-1", nextOffset: null, titles: {},
          sessions: [{ id: "sess-large", label: "大用量会话", last: 0, total: 12_340_000, input: 2_340_000, output: 1_230_000, cacheRead: 6_890_000, cacheWrite: 1_880_000, projectKey: paths.ALPHA }],
        },
      };
    }
    return null;
  });
  await h.mount();
  await h.click("全部");
  return h;
}

function metricWithLabel(h, label) {
  return h.nodesOfClass("ust-metric").find((node) => h.textOf(node).includes(label));
}

function assertNoRawLargeTokenOutput(h) {
  const rendered = h.nodeList.flatMap((node) => [
    h.textOf(node), node.props.title, node.props["aria-label"], node.props["aria-description"], node.props["aria-valuetext"],
  ]).filter((value) => typeof value === "string").join("\n");
  for (const raw of LARGE_RAW_VALUES) assert.ok(!rendered.includes(raw), "渲染文本/title/aria 不含原始大数 " + raw);
}

async function enterTokenTarget(h, node, eventName, event = {}) {
  assert.ok(node && typeof node.props[eventName] === "function", "token 图表目标存在且可交互");
  node.props[eventName]({ clientX: 1000, clientY: 100, preventDefault() {}, stopPropagation() {}, ...event });
  await h.flush();
}

async function hoverHeatmapMatch(h, predicate) {
  const seen = [];
  for (const cell of h.nodesOfClass("ust-hitcell")) {
    await enterTokenTarget(h, cell, "onMouseEnter");
    const title = h.findByClass("ust-tip-title");
    const body = h.findByClass("ust-tip-body");
    if (title && body) {
      const pair = [h.textOf(title), h.textOf(body)];
      seen.push(pair);
      if (predicate(...pair)) return;
    }
  }
  assert.fail("未找到目标热力图提示格：" + JSON.stringify(seen.slice(-5)));
}

test("testLargeTokenSummaryWindowAndDailyAverageMetricsUseCompactValues", async () => {
  const h = await bootLargeTokens();
  const expected = [
    ["累计 Token", "448.82亿", "每一次使用，都在这里积累"],
    ["单日峰值", "223.41亿", "历史最高一天"],
    ["窗口 Token", "225.77亿", "全部"],
    ["日均", "75.26亿", "按活跃天平均"],
    ["会话累计", "12,345", "全部历史"],
    ["消息累计", "678,901", "全部历史"],
  ];
  for (const [label, value, sub] of expected) {
    const metric = metricWithLabel(h, label);
    assert.ok(metric, "存在指标 " + label);
    assert.equal(h.textOf(h.findIn(metric, (node) => h.hasClass(node, "ust-metric-value"))), value, label + " 主值");
    assert.equal(h.textOf(h.findIn(metric, (node) => h.hasClass(node, "ust-metric-sub"))), sub, label + " 副值");
  }
  assertNoRawLargeTokenOutput(h);
});

test("testLargeTokenHeatmapTooltipsPeakAndCumulativeValuesUseCompactValues", async () => {
  const h = await bootLargeTokens();
  assert.deepEqual(h.nodesOfClass("ust-callout").map((node) => h.textOf(node)).sort(), ["峰值 223.41亿", "223.41亿"].sort(), "热力图和趋势峰值都标注日合计，均为紧凑值");

  await hoverHeatmapMatch(h, (title) => title === "11 月 20 日");
  assert.equal(h.textOf(h.findByClass("ust-tip-body")), "1234万 tokens · 3 轮", "每日热力图提示");
  await hoverHeatmapMatch(h, (title) => title === "11 月 21 日");
  assert.equal(h.textOf(h.findByClass("ust-tip-body")), "2.23亿 tokens · 3 轮", "另一日热力图提示");

  await h.click("累计");
  await hoverHeatmapMatch(h, (title) => title === "11 月 21 日");
  assert.equal(h.textOf(h.findByClass("ust-tip-body")), "累计 2.36亿 tokens", "累计热力图提示");

  await h.click("每周");
  await hoverHeatmapMatch(h, (title) => title === "11 月 19 日 至 11 月 25 日");
  assert.equal(h.textOf(h.findByClass("ust-tip-body")), "225.77亿 tokens", "每周热力图提示");
  assertNoRawLargeTokenOutput(h);
});

test("testLargeTokenTrendAxisAndSingleCompactTooltipTotalUseCompactValues", async () => {
  const h = await bootLargeTokens();
  const trend = h.find((node) => h.hasClass(node, "ust-block") && h.findIn(node, (child) => h.hasClass(child, "ust-legend")));
  assert.ok(trend, "存在趋势图");
  assert.ok(h.findIn(trend, (node) => h.hasClass(node, "ust-axis") && h.textOf(node) === "223.41亿"), "Y 轴按堆叠后的日合计定标且紧凑");

  const hit = h.find((node) => h.hasClass(node, "ust-hit"));
  await enterTokenTarget(h, hit, "onMouseMove", {
    clientX: 10_000,
    currentTarget: { getBoundingClientRect: () => ({ left: 0 }) },
  });
  const bodies = h.nodesOfClass("ust-tip-body");
  assert.equal(bodies.length, 1, "趋势提示只显示一个总量，不再 raw + compact 重复");
  assert.equal(h.textOf(bodies[0]), "223.41亿 tokens", "趋势提示总量紧凑且唯一");
  assert.deepEqual(h.nodesOfClass("ust-tip-val").map((node) => h.textOf(node)), ["165亿", "30亿", "15亿", "6亿", "7.41亿"], "趋势各模型行紧凑（末行是灰「其他」）");
  assertNoRawLargeTokenOutput(h);
});

test("testLargeTokenDonutCenterTooltipModelListAndFoldedChildrenUseCompactValues", async () => {
  const h = await bootLargeTokens();
  assert.equal(h.textOf(h.findByClass("ust-donut-center")), "225.77亿tokens", "环形图中心紧凑");
  const modelValues = h.nodesOfClass("ust-model-sub").map((node) => h.textOf(node));
  assert.deepEqual(modelValues, ["166.69亿", "30.31亿", "15.16亿", "6.07亿", "7.54亿"], "模型列表紧凑：" + JSON.stringify(modelValues));

  await enterTokenTarget(h, h.find((node) => h.hasClass(node, "ust-hitband")), "onMouseEnter");
  assert.equal(h.textOf(h.findByClass("ust-tip-body")), "166.69亿 tokens · 73.8%", "环形图提示紧凑且百分比不变");

  await h.key("展开其他 4 个模型", "Enter");
  assert.deepEqual(h.nodesOfClass("ust-model-child-val").map((node) => h.textOf(node)), ["4.05亿", "2.03亿", "1.43亿", "185万"], "展开的折叠子模型紧凑");
  assertNoRawLargeTokenOutput(h);
});

test("testLargeTokenProjectSessionTitlesAndExpandedBucketsUseCompactValues", async () => {
  const h = await bootLargeTokens();
  await h.click("选择模型 model-a");
  const project = h.findByAria(projectAria(h, paths.ALPHA));
  const projectTotal = h.findIn(project, (node) => h.hasClass(node, "ust-drill-total"));
  assert.equal(h.textOf(projectTotal), "186.69亿 tokens", "项目总量可见文本紧凑");
  assert.equal(projectTotal.props.title, "186.69亿 tokens", "项目原生 title 紧凑");
  assert.equal(h.textOf(h.findIn(project, (node) => h.hasClass(node, "ust-drill-count"))), "会话数 12,345", "项目会话计数保持完整格式");

  await h.click(projectAria(h, paths.ALPHA));
  const sessionRow = h.find((node) => h.hasClass(node, "ust-sess-row"));
  const sessionTotal = h.findIn(sessionRow, (node) => h.hasClass(node, "ust-sess-total"));
  assert.equal(h.textOf(sessionTotal), "1234万 tokens", "会话总量可见文本紧凑");
  assert.equal(sessionTotal.props.title, "1234万 tokens", "会话原生 title 紧凑");

  await h.click("展开会话 大用量会话");
  const pairs = {};
  for (const bucket of h.nodesOfClass("ust-bucket")) {
    pairs[h.textOf(h.findIn(bucket, (node) => h.hasClass(node, "ust-bucket-lab")))] =
      h.textOf(h.findIn(bucket, (node) => h.hasClass(node, "ust-bucket-val")));
  }
  assert.deepEqual(pairs, { 输入: "234万", 输出: "123万", 缓存读: "689万", 缓存写: "188万", 缓存命中: "62.02%" }, "展开桶紧凑且缓存命中率不变");
  assertNoRawLargeTokenOutput(h);
});

test("testRankingMoreActionIsCompactWithoutChangingDetailPagination", async () => {
  const h = await boot();
  const rankingPanel = h.findByClass("ust-top-sessions");
  assert.ok(h.hasClass(rankingPanel, "ust-drill--ranking"), "排行榜视图有独立的紧凑布局范围");

  const rankingMore = h.find((node) => h.hasClass(node, "ust-drill-more"));
  assert.ok(rankingMore, "有下一页时显示查看更多排名入口");
  assert.ok(h.hasClass(rankingMore, "ust-btn--ghost"), "排行榜入口采用轻量文字按钮");

  const css = fs.readFileSync(path.join(__dirname, "..", "build", "panel.css"), "utf8");
  const cardRule = /\.ust-drill--ranking\s*\{([^}]*)\}/.exec(css);
  assert.ok(cardRule && /padding-bottom\s*:\s*12px/.test(cardRule[1]), "排行榜卡片收紧底部留白");
  const footerRule = /\.ust-drill--ranking\s*>\s*\.ust-drill-foot\s*\{([^}]*)\}/.exec(css);
  assert.ok(footerRule && /justify-content\s*:\s*center/.test(footerRule[1]), "查看更多入口居中对齐");
  assert.ok(/margin-top\s*:\s*-12px/.test(footerRule[1]) && /padding-top\s*:\s*0/.test(footerRule[1]), "列表与入口之间不再叠加多余留白");
  const actionRule = /\.ust-drill--ranking\s+\.ust-drill-more\s*\{([^}]*)\}/.exec(css);
  assert.ok(actionRule && /min-width\s*:\s*0/.test(actionRule[1]) && /font-size\s*:\s*11px/.test(actionRule[1]), "入口文字缩小到 11px，宽度随文案收缩");
  const sessionRule = /\.ust-drill--ranking\s+\.ust-sess\s*\{([^}]*)\}/.exec(css);
  assert.ok(sessionRule && /padding\s*:\s*10px\s+0/.test(sessionRule[1]), "排行榜会话行垂直间距压缩到 10px");
  const buttonRule = /^\.ust-btn\s*\{([^}]*)\}/m.exec(css);
  assert.ok(buttonRule && /min-height\s*:\s*36px/.test(buttonRule[1]), "紧凑入口仍保留 36px 操作高度");

  await h.click("选择模型 model-a");
  await h.click(projectAria(h, paths.ALPHA));
  const detailMore = h.find((node) => h.hasClass(node, "ust-drill-more"));
  assert.ok(detailMore, "会话明细仍有加载更多入口");
  assert.equal(h.hasClass(detailMore, "ust-btn--ghost"), false, "会话明细按钮样式保持原样");
  assert.equal(h.hasClass(h.findByClass("ust-top-sessions"), "ust-drill--ranking"), false, "明细视图不继承排行榜专属布局");
});

// ── 运行 ────────────────────────────────────────────────────
(async () => {
  let failed = 0;
  for (const item of TESTS) {
    try {
      await item.fn();
      console.log("  PASS " + item.name);
    } catch (error) {
      failed++;
      const message = String((error && error.message) || error).split("\n").slice(0, 8).join("\n         ");
      console.log("  FAIL " + item.name + "\n         " + message);
    }
  }
  console.log("\n" + (TESTS.length - failed) + "/" + TESTS.length + " passed");
  process.exit(failed ? 1 : 0);
})();
