/* 会话身份 + 纯用量归组口径：解析器元数据、项目路径归一化、闭区间用量、同 id 选源。
 * 这些是后续「宿主账本 → 项目/会话明细 → 前端下钻」共用的唯一口径。
 * 运行：node tests/usage-core.cjs（失败退出码 1）
 */
const assert = require("node:assert/strict");
const path = require("node:path");
const zlib = require("node:zlib");
const { pathToFileURL } = require("node:url");

const CORE_URL = pathToFileURL(path.join(__dirname, "..", "lib", "usage-core.mjs")).href;
const SCAN_URL = pathToFileURL(path.join(__dirname, "..", "lib", "scan-core.mjs")).href;

let core;
let scan;

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

const IS_WIN = process.platform === "win32";
const ROOT_WORK = IS_WIN ? "C:\\work" : "/work";
const ROOT_OTHER = IS_WIN ? "C:\\other" : "/other";
const cwdUnder = (root, name) => (IS_WIN ? `${root}\\${name}` : `${root}/${name}`);
const MODEL = "model-a";
const FROM = "2026-11-01";
const TO = "2026-11-30";
const ZERO = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

function usageOn(date, model, buckets) {
  return { [date]: { [model]: buckets } };
}

function makeSession(id, cwd, u) {
  return { id, cwd, label: null, created: 0, last: 0, ver: 4, m: 0, t: {}, u, h: {} };
}

function parseText(text) {
  const state = scan.newSessionState();
  const ctx = { header: null, currentModel: "other", lastTurn: null, badLines: 0 };
  scan.parseSessionText(text, ctx, state);
  return { state, ctx };
}

function parseZstd(text) {
  const state = scan.newSessionState();
  const ctx = { header: null, currentModel: "other", lastTurn: null, badLines: 0 };
  scan.parseSessionBuffer(zlib.zstdCompressSync(Buffer.from(text, "utf8")), ctx, state);
  return { state, ctx };
}

// ---------------------------------------------------------------- parser ----
const T0 = new Date(2026, 10, 1, 10, 30, 0).getTime(); // 本地时间，dateKey 可预测
const HEADER = {
  type: "session",
  version: 4,
  id: "session-11111111-2222-3333-4444-555555555555",
  createdAt: T0,
  cwd: "C:\\Users\\Admin\\proj",
};

function usageLine(seq, time, model, buckets) {
  return JSON.stringify({
    type: "assistant/message",
    seq,
    time,
    data: {
      turn: 1,
      step: seq,
      message: { role: "assistant", source: { provider: "p", model } },
      usage: {
        inputTokens: buckets[0],
        outputTokens: buckets[1],
        cacheReadTokens: buckets[2],
        cacheWriteTokens: buckets[3],
      },
    },
  });
}

const SESSION_TEXT = [
  JSON.stringify(HEADER),
  JSON.stringify({ type: "request/context", seq: 0, time: T0, data: { model: MODEL } }),
  JSON.stringify({ type: "step/end", seq: 1, time: T0, data: { turn: 1 } }),
  usageLine(2, T0, MODEL, [7, 3, 2, 1]),
].join("\n") + "\n";

test("导出齐全：Task 1 的纯函数接口", () => {
  for (const name of ["normalizeProjectKey", "usageForWindow", "selectCanonicalSource", "projectRows"]) {
    assert.equal(typeof core[name], "function", `lib/usage-core.mjs 缺少导出 ${name}`);
  }
  for (const name of ["newSessionState", "parseSessionLine", "parseSessionBuffer", "parseSessionText"]) {
    assert.equal(typeof scan[name], "function", `lib/scan-core.mjs 缺少导出 ${name}`);
  }
});

test("newSessionState 增加 id/cwd 且保留原有字段", () => {
  assert.deepEqual(scan.newSessionState(), {
    m: 0,
    t: {},
    u: {},
    h: {},
    last: 0,
    created: 0,
    ver: 0,
    id: null,
    cwd: null,
  });
});

test("解析器保留 header 的 id/cwd（文本路径）", () => {
  const day = scan.dateKey(T0);
  const { state, ctx } = parseText(SESSION_TEXT);
  assert.equal(ctx.header.id, HEADER.id);
  assert.equal(state.id, HEADER.id, "header.id 必须保留");
  assert.equal(state.cwd, HEADER.cwd, "header.cwd 必须保留（原始字符串，不做归一化）");
  assert.equal(state.ver, 4);
  assert.equal(state.created, T0);
  assert.equal(state.m, 1);
  assert.equal(state.t[day], 1);
  assert.deepEqual(state.u[day][MODEL], [7, 3, 2, 1], "原有用量聚合不变");
  assert.equal(ctx.badLines, 0);
});

test("解析器保留 header 的 id/cwd（zstd 路径，宿主真实格式）", () => {
  const day = scan.dateKey(T0);
  const { state } = parseZstd(SESSION_TEXT);
  assert.equal(state.id, HEADER.id);
  assert.equal(state.cwd, HEADER.cwd);
  assert.equal(state.ver, 4);
  assert.equal(state.created, T0);
  assert.deepEqual(state.u[day][MODEL], [7, 3, 2, 1]);
});

test("解析器缺字段/类型错误时 id/cwd 保持 null，用量不丢", () => {
  const body = JSON.stringify({ type: "request/context", seq: 0, time: T0, data: { model: MODEL } })
    + "\n" + usageLine(1, T0, MODEL, [4, 2, 0, 0]) + "\n";
  const legacy = parseText(JSON.stringify({ type: "session", version: 3, createdAt: T0 }) + "\n" + body).state;
  assert.equal(legacy.id, null);
  assert.equal(legacy.cwd, null);
  assert.equal(legacy.ver, 3);
  assert.equal(legacy.m, 1, "缺身份也必须照常统计用量");
  assert.deepEqual(legacy.u[scan.dateKey(T0)][MODEL], [4, 2, 0, 0]);

  const wrongTypes = parseText(JSON.stringify({ type: "session", version: 4, id: 42, cwd: "" }) + "\n").state;
  assert.equal(wrongTypes.id, null, "非字符串 id 不采用");
  assert.equal(wrongTypes.cwd, null, "空字符串 cwd 不采用");

  const emptyId = parseText(JSON.stringify({ type: "session", version: 4, id: "", cwd: 99 }) + "\n").state;
  assert.equal(emptyId.id, null);
  assert.equal(emptyId.cwd, null);

  const idOnly = parseText(JSON.stringify({ type: "session", version: 4, id: "session-x" }) + "\n").state;
  assert.equal(idOnly.id, "session-x");
  assert.equal(idOnly.cwd, null);
});

// ---------------------------------------------------------------- helpers ---
test("testUsageForWindowUsesExactModelAndInclusiveDates：精确模型 + 闭区间日期", () => {
  const session = {
    u: {
      "2026-10-31": { [MODEL]: [1000, 0, 0, 0] },
      "2026-11-01": { [MODEL]: [1, 2, 3, 4], "model-b": [10, 20, 30, 40], other: [100, 0, 0, 0] },
      "2026-11-02": { [MODEL]: [5, 6, 7, 8] },
      "2026-11-03": { [MODEL]: [9, 9, 9, 9] },
    },
  };

  assert.deepEqual(
    core.usageForWindow(session, MODEL, "2026-11-01", "2026-11-02"),
    { input: 6, output: 8, cacheRead: 10, cacheWrite: 12, total: 36 },
    "只累加区间内、且模型完全相同的四个桶",
  );
  assert.equal(
    core.usageForWindow(session, MODEL, "2026-11-02", "2026-11-02").total,
    26,
    "from/to 同日时两端都算（闭区间）",
  );
  assert.equal(core.usageForWindow(session, "model-b", "2026-11-01", "2026-11-03").total, 100);
  assert.equal(core.usageForWindow(session, "model", "2026-11-01", "2026-11-03").total, 0, "模型必须精确匹配，不能前缀/模糊匹配");
  assert.equal(core.usageForWindow(session, "other", "2026-11-01", "2026-11-03").total, 100, "other 只是普通模型键，不特殊处理");
  assert.equal(core.usageForWindow(session, MODEL, "2026-11-03", "2026-11-01").total, 0, "反向区间没有交集");

  // 容错：任何畸形输入都只回零，不抛异常
  for (const bad of [null, {}, { u: "nope" }, { u: { "2026-11-01": null } }, { u: { "2026-11-01": { [MODEL]: "x" } } }]) {
    assert.deepEqual(core.usageForWindow(bad, MODEL, FROM, TO), ZERO);
  }
  assert.deepEqual(core.usageForWindow(session, undefined, FROM, TO), ZERO);

  const weird = { u: { "2026-11-01": { [MODEL]: [1, "2", null, undefined, 999] } } };
  const result = core.usageForWindow(weird, MODEL, FROM, TO);
  assert.deepEqual(result, { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, total: 3 });
  assert.equal(result.input + result.output + result.cacheRead + result.cacheWrite, result.total);

  assert.equal(core.usageForWindow({ u: { "2026-11-01": { [MODEL]: [5] } } }, MODEL, FROM, TO).total, 5, "短数组按缺省 0 处理");
});

test("testSameBasenameDifferentPathsStaySeparate：同 basename 的不同路径不合并", () => {
  // Windows 规则（显式 platform，不受宿主机影响）
  assert.equal(core.normalizeProjectKey("C:\\Work\\Alpha\\", "win32"), "c:\\work\\alpha");
  assert.equal(core.normalizeProjectKey("c:/work//alpha", "win32"), "c:\\work\\alpha", "分隔符等价、重复折叠、盘符大小写归一");
  assert.equal(core.normalizeProjectKey("C:\\", "win32"), "c:\\", "盘根保留分隔符，和盘相对路径区分");
  assert.equal(core.normalizeProjectKey("C:", "win32"), "c:");
  assert.notEqual(
    core.normalizeProjectKey("C:\\one\\proj", "win32"),
    core.normalizeProjectKey("C:\\two\\proj", "win32"),
    "不同完整路径永不相等",
  );
  assert.equal(core.normalizeProjectKey("\\\\server\\share\\proj\\", "win32"), "\\\\server\\share\\proj");
  assert.equal(core.normalizeProjectKey("//server/share/proj", "win32"), "\\\\server\\share\\proj", "UNC 前导双分隔符保留");
  assert.equal(core.normalizeProjectKey("///", "win32"), "\\", "纯分隔符是当前盘根，不是 UNC");
  assert.equal(core.normalizeProjectKey("//", "win32"), "\\");

  // POSIX 规则：大小写保留，只折叠分隔符 / 去尾部分隔符
  assert.equal(core.normalizeProjectKey("/srv//one/proj/", "posix"), "/srv/one/proj");
  assert.equal(core.normalizeProjectKey("/", "posix"), "/");
  assert.notEqual(core.normalizeProjectKey("/srv/One/proj", "posix"), core.normalizeProjectKey("/srv/one/proj", "posix"), "POSIX 不折叠大小写");
  assert.notEqual(core.normalizeProjectKey("/srv/one/proj", "posix"), core.normalizeProjectKey("/srv/two/proj", "posix"));

  // 非法输入
  for (const bad of [null, undefined, 42, "", "   ", {}, []]) {
    assert.equal(core.normalizeProjectKey(bad, "win32"), null, `非法 cwd ${JSON.stringify(bad)} 应回 null`);
  }

  // 相同 basename、不同路径：两行，label 相同但 key 不同，显示原始路径
  const one = cwdUnder(ROOT_WORK, "proj");
  const two = cwdUnder(ROOT_OTHER, "proj");
  const rows = core.projectRows(
    [
      makeSession("s-one", one, usageOn("2026-11-02", MODEL, [10, 0, 0, 0])),
      makeSession("s-two", two, usageOn("2026-11-02", MODEL, [10, 0, 0, 0])),
    ],
    MODEL,
    FROM,
    TO,
  );
  assert.equal(rows.length, 2, "同 basename 不能合并成一行");
  assert.deepEqual(rows.map((r) => r.label), ["proj", "proj"]);
  assert.notEqual(rows[0].key, rows[1].key);
  assert.ok(rows[0].key < rows[1].key, "总量相同时按 key 升序，结果确定");
  assert.deepEqual(new Set(rows.map((r) => r.cwd)), new Set([one, two]), "显示路径是原始记录值");

  // 大小写不同的记录路径归到同一 key，但 label 仍保留记录时的写法
  const mixed = IS_WIN ? "C:\\Work\\Alpha\\" : "/Work/Alpha/";
  const mixedRows = core.projectRows(
    [makeSession("s-mixed", mixed, usageOn("2026-11-02", MODEL, [3, 0, 0, 0]))],
    MODEL,
    FROM,
    TO,
  );
  assert.equal(mixedRows.length, 1);
  assert.equal(mixedRows[0].label, "Alpha");
  assert.equal(mixedRows[0].cwd, mixed);

  // 盘根 label 用盘符本身；POSIX 根用 "/"
  const root = IS_WIN ? "C:\\" : "/";
  const rootRows = core.projectRows(
    [makeSession("s-root", root, usageOn("2026-11-02", MODEL, [5, 0, 0, 0]))],
    MODEL,
    FROM,
    TO,
  );
  assert.equal(rootRows.length, 1);
  assert.equal(rootRows[0].label, IS_WIN ? "C:" : "/");
  assert.equal(rootRows[0].cwd, root);
});

test("testLegacyIdentityAndMissingCwdRemainVisible：缺 id/cwd 的用量仍然可见", () => {
  const legacy = makeSession(null, null, usageOn("2026-11-02", MODEL, [21, 0, 0, 0]));
  const partial = makeSession("session-x", undefined, usageOn("2026-11-03", MODEL, [9, 0, 0, 0]));

  assert.equal(core.usageForWindow(legacy, MODEL, FROM, TO).total, 21, "缺身份不影响用量求和");

  const rows = core.projectRows([legacy, partial], MODEL, FROM, TO);
  assert.equal(rows.length, 1, "所有缺 cwd 的会话归入同一个组");
  assert.deepEqual(rows[0], {
    key: "\u0000unavailable",
    label: "工作目录不可用",
    cwd: null,
    total: 30,
    input: 30,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    sessionCount: 2,
  });
  // 保留值：NUL 前缀不可能出现在真实文件系统路径里，因此不会和归一化路径撞键
  assert.equal(rows[0].key.charCodeAt(0), 0);

  // 纯空白 cwd 归一化不出 key，同样归入不可用组，而不是被丢掉
  const blank = makeSession("session-y", "   ", usageOn("2026-11-04", MODEL, [1, 0, 0, 0]));
  const blankRows = core.projectRows([blank], MODEL, FROM, TO);
  assert.equal(blankRows.length, 1);
  assert.equal(blankRows[0].key, "\u0000unavailable");
  assert.equal(blankRows[0].total, 1);
});

test("testProjectRowsSortByTotalAndSearchPath：总量排序 + 文件夹/路径搜索", () => {
  const alphaCwd = cwdUnder(ROOT_WORK, "alpha");
  const betaCwd = cwdUnder(ROOT_WORK, "beta");
  const gammaCwd = cwdUnder(ROOT_OTHER, "gamma");

  const sessions = [
    makeSession("s-alpha-1", alphaCwd, usageOn("2026-11-02", MODEL, [10, 10, 10, 10])),
    // 窗口外 / 其它模型：不能把项目抬进结果，也不能让 sessionCount +1
    makeSession("s-alpha-old", alphaCwd, usageOn("2026-12-02", MODEL, [999, 999, 999, 999])),
    makeSession("s-alpha-other", alphaCwd, usageOn("2026-11-06", "model-b", [777, 777, 777, 777])),
    makeSession("s-beta", betaCwd, usageOn("2026-11-03", MODEL, [15, 15, 15, 15])),
    makeSession("s-missing", null, usageOn("2026-11-07", MODEL, [30, 0, 0, 0])),
    makeSession("s-alpha-2", alphaCwd, usageOn("2026-11-05", MODEL, [15, 15, 15, 15])),
    makeSession("s-gamma", gammaCwd, usageOn("2026-11-04", MODEL, [15, 15, 15, 15])),
  ];

  const rows = core.projectRows(sessions, MODEL, FROM, TO);
  assert.deepEqual(rows.map((r) => r.label), ["alpha", "beta", "gamma", "工作目录不可用"], "总量降序，同量按 label 升序");
  assert.deepEqual(rows.map((r) => r.total), [100, 60, 60, 30]);

  const alphaExpectedKey = IS_WIN ? "c:\\work\\alpha" : "/work/alpha";
  assert.deepEqual(rows[0], {
    key: alphaExpectedKey,
    label: "alpha",
    cwd: alphaCwd,
    total: 100,
    input: 25,
    output: 25,
    cacheRead: 25,
    cacheWrite: 25,
    sessionCount: 2,
  }, "四个桶相加 = total；窗口外/别的模型都不计入 sessionCount");
  assert.equal(rows[0].input + rows[0].output + rows[0].cacheRead + rows[0].cacheWrite, rows[0].total);

  const search = (query) => core.projectRows(sessions, MODEL, FROM, TO, query).map((r) => r.label);
  assert.deepEqual(search("alpha"), ["alpha"], "命中文件夹名");
  assert.deepEqual(search("ALPHA"), ["alpha"], "大小写不敏感");
  assert.deepEqual(search("work"), ["alpha", "beta"], "命中完整路径（同根目录两个项目）");
  assert.deepEqual(search("other"), ["gamma"], "只出现在路径里的片段也能命中");
  assert.deepEqual(search("工作"), ["工作目录不可用"], "缺路径组按中文 label 可搜");
  assert.deepEqual(search("zzz"), []);
  assert.equal(core.projectRows(sessions, MODEL, FROM, TO, "alpha")[0].total, 100, "过滤不改动总量");
  assert.equal(core.projectRows(sessions, MODEL, FROM, TO, "   ").length, 4, "纯空白搜索等同不过滤");
  assert.equal(core.projectRows(sessions, MODEL, FROM, TO, null).length, 4, "非字符串 query 不炸");
  assert.deepEqual(core.projectRows(null, MODEL, FROM, TO), []);
  assert.deepEqual(core.projectRows([], MODEL, FROM, TO), []);
  assert.deepEqual(core.projectRows([null, 42, { u: {} }], MODEL, FROM, TO), [], "畸形 session 跳过而不抛异常");
});

test("testSameIdSourcesChooseOneContribution：同 id 多份源只取一份贡献", () => {
  // 排名：ver 降序 → size 降序 → mtime 降序 → path 升序
  const candidates = [
    { id: "session-dup", path: "C:\\sessions\\a\\session.v3.jsonl.zstd", ver: 3, size: 4096, mtimeMs: 1000, rev: "aaa" },
    { id: "session-dup", path: "C:\\sessions\\b\\session.v4.jsonl.zstd", ver: 4, size: 1024, mtimeMs: 500, rev: "bbb" },
  ];
  const before = JSON.stringify(candidates);
  const picked = core.selectCanonicalSource(candidates);
  assert.equal(picked.path, "C:\\sessions\\b\\session.v4.jsonl.zstd", "格式版本高的优先，即使文件更小/更旧");
  assert.equal(picked, candidates[1], "返回命中的原对象");
  assert.equal(JSON.stringify(candidates), before, "不得修改输入（含顺序）");

  const pick = (list) => core.selectCanonicalSource(list);
  const base = { id: "s", ver: 4, size: 100, mtimeMs: 100, path: "b" };
  assert.equal(pick([{ ...base, ver: 4 }, { ...base, ver: 5, size: 1 }]).ver, 5, "版本优先于大小");
  assert.equal(pick([{ ...base, size: 100 }, { ...base, size: 200 }]).size, 200, "同版本比大小");
  assert.equal(pick([{ ...base, mtimeMs: 100 }, { ...base, mtimeMs: 200 }]).mtimeMs, 200, "同版本同大小比 mtime");
  assert.equal(pick([{ ...base, path: "b" }, { ...base, path: "a" }]).path, "a", "全都相同按 path 升序，结果确定");
  assert.equal(pick([{}, { ...base }]).ver, 4, "缺失字段当作最低");
  for (const empty of [undefined, null, [], {}, "x"]) {
    assert.equal(core.selectCanonicalSource(empty), null, `空候选 ${JSON.stringify(empty)} 回 null`);
  }

  // 组合：同一个 id 在两条路径下各有一份日志 → 只把选中的那份并进会话账本
  const sources = [
    { ...candidates[0], usage: [5, 0, 0, 0] },
    { ...candidates[1], usage: [11, 0, 0, 0] },
  ];
  const chosen = core.selectCanonicalSource(sources);
  const sessions = [
    makeSession(chosen.id, cwdUnder(ROOT_WORK, "dup"), usageOn("2026-11-02", MODEL, chosen.usage)),
  ];
  const rows = core.projectRows(sessions, MODEL, FROM, TO);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].total, 11, "同一 id 只贡献一次（不是 5 + 11）");
  assert.equal(rows[0].sessionCount, 1);
});

// ----------------------------------------------------------------- runner ---
(async () => {
  try {
    core = await import(CORE_URL);
  } catch (error) {
    console.error("FAIL 无法加载 lib/usage-core.mjs：" + (error && error.message ? error.message : error));
    console.error("      Task 1 要求先实现 lib/usage-core.mjs 的纯函数接口。");
    process.exit(1);
  }
  scan = await import(SCAN_URL);

  let failed = 0;
  for (const item of tests) {
    try {
      await item.fn();
      console.log("  ok  " + item.name);
    } catch (error) {
      failed += 1;
      console.error("  FAIL " + item.name);
      const message = String((error && error.message) || error);
      for (const line of message.split("\n")) console.error("       " + line);
    }
  }
  if (failed > 0) {
    console.error(`\nFAILED: ${failed}/${tests.length} 项检查失败`);
    process.exit(1);
  }
  console.log(`\nOK: ${tests.length} 项 usage-core 检查通过`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
