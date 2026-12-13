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

test("导出齐全：Task 1 的纯函数接口 + Task 2 的账本/迁移接口 + Task 3 的明细接口", () => {
  for (const name of [
    "normalizeProjectKey", "usageForWindow", "selectCanonicalSource", "projectRows",
    // Task 2：稳定会话键、v3→v4 迁移、只清源索引的纯函数
    "sessionKeyFor", "sourceFallbackKey", "createSessionRecord", "emptyLegacy",
    "migrateV3State", "pruneMissingSources", "identityWarningsOf",
    // Task 3：明细分页、legacy 兜底、项目行排序、快照恢复账本
    "sessionPage", "legacyFromCache", "legacyUsageForWindow", "sortProjectRows",
    "stateFromSnapshot",
  ]) {
    assert.equal(typeof core[name], "function", `lib/usage-core.mjs 缺少导出 ${name}`);
  }
  assert.equal(core.UNAVAILABLE_PROJECT_KEY, "\u0000unavailable");
  assert.equal(core.UNAVAILABLE_PROJECT_LABEL, "工作目录不可用");
  assert.equal(core.LEGACY_PROJECT_KEY, "\u0000legacy");
  assert.equal(core.LEGACY_PROJECT_LABEL, "归属不可用（仅历史汇总）");
  assert.equal(core.SESSION_PAGE_SIZE, 50, "会话分页固定 50 条/页");
  assert.equal(core.STATE_SCHEMA, 4, "STATE_SCHEMA 必须是 4");
  assert.equal(core.CACHE_SCHEMA_V3, 3, "v3 缓存常量保持不变（迁移输入）");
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

test("全模型窗口合计遇到极大有限输入时仍返回有限计数", () => {
  const tooLarge = 1e308;
  const sessions = [
    makeSession("overflow-a", "/project", usageOn(FROM, "model-a", [tooLarge, 0, 0, 0])),
    makeSession("overflow-b", "/project", usageOn(FROM, "model-b", [tooLarge, 0, 0, 0])),
  ];
  const projects = core.distributionProjects(sessions, null, { from: FROM, to: FROM });
  const ranking = core.rankedSessions(sessions, { from: FROM, to: FROM });
  assert.equal(projects.length, 1);
  assert.equal(projects[0].input, Number.MAX_SAFE_INTEGER);
  assert.equal(projects[0].total, Number.MAX_SAFE_INTEGER);
  assert.equal(ranking.sessions[0].total, Number.MAX_SAFE_INTEGER);
  assert.ok(Number.isSafeInteger(JSON.parse(JSON.stringify(projects[0])).total));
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

// ------------------------------------------------- v4 记账 / v3 迁移 ----
const MIG_DAY = "2026-11-02";
const MIG_DAY2 = "2026-11-03";
const sessionPath = (project, name) => (IS_WIN
  ? `C:\\sessions\\${project}\\${name}.jsonl.zstd`
  : `/sessions/${project}/${name}.jsonl.zstd`);

// 把「账本 sessions + legacy」重新加总，用来和迁移前的缓存对照
function ledgerTotals(sessions, legacy) {
  const usage = new Map(); // date -> Map(model -> [4])
  const turns = new Map();
  let messageCount = 0;
  let sessionCount = 0;
  const addUsage = (u) => {
    for (const [date, models] of Object.entries(u || {})) {
      let byModel = usage.get(date);
      if (!byModel) {
        byModel = new Map();
        usage.set(date, byModel);
      }
      for (const [model, arr] of Object.entries(models || {})) {
        const current = byModel.get(model) || [0, 0, 0, 0];
        for (let i = 0; i < 4; i++) current[i] += Number(arr?.[i]) || 0;
        byModel.set(model, current);
      }
    }
  };
  const addTurns = (t) => {
    for (const [date, n] of Object.entries(t || {})) turns.set(date, (turns.get(date) || 0) + (Number(n) || 0));
  };
  for (const record of Object.values(sessions || {})) {
    sessionCount += 1;
    messageCount += Number(record?.m) || 0;
    addUsage(record?.u);
    addTurns(record?.t);
  }
  addUsage(legacy?.u);
  addTurns(legacy?.t);
  messageCount += Number(legacy?.messageCount) || 0;
  sessionCount += Number(legacy?.sessionCount) || 0;
  return { usage, turns, messageCount, sessionCount };
}

const EMPTY_LEGACY = { u: {}, t: {}, messageCount: 0, sessionCount: 0 };

test("testStableSessionKeysAreNamespacedAndCollisionFree：稳定键命名空间 + 回退身份不撞键", () => {
  assert.equal(core.sessionKeyFor("session-x", "/a/b"), "id:session-x", "有 id 时用 id 命名空间");
  assert.equal(core.sessionKeyFor("", "/a/b"), "path:/a/b", "空 id 走回退身份");
  assert.equal(core.sessionKeyFor(null, "/a//b//"), "path:/a/b", "回退键按 posix 规则归一（折叠/去尾分隔符）");
  assert.equal(core.sessionKeyFor(42, "/a/b"), "path:/a/b", "非字符串 id 不采用");
  assert.equal(core.sessionKeyFor(undefined, IS_WIN ? "C:\\a\\b\\" : "/a/b/"), IS_WIN ? "path:C:/a/b" : "path:/a/b",
    "反斜杠统一成正斜杠，键与平台无关");
  assert.equal(core.sourceFallbackKey(IS_WIN ? "C:\\a//b\\" : "/a//b//"), IS_WIN ? "path:C:/a/b" : "path:/a/b");
  assert.notEqual(
    core.sessionKeyFor("path:/a", "/a"),
    core.sessionKeyFor(null, "/a"),
    "id 里带 path: 前缀也不会和回退键撞（命名空间不同）",
  );
  assert.equal(core.sessionKeyFor(null, "/"), "path:/", "根路径保留 /");
});

test("testMigrateV3StateAndCacheReconcilesWithoutDoubleCounting：迁移保留贡献且不重复计数", () => {
  const livePath = sessionPath("proj-a", "session.v4");
  const copyPath = sessionPath("proj-b", "session.v4");
  const gonePath = sessionPath("proj-gone", "session.v3");
  const liveCwd = cwdUnder(ROOT_WORK, "live");
  const copyCwd = cwdUnder(ROOT_OTHER, "copy");

  const parsedLive = {
    m: 1, t: { [MIG_DAY]: 1 }, u: { [MIG_DAY]: { [MODEL]: [4, 2, 1, 0] } },
    h: { [MIG_DAY]: { 10: { [MODEL]: [4, 2, 1, 0] } } }, last: 1_000, created: 900, ver: 4,
    id: "session-live", cwd: liveCwd,
  };
  // 同 id 的第二份文件（复制/移动残留）：用量更大、文件更小 → 不能拿它当贡献，也不能相加
  const parsedCopy = {
    m: 3, t: { [MIG_DAY]: 3 }, u: { [MIG_DAY]: { [MODEL]: [40, 0, 0, 0] } },
    h: {}, last: 2_000, created: 100, ver: 4, id: "session-live", cwd: copyCwd,
  };

  const stateV3 = {
    schema: 3,
    files: {
      [livePath]: { rev: "old-live", m: 1, t: { [MIG_DAY]: 1 }, u: { [MIG_DAY]: { [MODEL]: [4, 2, 1, 0] } }, h: {}, last: 1_000, created: 900, ver: 4 },
      [copyPath]: { rev: "old-copy", m: 3, t: { [MIG_DAY]: 3 }, u: { [MIG_DAY]: { [MODEL]: [40, 0, 0, 0] } }, h: {}, last: 2_000, created: 100, ver: 4 },
      // 源文件已不存在：只有旧状态里的数字，没有 id/cwd → 回退身份 + cwd:null
      [gonePath]: {
        rev: "gone-1", m: 2, t: { [MIG_DAY]: 2, [MIG_DAY2]: 1 },
        u: { [MIG_DAY]: { "model-legacy": [5, 5, 0, 0] }, [MIG_DAY2]: { "model-legacy": [1, 0, 0, 0] } },
        h: {}, last: 3_000, created: 800, ver: 3,
      },
    },
  };
  const liveSessions = [
    { path: livePath, rev: "live-1", size: 500, mtimeMs: 1_000, parsed: parsedLive },
    { path: copyPath, rev: "copy-1", size: 100, mtimeMs: 2_000, parsed: parsedCopy },
  ];
  // 旧缓存：既有两份日志能解释的量，也有只有聚合缓存还记得的量（model-other / 多出来的计数）
  const cacheV3 = {
    ok: true,
    schemaVersion: 3,
    sessionCount: 5,
    messageCount: 9,
    days: [
      {
        date: MIG_DAY,
        total: 25,
        turns: 6,
        byModel: [
          { model: MODEL, color: "#000", input: 6, output: 2, cacheRead: 1, cacheWrite: 0, total: 9 },
          { model: "model-legacy", color: "#000", input: 5, output: 5, cacheRead: 0, cacheWrite: 0, total: 10 },
          { model: "model-other", color: "#000", input: 6, output: 0, cacheRead: 0, cacheWrite: 0, total: 6 },
        ],
      },
      {
        date: MIG_DAY2,
        total: 1,
        turns: 2,
        byModel: [{ model: "model-legacy", color: "#000", input: 1, output: 0, cacheRead: 0, cacheWrite: 0, total: 1 }],
      },
    ],
  };

  const migrated = core.migrateV3State({ stateV3, cacheV3, liveSessions });

  // ---- 形状：schema 4 + 只含两个键（同 id 合并成一份 + 一个回退身份）----
  assert.equal(migrated.schema, 4, "迁移产物是 schema 4");
  const liveKey = "id:session-live";
  const goneKey = core.sourceFallbackKey(gonePath);
  assert.deepEqual(Object.keys(migrated.sessions).sort(), [liveKey, goneKey].sort(), "同 id 只留一个键");

  // ---- 可读行映射到稳定 id，贡献取 canonical（不是两份相加）----
  const live = migrated.sessions[liveKey];
  assert.equal(live.id, "session-live");
  assert.equal(live.cwd, liveCwd, "cwd 来自可读的 live 数据");
  assert.equal(live.label, null, "没有可靠标题就是 null，不编造");
  assert.deepEqual(live.u, { [MIG_DAY]: { [MODEL]: [4, 2, 1, 0] } }, "贡献来自排名第一的源，不是 7 + 40");
  assert.equal(live.m, 1);
  assert.equal(live.t[MIG_DAY], 1);
  assert.equal(live.ver, 4);
  assert.equal(live.created, 900);
  assert.equal(live.last, 1_000);
  assert.equal(live.sourcePath, livePath);
  assert.equal(live.sourceRev, "live-1");

  // ---- 缺源行：数字保留、身份诚实 ----
  const gone = migrated.sessions[goneKey];
  assert.equal(gone.id, null, "旧行没有 id，不能编一个");
  assert.equal(gone.cwd, null, "缺 cwd 就用 null（显示时会进「工作目录不可用」）");
  assert.equal(gone.label, null);
  assert.equal(gone.m, 2);
  assert.deepEqual(gone.u[MIG_DAY]["model-legacy"], [5, 5, 0, 0]);
  assert.deepEqual(gone.u[MIG_DAY2]["model-legacy"], [1, 0, 0, 0]);
  assert.equal(gone.t[MIG_DAY], 2);
  assert.equal(gone.sourcePath, gonePath);
  assert.equal(gone.sourceRev, "gone-1");

  // ---- sources 只索引当前存在的文件；同 id 两份都指向同一个 sessionKey ----
  assert.deepEqual(migrated.sources[livePath], { rev: "live-1", sessionKey: liveKey });
  assert.deepEqual(migrated.sources[copyPath], { rev: "copy-1", sessionKey: liveKey });
  assert.equal(migrated.sources[gonePath], undefined, "已消失的源不进索引");

  // ---- 残差：只留正差，逐桶 clamp ----
  assert.equal(migrated.legacy.messageCount, 6, "9 - (1 + 2)");
  assert.equal(migrated.legacy.sessionCount, 3, "5 - 2 个账本会话");
  assert.equal(migrated.legacy.t[MIG_DAY], 3, "6 - 3");
  assert.equal(migrated.legacy.t[MIG_DAY2], 1, "2 - 1");
  assert.deepEqual(migrated.legacy.u[MIG_DAY][MODEL], [2, 0, 0, 0], "model-a 的差值是逐桶算的");
  assert.deepEqual(migrated.legacy.u[MIG_DAY]["model-other"], [6, 0, 0, 0]);
  assert.equal(migrated.legacy.u[MIG_DAY]["model-legacy"], undefined, "已完全被账本解释的不进残差");
  assert.equal(migrated.legacy.u[MIG_DAY2], undefined);
  assert.ok(Object.values(migrated.legacy.u).every((models) => Object.values(models).every((arr) => arr.every((v) => v >= 0))),
    "残差里没有负数");

  // ---- 对账：账本 + 残差 === 旧缓存（不丢、不重）----
  const reconciled = ledgerTotals(migrated.sessions, migrated.legacy);
  assert.equal(reconciled.messageCount, cacheV3.messageCount, "messageCount 对账");
  assert.equal(reconciled.sessionCount, cacheV3.sessionCount, "sessionCount 对账");
  let grandTotal = 0;
  for (const day of cacheV3.days) {
    assert.equal(reconciled.turns.get(day.date) || 0, day.turns, `${day.date} 的 turns 对账`);
    for (const row of day.byModel) {
      const buckets = reconciled.usage.get(day.date)?.get(row.model) || [0, 0, 0, 0];
      const expected = [row.input, row.output, row.cacheRead, row.cacheWrite];
      assert.deepEqual(buckets, expected, `${day.date} ${row.model} 四个桶对账`);
      grandTotal += buckets.reduce((sum, v) => sum + v, 0);
    }
  }
  assert.equal(grandTotal, 26, "账本 + 残差的总额 = 旧缓存的总额（9+10+6+1）");

  // ---- 逐桶 clamp：缓存比账本小的地方回 0，绝不出现负数 ----
  const clampCache = {
    ok: true, schemaVersion: 3, sessionCount: 0, messageCount: 0,
    days: [{ date: MIG_DAY, turns: 0, byModel: [{ model: MODEL, color: "#000", input: 1, output: 0, cacheRead: 0, cacheWrite: 0, total: 1 }] }],
  };
  const clamped = core.migrateV3State({ stateV3: { schema: 3, files: {} }, cacheV3: clampCache, liveSessions });
  assert.deepEqual(clamped.legacy.u, {}, "账本已经超过缓存：没有残差");
  assert.equal(clamped.legacy.t[MIG_DAY], undefined);
  assert.equal(clamped.legacy.messageCount, 0);
  assert.equal(clamped.legacy.sessionCount, 0);

  // ---- 没有可用旧缓存时不留残差（不编造历史）----
  for (const bad of [null, undefined, {}, { ok: false, schemaVersion: 3 }, { ok: true, schemaVersion: 2, days: cacheV3.days }]) {
    const out = core.migrateV3State({ stateV3, cacheV3: bad, liveSessions });
    assert.deepEqual(out.legacy, EMPTY_LEGACY, `cacheV3=${JSON.stringify(bad)} 时 legacy 为空`);
    assert.equal(Object.keys(out.sessions).length, 2, "账本本身照常迁移");
  }

  // ---- 同分时的确定性 tie-break（ver/size 相同 → mtime 降序 → path 升序）----
  const tieParsed = (input) => ({
    m: 1, t: { [MIG_DAY]: 1 }, u: { [MIG_DAY]: { [MODEL]: [input, 0, 0, 0] } },
    h: {}, last: 10, created: 5, ver: 4, id: "session-tie", cwd: liveCwd,
  });
  const mtimeTie = core.migrateV3State({
    stateV3: { schema: 3, files: {} },
    cacheV3: null,
    liveSessions: [
      { path: "a", rev: "ra", size: 10, mtimeMs: 5, parsed: tieParsed(1) },
      { path: "b", rev: "rb", size: 10, mtimeMs: 9, parsed: tieParsed(3) },
    ],
  });
  assert.deepEqual(mtimeTie.sessions["id:session-tie"].u[MIG_DAY][MODEL], [3, 0, 0, 0], "同版本同大小取 mtime 新的");
  assert.equal(mtimeTie.sessions["id:session-tie"].sourcePath, "b");
  const pathTie = core.migrateV3State({
    stateV3: { schema: 3, files: {} },
    cacheV3: null,
    liveSessions: [
      { path: "b", rev: "rb", size: 10, mtimeMs: 5, parsed: tieParsed(1) },
      { path: "a", rev: "ra", size: 10, mtimeMs: 5, parsed: tieParsed(2) },
    ],
  });
  assert.deepEqual(pathTie.sessions["id:session-tie"].u[MIG_DAY][MODEL], [2, 0, 0, 0], "全都同分按 path 升序，结果确定");
  assert.deepEqual(pathTie.sources.a, { rev: "ra", sessionKey: "id:session-tie" });
  assert.deepEqual(pathTie.sources.b, { rev: "rb", sessionKey: "id:session-tie" });
});

test("testAnonymousV3RowSurvivesMatchingCreated：同创建时间不证明匿名旧行与 live 是同一会话", () => {
  const created = 1_700_000_000_000;
  const oldPath = sessionPath("proj-old", "session.v3");
  const livePath = sessionPath("proj-new", "session.v4");
  const liveCwd = cwdUnder(ROOT_WORK, "moved");
  const liveParsed = {
    m: 2, t: { [MIG_DAY]: 2 }, u: { [MIG_DAY]: { [MODEL]: [8, 0, 0, 0] } }, h: {},
    last: created + 5_000, created, ver: 4, id: "session-moved", cwd: liveCwd,
  };
  // 旧状态只有移动前那条路径的记录（没有 id/cwd，数字还停在旧扫描），
  // live 在另一条路径上解析出同一个 createdAt 和 id，仍不能证明旧行与它是同一会话。
  const stateV3 = {
    schema: 3,
    files: {
      [oldPath]: {
        rev: "old-1", m: 1, t: { [MIG_DAY]: 1 }, u: { [MIG_DAY]: { [MODEL]: [5, 0, 0, 0] } },
        h: {}, last: created + 1_000, created, ver: 3,
      },
    },
  };
  const liveSessions = [
    { path: livePath, rev: "new-1", size: 200, mtimeMs: 1_000, parsed: liveParsed },
  ];
  const migrated = core.migrateV3State({ stateV3, cacheV3: null, liveSessions });
  assert.deepEqual(Object.keys(migrated.sessions).sort(), [core.sourceFallbackKey(oldPath), "id:session-moved"].sort(),
    "匿名旧行与不同路径 live 分别保留");
  assert.deepEqual(migrated.sessions["id:session-moved"].u[MIG_DAY][MODEL], [8, 0, 0, 0], "live 贡献保持原样");
  assert.equal(migrated.sessions["id:session-moved"].m, 2);
  assert.equal(migrated.sessions["id:session-moved"].sourcePath, livePath);
  assert.deepEqual(migrated.sessions[core.sourceFallbackKey(oldPath)].u[MIG_DAY][MODEL], [5, 0, 0, 0], "旧贡献不凭时间删除");
  assert.equal(migrated.sessions[core.sourceFallbackKey(oldPath)].id, null);
  assert.equal(migrated.sessions[core.sourceFallbackKey(oldPath)].cwd, null);
  assert.deepEqual(Object.keys(migrated.sources), [livePath], "源索引只引用 live 路径");

  // 没有 live 对应（归档/永久删除）：数字贡献照旧保留，身份诚实不可用
  const archived = core.migrateV3State({ stateV3, cacheV3: null, liveSessions: [] });
  const fallback = archived.sessions[core.sourceFallbackKey(oldPath)];
  assert.ok(fallback, "归档的旧行不能丢");
  assert.deepEqual(fallback.u[MIG_DAY][MODEL], [5, 0, 0, 0]);
  assert.equal(fallback.id, null);
  assert.equal(fallback.cwd, null);

  // createdAt 对不上：两条都是独立贡献，不折
  const otherParsed = { ...liveParsed, created: created - 1, id: "session-other" };
  const notMatched = core.migrateV3State({
    stateV3,
    cacheV3: null,
    liveSessions: [
      { path: livePath, rev: "new-1", size: 200, mtimeMs: 1_000, parsed: otherParsed },
    ],
  });
  assert.equal(notMatched.sessions[core.sourceFallbackKey(oldPath)].u[MIG_DAY][MODEL][0], 5, "createdAt 不同不折叠");
  assert.equal(notMatched.sessions["id:session-other"].u[MIG_DAY][MODEL][0], 8);

  // 歧义：两个未按路径关联的 live 会话共享同一个 createdAt → 不猜，保留回退行
  const ambiguousLiveA = sessionPath("proj-a2", "session.v4");
  const ambiguousLiveB = sessionPath("proj-b2", "session.v4");
  const ambiguous = core.migrateV3State({
    stateV3,
    cacheV3: null,
    liveSessions: [
      { path: ambiguousLiveA, rev: "a", size: 10, mtimeMs: 10, parsed: { ...liveParsed, id: "session-a" } },
      { path: ambiguousLiveB, rev: "b", size: 10, mtimeMs: 20, parsed: { ...liveParsed, id: "session-b", u: { [MIG_DAY]: { [MODEL]: [1, 0, 0, 0] } } } },
    ],
  });
  assert.equal(Object.keys(ambiguous.sessions).length, 3, "两个 live + 一个回退行");
  const ambiguousFallback = ambiguous.sessions[core.sourceFallbackKey(oldPath)];
  assert.equal(ambiguousFallback.id, null);
  assert.equal(ambiguousFallback.cwd, null);
  assert.deepEqual(ambiguousFallback.u[MIG_DAY][MODEL], [5, 0, 0, 0], "歧义时保留旧行数字，不猜");

  // createdAt 缺失（0）不参与匹配，即使 live 也是 0
  const noCreated = core.migrateV3State({
    stateV3: {
      schema: 3,
      files: { [oldPath]: { m: 1, t: {}, u: { [MIG_DAY]: { [MODEL]: [2, 0, 0, 0] } }, h: {}, created: 0, ver: 3 } },
    },
    cacheV3: null,
    liveSessions: [
      { path: livePath, rev: "n", size: 10, mtimeMs: 10, parsed: { ...liveParsed, id: "session-nocreated", created: 0 } },
    ],
  });
  assert.equal(Object.keys(noCreated.sessions).length, 2, "createdAt 缺失/为 0 时不折叠");
});

test("testMigratedMissingRowsUseRecordedIdAndHideCwd：缺源旧行按记录 id 收敛、cwd 置空", () => {
  const pathA = sessionPath("proj-t1a", "session.v4");
  const pathB = sessionPath("proj-t1b", "session.v4");
  const livePath = sessionPath("proj-t1c", "session.v4");
  const liveCwd = cwdUnder(ROOT_WORK, "t1");
  const created = 1_700_000_222_000;
  // Task-1 时代写下的状态行已经带 id/cwd（当时按文件聚合）
  const t1Row = (input) => ({
    rev: "r", m: 1, t: { [MIG_DAY]: 1 }, u: { [MIG_DAY]: { [MODEL]: [input, 0, 0, 0] } }, h: {},
    last: created + 10, created, ver: 4, id: "session-t1", cwd: "C:\\old\\proj",
  });

  // 同一个 id 的两条缺源旧行：必须按 id 收敛成一份贡献，而不是两个 path: 键各算一次
  const twoRows = core.migrateV3State({
    stateV3: { schema: 3, files: { [pathA]: t1Row(6), [pathB]: t1Row(4) } },
    cacheV3: null,
    liveSessions: [],
  });
  assert.deepEqual(Object.keys(twoRows.sessions), ["id:session-t1"], "同 id 的缺源旧行只留一份");
  const collapsed = twoRows.sessions["id:session-t1"];
  assert.equal(collapsed.id, "session-t1", "记录里的 header id 是可靠身份，保留");
  assert.equal(collapsed.cwd, null, "缺源行的 cwd 一律 null（归属不可用）");
  assert.deepEqual(collapsed.u[MIG_DAY][MODEL], [6, 0, 0, 0], "canonical 排名取一份，不相加");
  assert.deepEqual(Object.keys(twoRows.sources), [], "缺源行不进源索引");

  // T1 时代的「移动」：旧行有 id、live 在另一路径同 id → 只保留 live 那一份
  const movedT1 = core.migrateV3State({
    stateV3: { schema: 3, files: { [pathA]: t1Row(6) } },
    cacheV3: null,
    liveSessions: [{
      path: livePath, rev: "live", size: 300, mtimeMs: 9_000,
      parsed: {
        m: 2, t: { [MIG_DAY]: 2 }, u: { [MIG_DAY]: { [MODEL]: [9, 0, 0, 0] } }, h: {},
        last: created + 50, created, ver: 4, id: "session-t1", cwd: liveCwd,
      },
    }],
  });
  assert.deepEqual(Object.keys(movedT1.sessions), ["id:session-t1"], "同 id 只有一份");
  assert.deepEqual(movedT1.sessions["id:session-t1"].u[MIG_DAY][MODEL], [9, 0, 0, 0], "贡献取 live 解析结果");
  assert.equal(movedT1.sessions["id:session-t1"].cwd, liveCwd, "可读行的 cwd 保留");
  assert.deepEqual(Object.keys(movedT1.sources), [livePath]);

  // liveSessions 契约：身份只从 parsed 的 header 字段取，平铺 id/cwd/label 不再读
  const flatOnly = core.migrateV3State({
    stateV3: { schema: 3, files: {} },
    cacheV3: null,
    liveSessions: [{
      path: livePath, rev: "flat", size: 200, mtimeMs: 1,
      id: "flat-id", cwd: liveCwd, label: "flat-label",
      parsed: { ...t1Row(3), id: null, cwd: null },
    }],
  });
  assert.deepEqual(Object.keys(flatOnly.sessions), [core.sourceFallbackKey(livePath)], "平铺 id 不参与身份");
  assert.equal(flatOnly.sessions[core.sourceFallbackKey(livePath)].id, null);
  assert.equal(flatOnly.sessions[core.sourceFallbackKey(livePath)].cwd, null);
  assert.equal(flatOnly.sessions[core.sourceFallbackKey(livePath)].label, null);
});

test("testPruneMissingSourcesKeepsRetainedContribution：只清源索引，账本贡献保留", () => {
  const state = {
    schema: 4,
    sources: {
      "/a": { rev: "1", sessionKey: "id:a" },
      "/b": { rev: "2", sessionKey: "id:b" },
    },
    sessions: {
      "id:a": { id: "a", cwd: "/w", label: null, created: 0, last: 0, ver: 4, m: 1, t: {}, u: {}, h: {}, sourcePath: "/a", sourceRev: "1" },
      "id:b": { id: "b", cwd: "/w", label: null, created: 0, last: 0, ver: 4, m: 2, t: {}, u: {}, h: {}, sourcePath: "/b", sourceRev: "2" },
    },
    legacy: { u: { [MIG_DAY]: { other: [1, 0, 0, 0] } }, t: { [MIG_DAY]: 1 }, messageCount: 1, sessionCount: 1 },
  };
  const snapshot = JSON.stringify(state);
  const pruned = core.pruneMissingSources(state, ["/a"]);
  assert.deepEqual(Object.keys(pruned.sources), ["/a"], "只保留仍能发现的源");
  assert.deepEqual(pruned.sessions, state.sessions, "已消失源的会话贡献必须保留");
  assert.deepEqual(pruned.legacy, state.legacy, "legacy 残差不动");
  assert.equal(pruned.schema, 4);
  assert.equal(JSON.stringify(state), snapshot, "纯函数不修改入参");

  assert.deepEqual(core.pruneMissingSources(state, new Set(["/b"])).sources, {
    "/b": { rev: "2", sessionKey: "id:b" },
  }, "也接受 Set");
  const empty = core.pruneMissingSources({}, null);
  assert.deepEqual(empty.sources, {});
  assert.deepEqual(empty.sessions, {});
  assert.deepEqual(empty.legacy, EMPTY_LEGACY);

  // createSessionRecord：统一从解析态生成账本记录，缺字段补 null/0/空对象
  const record = core.createSessionRecord({ m: 2, t: { [MIG_DAY]: 1 }, u: {}, h: {}, last: 5, created: 1, ver: 4, id: "x", cwd: "/w" }, "/a", "7");
  assert.deepEqual(record, {
    id: "x", cwd: "/w", label: null, created: 1, last: 5, ver: 4, m: 2,
    t: { [MIG_DAY]: 1 }, u: {}, h: {}, sourcePath: "/a", sourceRev: "7",
  });
  const bare = core.createSessionRecord(null, null, null);
  assert.equal(bare.id, null);
  assert.equal(bare.cwd, null);
  assert.equal(bare.label, null);
  assert.equal(bare.m, 0);
  assert.deepEqual(bare.t, {});
});

test("testStateFromSnapshotRecoversLedgerFromPublishedRows：快照 → v4 账本（键不丢不撞）", () => {
  const snapshot = {
    sessions: [
      // 新快照：行自带 map key
      {
        key: "id:session-a", id: "session-a", cwd: "/w/a", label: null, created: 1, last: 2, ver: 4, m: 1,
        t: { [MIG_DAY]: 1 }, u: { [MIG_DAY]: { [MODEL]: [1, 2, 3, 4] } }, h: {},
      },
      // 旧快照：没有 key，靠稳定 id 派生
      {
        id: "session-b", cwd: null, label: "标题", created: 3, last: 4, ver: 4, m: 1,
        t: {}, u: { [MIG_DAY]: { [MODEL]: [5, 0, 0, 0] } }, h: {},
      },
      // id 也没有（旧格式）：不能都挤到同一个 null 键上，必须按快照顺序得到确定性合成键
      { id: null, cwd: null, label: null, u: { [MIG_DAY]: { [MODEL]: [7, 0, 0, 0] } }, h: {} },
      { id: null, u: { [MIG_DAY]: { [MODEL]: [8, 0, 0, 0] } }, h: {} },
    ],
    legacy: {
      u: { [MIG_DAY]: { "model-other": [3, 0, 0, 0] } },
      t: { [MIG_DAY]: 2 },
      messageCount: 4,
      sessionCount: 2,
    },
  };

  const state = core.stateFromSnapshot(snapshot);
  assert.equal(state.schema, 4, "恢复产物是 v4 账本");
  assert.deepEqual(state.sources, {}, "快照没有源路径，恢复后不索引任何源");
  assert.deepEqual(
    Object.keys(state.sessions),
    ["id:session-a", "id:session-b", "snapshot:2", "snapshot:3"],
    "行自带 key 优先；旧快照按 id 派生；id-less 行得到各不相同的合成键",
  );
  assert.deepEqual(state.sessions["id:session-a"].u[MIG_DAY][MODEL], [1, 2, 3, 4], "四桶原样恢复");
  assert.equal(state.sessions["id:session-a"].sourcePath, null, "没有源路径");
  assert.equal(state.sessions["id:session-a"].sourceRev, null);
  assert.equal(state.sessions["id:session-b"].cwd, null, "缺 cwd 保持 null，不猜");
  assert.equal(state.sessions["id:session-b"].label, "标题", "有可靠 label 就保留");
  assert.deepEqual(state.sessions["snapshot:2"].u[MIG_DAY][MODEL], [7, 0, 0, 0]);
  assert.equal(state.sessions["snapshot:3"].u[MIG_DAY][MODEL][0], 8);
  assert.equal(state.sessions["snapshot:2"].id, null, "id-less 行不编造 id");
  assert.deepEqual(state.legacy, snapshot.legacy, "legacy 残差原样随账本恢复");
  assert.deepEqual(state.legacy.u, { [MIG_DAY]: { "model-other": [3, 0, 0, 0] } });

  // 同一份快照恢复两次得到完全一致的键（确定性，不会随机漂移）
  assert.deepEqual(Object.keys(core.stateFromSnapshot(snapshot).sessions), Object.keys(state.sessions));

  // legacy-only 快照（sessions 为空）→ 空账本；宿主不会用它当账本（否则旧缓存残差会重复计）
  const legacyOnly = core.stateFromSnapshot({ sessions: [], legacy: snapshot.legacy });
  assert.deepEqual(legacyOnly.sessions, {});
  assert.deepEqual(legacyOnly.legacy, snapshot.legacy);

  // 畸形输入不抛异常；字段类型错误补 null/0/{}，数字字符串可接受
  for (const bad of [null, undefined, {}, "x", 42, { sessions: "nope" }, { sessions: [null, 42] }]) {
    const out = core.stateFromSnapshot(bad);
    assert.equal(out.schema, 4);
    assert.deepEqual(out.sessions, {});
    assert.deepEqual(out.legacy, EMPTY_LEGACY);
  }
  const coerced = core.stateFromSnapshot({
    sessions: [{ key: "id:z", id: "z", created: "5", last: "6", ver: "4", m: "2", t: "nope", u: null }],
  });
  assert.equal(coerced.sessions["id:z"].created, 5);
  assert.equal(coerced.sessions["id:z"].last, 6);
  assert.equal(coerced.sessions["id:z"].ver, 4);
  assert.equal(coerced.sessions["id:z"].m, 2);
  assert.deepEqual(coerced.sessions["id:z"].t, {});
  assert.deepEqual(coerced.sessions["id:z"].u, {});

  // 空字符串 key 视为没有 key（按稳定 id 派生）
  const emptyKey = core.stateFromSnapshot({ sessions: [{ key: "", id: "session-x" }] });
  assert.deepEqual(Object.keys(emptyKey.sessions), ["id:session-x"]);
});

test("快照重复 stable ID 只恢复一份且选择较新的有效行", () => {
  const restored = core.stateFromSnapshot({ sessions: [
    { key: "retained:older", id: "same", cwd: "/old-project", last: 10, ver: 4, m: 1,
      u: { "2026-11-30": { [MODEL]: [1, 0, 0, 0] } } },
    { key: "id:same", id: "same", cwd: "/new-project", last: 20, ver: 4, m: 2,
      u: { "2026-12-01": { [MODEL]: [10, 0, 0, 0] } } },
  ] });
  assert.deepEqual(Object.keys(restored.sessions), ["id:same"]);
  assert.equal(restored.sessions["id:same"].cwd, "/new-project");
  const page = core.rankedSessions(Object.values(restored.sessions), { from: "2026-12-01", to: "2026-12-01" });
  assert.deepEqual(page.sessions.map((row) => [row.id, row.cwd, row.total]), [["same", "/new-project", 10]]);
});

test("testSessionPageFiltersSortsAndPages：会话分页（桶/排序/项目/搜索/offset）", () => {
  const alphaCwd = cwdUnder(ROOT_WORK, "alpha");
  const betaCwd = cwdUnder(ROOT_WORK, "beta");
  const alphaKey = core.normalizeProjectKey(alphaCwd);
  const betaKey = core.normalizeProjectKey(betaCwd);
  assert.ok(alphaKey && betaKey, "测试前提：项目键可归一化");

  const session = (id, cwd, label, u, last = 0) => ({
    id, cwd, label, last, created: 0, ver: 4, m: 1, t: {}, u, h: {},
  });
  const sessions = [
    session("s-b", alphaCwd, null, usageOn("2026-11-02", MODEL, [5, 0, 0, 0]), 5),
    session("s-a", alphaCwd, null, usageOn("2026-11-02", MODEL, [5, 0, 0, 0]), 4),
    session("s-big", alphaCwd, "Zeta", usageOn("2026-11-02", MODEL, [10, 2, 3, 1]), 9),
    session("s-zero", alphaCwd, null, usageOn("2026-11-02", MODEL, [0, 0, 0, 0])),
    session("s-other-model", alphaCwd, null, usageOn("2026-11-02", "model-b", [99, 0, 0, 0])),
    session("s-out", alphaCwd, null, usageOn("2026-12-02", MODEL, [77, 0, 0, 0])),
    session("s-beta", betaCwd, null, usageOn("2026-11-02", MODEL, [7, 0, 0, 0])),
    session(null, null, null, usageOn("2026-11-02", MODEL, [3, 0, 0, 0]), 3),
  ];

  const page = core.sessionPage(sessions, { model: MODEL, from: FROM, to: TO, projectKey: alphaKey });
  assert.deepEqual(page.sessions.map((row) => row.id), ["s-big", "s-a", "s-b"], "总量降序，同分按 id 升序");
  assert.equal(page.nextOffset, null, "一页装得下就没有下一页");
  assert.deepEqual(page.sessions[0], {
    id: "s-big",
    label: "Zeta",
    last: 9,
    total: 16,
    input: 10,
    output: 2,
    cacheRead: 3,
    cacheWrite: 1,
    projectKey: alphaKey,
  }, "四桶 + total 与 label/last 原样给出");
  for (const row of page.sessions) {
    assert.equal(row.input + row.output + row.cacheRead + row.cacheWrite, row.total, `${row.id} 四桶相加 = total`);
    assert.equal(row.projectKey, alphaKey);
  }
  assert.equal(page.sessions.reduce((sum, row) => sum + row.total, 0), 26, "s-b(5) + s-a(5) + s-big(16)");
  assert.equal(page.sessions.find((row) => row.id === "s-a").label, null, "没有可靠标题就是 null（不编造）");

  // 重复调用必须完全一致（确定性排序）
  assert.deepEqual(
    core.sessionPage(sessions, { model: MODEL, from: FROM, to: TO, projectKey: alphaKey }),
    page,
  );

  // offset / limit 分页
  const firstHalf = core.sessionPage(sessions, { model: MODEL, from: FROM, to: TO, projectKey: alphaKey, limit: 2 });
  assert.deepEqual(firstHalf.sessions.map((row) => row.id), ["s-big", "s-a"]);
  assert.equal(firstHalf.nextOffset, 2);
  const secondHalf = core.sessionPage(sessions, {
    model: MODEL, from: FROM, to: TO, projectKey: alphaKey, limit: 2, offset: firstHalf.nextOffset,
  });
  assert.deepEqual(secondHalf.sessions.map((row) => row.id), ["s-b"]);
  assert.equal(secondHalf.nextOffset, null);
  for (const [offset, length] of [[-3, 3], [0, 3], ["1", 2], ["abc", 3], [2, 1], [3, 0], [4, 0], [99, 0], [null, 3], [undefined, 3]]) {
    const result = core.sessionPage(sessions, { model: MODEL, from: FROM, to: TO, projectKey: alphaKey, offset });
    assert.equal(result.sessions.length, length, `offset=${JSON.stringify(offset)} 应返回 ${length} 行`);
    assert.equal(result.nextOffset, null, `offset=${JSON.stringify(offset)} 没有下一页`);
  }
  for (const limit of [0, -1, NaN, "x", Infinity]) {
    assert.equal(
      core.sessionPage(sessions, { model: MODEL, from: FROM, to: TO, projectKey: alphaKey, limit }).sessions.length,
      3,
      `非法 limit=${String(limit)} 退回默认页大小`,
    );
  }

  // 项目过滤：beta 只有自己；缺 cwd 的进不可用组；legacy 键没有会话身份
  assert.deepEqual(
    core.sessionPage(sessions, { model: MODEL, from: FROM, to: TO, projectKey: betaKey }).sessions.map((row) => row.id),
    ["s-beta"],
  );
  const unavailable = core.sessionPage(sessions, {
    model: MODEL, from: FROM, to: TO, projectKey: core.UNAVAILABLE_PROJECT_KEY,
  });
  assert.equal(unavailable.sessions.length, 1);
  assert.equal(unavailable.sessions[0].id, null);
  assert.equal(unavailable.sessions[0].total, 3);
  assert.equal(unavailable.sessions[0].projectKey, core.UNAVAILABLE_PROJECT_KEY);
  assert.deepEqual(
    core.sessionPage(sessions, { model: MODEL, from: FROM, to: TO, projectKey: core.LEGACY_PROJECT_KEY }),
    { sessions: [], nextOffset: null },
    "legacy 保留键永远没有会话行",
  );
  for (const badProject of [undefined, null, 42, {}]) {
    assert.deepEqual(
      core.sessionPage(sessions, { model: MODEL, from: FROM, to: TO, projectKey: badProject }),
      { sessions: [], nextOffset: null },
      "项目键必须是字符串",
    );
  }

  // 搜索：label / id / 完整 cwd，大小写不敏感
  const idsFor = (query, projectKey = alphaKey) => core.sessionPage(sessions, {
    model: MODEL, from: FROM, to: TO, projectKey, query,
  }).sessions.map((row) => row.id);
  assert.deepEqual(idsFor("zeta"), ["s-big"], "命中 label");
  assert.deepEqual(idsFor("ZETA"), ["s-big"], "大小写不敏感");
  assert.deepEqual(idsFor("s-a"), ["s-a"], "命中稳定 id");
  assert.deepEqual(idsFor("alpha"), ["s-big", "s-a", "s-b"], "命中完整 cwd");
  assert.deepEqual(idsFor("beta"), [], "不会跨项目匹配路径");
  assert.deepEqual(idsFor("   "), ["s-big", "s-a", "s-b"], "纯空白等同不过滤");
  assert.deepEqual(idsFor("zzz"), []);

  // 模型精确匹配 + 闭区间 + 窗口外排除
  assert.deepEqual(
    core.sessionPage(sessions, { model: "model-b", from: FROM, to: TO, projectKey: alphaKey }).sessions.map((row) => row.id),
    ["s-other-model"],
  );
  assert.deepEqual(
    core.sessionPage(sessions, { model: MODEL, from: "2026-11-02", to: "2026-11-02", projectKey: alphaKey })
      .sessions.map((row) => row.id),
    ["s-big", "s-a", "s-b"],
  );
  assert.deepEqual(
    core.sessionPage(sessions, { model: MODEL, from: "2026-12-01", to: "2026-12-31", projectKey: alphaKey })
      .sessions.map((row) => row.id),
    ["s-out"],
  );

  // 畸形入参不抛异常
  assert.deepEqual(core.sessionPage(null, { projectKey: alphaKey }), { sessions: [], nextOffset: null });
  assert.deepEqual(core.sessionPage([null, 42, { u: {} }], { model: MODEL, from: FROM, to: TO, projectKey: alphaKey }),
    { sessions: [], nextOffset: null });
  assert.deepEqual(core.sessionPage(sessions, null), { sessions: [], nextOffset: null }, "缺 options 没有项目键");

  // 页大小 50：55 条 → 50 + 5，再往后空页
  const many = [];
  for (let i = 0; i < 55; i++) {
    many.push(session(`s-${String(i).padStart(2, "0")}`, alphaCwd, null, usageOn("2026-11-02", MODEL, [1, 0, 0, 0])));
  }
  const manyFirst = core.sessionPage(many, { model: MODEL, from: FROM, to: TO, projectKey: alphaKey });
  assert.equal(manyFirst.sessions.length, 50, "默认页大小 50");
  assert.equal(manyFirst.nextOffset, 50);
  const manySecond = core.sessionPage(many, {
    model: MODEL, from: FROM, to: TO, projectKey: alphaKey, offset: manyFirst.nextOffset,
  });
  assert.equal(manySecond.sessions.length, 5);
  assert.equal(manySecond.nextOffset, null);
  assert.deepEqual(
    core.sessionPage(many, { model: MODEL, from: FROM, to: TO, projectKey: alphaKey, offset: 55 }),
    { sessions: [], nextOffset: null },
  );
  assert.equal(new Set(manyFirst.sessions.map((row) => row.id)).size, 50, "分页不重复");
});

test("testLegacyFromCacheRollsUpV3Cache：v3 缓存 → legacy 汇总（只累计正数）", () => {
  const cache = {
    ok: true,
    schemaVersion: 3,
    sessionCount: 4,
    messageCount: 9,
    days: [
      {
        date: MIG_DAY,
        turns: 6,
        byModel: [
          { model: MODEL, input: 6, output: 2, cacheRead: 1, cacheWrite: 0, total: 9 },
          { model: "model-legacy", input: 5, output: 5, cacheRead: 0, cacheWrite: 0, total: 10 },
        ],
      },
      {
        date: MIG_DAY2,
        turns: 0,
        byModel: [{ model: MODEL, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }],
      },
    ],
  };
  const legacy = core.legacyFromCache(cache);
  assert.deepEqual(legacy.u[MIG_DAY][MODEL], [6, 2, 1, 0], "逐日逐模型按四桶顺序回填");
  assert.deepEqual(legacy.u[MIG_DAY]["model-legacy"], [5, 5, 0, 0]);
  assert.equal(legacy.u[MIG_DAY2], undefined, "零用量行不编造");
  assert.equal(legacy.t[MIG_DAY], 6, "turns 回填");
  assert.equal(legacy.t[MIG_DAY2], undefined);
  assert.equal(legacy.messageCount, 9);
  assert.equal(legacy.sessionCount, 4);
  assert.deepEqual(core.legacyUsageForWindow(legacy, MODEL, MIG_DAY, MIG_DAY),
    { input: 6, output: 2, cacheRead: 1, cacheWrite: 0, total: 9 }, "回填结果能直接用窗口求和");

  // 同一天同模型多行累加；负数/非法数字归零；计数字符串可接受
  const merged = core.legacyFromCache({
    ok: true,
    schemaVersion: 3,
    messageCount: -3,
    sessionCount: "2",
    days: [{
      date: MIG_DAY,
      turns: "-2",
      byModel: [
        { model: MODEL, input: 2, output: 0, cacheRead: 0, cacheWrite: 0 },
        { model: MODEL, input: 3, output: 0, cacheRead: 0, cacheWrite: 0 },
        { model: "bad", input: -5, output: 0, cacheRead: 0, cacheWrite: 0 },
      ],
    }],
  });
  assert.deepEqual(merged.u[MIG_DAY][MODEL], [5, 0, 0, 0]);
  assert.equal(merged.u[MIG_DAY].bad, undefined, "负数不当历史量");
  assert.equal(merged.t[MIG_DAY], undefined, "负数 turn 不落账");
  assert.equal(merged.messageCount, 0);
  assert.equal(merged.sessionCount, 2);

  // 不是 v3 公开缓存 / 结构畸形 → 空 legacy，绝不抛异常
  for (const bad of [
    null, undefined, "x", 42, {},
    { ok: false, schemaVersion: 3, days: cache.days },
    { ok: true, schemaVersion: 2, days: cache.days },
    { ok: true, schemaVersion: 4, days: cache.days },
    { ok: true, schemaVersion: 3, days: "nope" },
  ]) {
    assert.deepEqual(core.legacyFromCache(bad), EMPTY_LEGACY, `非法缓存 ${JSON.stringify(bad)} 回空 legacy`);
  }
  assert.deepEqual(
    core.legacyFromCache({
      ok: true,
      schemaVersion: 3,
      days: [null, 42, { date: 42 }, { date: MIG_DAY, turns: "x", byModel: "nope" }],
    }),
    EMPTY_LEGACY,
    "行内字段类型错误全部跳过",
  );
});

test("testLegacyUsageForWindowMatchesLedgerWindow：legacy 窗口求和与账本同一规则", () => {
  const legacy = {
    u: {
      "2026-10-31": { [MODEL]: [100, 0, 0, 0] },
      "2026-11-01": { [MODEL]: [1, 2, 3, 4], "model-b": [10, 20, 30, 40], other: [100, 0, 0, 0] },
      "2026-11-02": { [MODEL]: [5, 6, 7, 8] },
    },
    t: {},
    messageCount: 0,
    sessionCount: 0,
  };
  assert.deepEqual(
    core.legacyUsageForWindow(legacy, MODEL, "2026-11-01", "2026-11-02"),
    { input: 6, output: 8, cacheRead: 10, cacheWrite: 12, total: 36 },
    "闭区间 + 精确模型 + 四个桶",
  );
  assert.equal(core.legacyUsageForWindow(legacy, MODEL, "2026-11-01", "2026-11-01").total, 10, "同一天两端都算");
  assert.equal(core.legacyUsageForWindow(legacy, "model", "2026-11-01", "2026-11-02").total, 0, "模型必须精确匹配");
  assert.equal(core.legacyUsageForWindow(legacy, "other", "2026-11-01", "2026-11-02").total, 100, "other 只是普通模型键");
  assert.equal(core.legacyUsageForWindow(legacy, MODEL, "2026-11-02", "2026-11-01").total, 0, "反向区间没有交集");
  for (const bad of [null, undefined, {}, "x", 42, { u: "nope" }, { u: { [MIG_DAY]: null } }]) {
    assert.deepEqual(core.legacyUsageForWindow(bad, MODEL, "2026-11-01", "2026-11-30"), ZERO, "畸形 legacy 回零");
  }
});

function distributionFixture() {
  const one = cwdUnder(ROOT_WORK, "same");
  const two = cwdUnder(ROOT_OTHER, "same");
  const mixed = { ...makeSession("mix", one, {
    [FROM]: { [MODEL]: [1, 2, 3, 4], "MODEL-A": [10, 0, 0, 0] },
    [TO]: { [MODEL]: [5, 0, 0, 1] },
    "2026-12-01": { [MODEL]: [999, 0, 0, 0] },
  }), key: "id:mix", label: "Focus", last: 16 };
  return {
    one, two,
    sessions: [
      mixed,
      makeSession("second", one, { [TO]: { [MODEL]: [0, 1, 1, 1], constructor: [0, 7, 0, 0] } }),
      makeSession("third", two, usageOn(FROM, MODEL, [40, 0, 0, 0])),
      makeSession(null, "  ", usageOn(FROM, MODEL, [0, 0, 0, 1])),
      { ...mixed }, // 复制的稳定会话不产生第二笔用量
    ],
    legacy: { u: {
      [FROM]: { [MODEL]: [0, 0, 6, 0], "legacy-only": [0, 0, 0, 4] },
      "2026-10-31": { [MODEL]: [555, 0, 0, 0] },
    } },
  };
}

test("文件夹分布的全模型与单模型用量可对账，缺 cwd 与纯历史各自成组", () => {
  const { sessions, legacy, one, two } = distributionFixture();
  const options = { from: FROM, to: TO };
  const folders = core.distributionProjects(sessions, legacy, options);
  assert.deepEqual(folders.map((r) => [r.cwd, r.total, r.sessionCount]), [
    [two, 40, 1], [one, 36, 2], [null, 10, null], [null, 1, 1],
  ]);
  assert.deepEqual(folders[1], {
    key: core.normalizeProjectKey(one), cwd: one, label: "same", sessionCount: 2,
    input: 16, output: 10, cacheRead: 4, cacheWrite: 6, total: 36,
  });
  assert.deepEqual(folders[2], {
    key: core.LEGACY_PROJECT_KEY, cwd: null, label: core.LEGACY_PROJECT_LABEL, legacy: true, sessionCount: null,
    input: 0, output: 0, cacheRead: 6, cacheWrite: 4, total: 10,
  });
  assert.equal(folders[3].key, core.UNAVAILABLE_PROJECT_KEY);
  assert.deepEqual(core.distributionProjects(sessions, legacy, { ...options, query: "  WORK " }), [folders[1]]);
  assert.deepEqual(core.distributionProjects(sessions, legacy, { ...options, query: "仅历史" }), [folders[2]]);
  assert.deepEqual(core.distributionProjects(sessions, legacy, { ...options, model: MODEL }).map((r) => r.total),
    [40, 19, 6, 1]);
  assert.deepEqual(core.distributionProjects(sessions, legacy, { from: TO, to: TO }).map((r) => r.total), [16]);
  assert.deepEqual(core.distributionProjects(sessions, legacy, { from: TO, to: FROM }), []);
  assert.deepEqual(core.projectRows(sessions, undefined, FROM, TO), [], "兼容旧项目明细的必填模型参数");
});

test("文件夹内按精确模型分桶，跨日会话每个模型只计一次，纯历史可查看模型构成", () => {
  const { sessions, legacy, one } = distributionFixture();
  const list = (projectKey, query) => core.projectModels(sessions, legacy, { projectKey, from: FROM, to: TO, query });
  const project = core.normalizeProjectKey(one);
  const models = list(project);
  assert.deepEqual(models, [
    { key: MODEL, label: MODEL, input: 6, output: 3, cacheRead: 4, cacheWrite: 6, total: 19, sessionCount: 2 },
    { key: "MODEL-A", label: "MODEL-A", input: 10, output: 0, cacheRead: 0, cacheWrite: 0, total: 10, sessionCount: 1 },
    { key: "constructor", label: "constructor", input: 0, output: 7, cacheRead: 0, cacheWrite: 0, total: 7, sessionCount: 1 },
  ]);
  assert.deepEqual(list(project, "  CONSTR "), [models[2]]);
  assert.deepEqual(list(core.LEGACY_PROJECT_KEY).map((r) => [r.key, r.total, r.sessionCount]),
    [[MODEL, 6, null], ["legacy-only", 4, null]]);
  assert.deepEqual(list(core.UNAVAILABLE_PROJECT_KEY).map((r) => [r.key, r.total, r.sessionCount]), [[MODEL, 1, 1]]);
  assert.deepEqual(list(undefined), []);
  assert.deepEqual(list("does-not-exist"), []);
});

test("全局会话榜按窗口内所有模型合计，可按标题、稳定 id 和 cwd 筛选后分页", () => {
  const { sessions, one } = distributionFixture();
  const options = { from: FROM, to: TO };
  const rank = (extra = {}) => core.rankedSessions(sessions, { ...options, ...extra });
  const page = rank();
  assert.deepEqual(page.sessions.map((r) => [r.id, r.total]), [["third", 40], ["mix", 26], ["second", 10], [null, 1]]);
  assert.deepEqual(page.sessions[1], {
    key: "id:mix", id: "mix", label: "Focus", last: 16, cwd: one, projectKey: core.normalizeProjectKey(one),
    input: 16, output: 2, cacheRead: 3, cacheWrite: 5, total: 26,
  });
  assert.equal(page.sessions[3].cwd, null);
  assert.equal(page.nextOffset, null);
  for (const [query, ids] of [["FOCUS", ["mix"]], ["SECOND", ["second"]], ["work", ["mix", "second"]]]) {
    assert.deepEqual(rank({ query }).sessions.map((r) => r.id), ids);
  }
  assert.deepEqual(rank({ from: TO, to: TO }).sessions.map((r) => [r.id, r.total]), [["second", 10], ["mix", 6]]);
  assert.deepEqual(rank({ from: TO, to: FROM }), { sessions: [], nextOffset: null });
  assert.deepEqual(rank({ query: "work", offset: 1, limit: 1 }).sessions.map((r) => r.id), ["second"]);
  const many = Array.from({ length: 11 }, (_, i) => makeSession(String(10 - i).padStart(2, "0"), one, usageOn(TO, MODEL, [1, 0, 0, 0])));
  const first = core.rankedSessions(many, options);
  assert.equal(first.sessions.length, 5);
  assert.equal(first.nextOffset, 5);
  assert.deepEqual(first.sessions.map((r) => r.id), ["00", "01", "02", "03", "04"]);
  const second = core.rankedSessions(many, { ...options, offset: first.nextOffset });
  assert.deepEqual(second.sessions.map((r) => r.id), ["05", "06", "07", "08", "09"]);
  assert.equal(second.nextOffset, 10);
  const last = core.rankedSessions(many, { ...options, offset: second.nextOffset });
  assert.deepEqual(last.sessions.map((r) => r.id), ["10"]);
  assert.equal(last.nextOffset, null);
  assert.equal(core.sessionPage(many, { ...options, model: MODEL, projectKey: core.normalizeProjectKey(one) }).sessions.length, 11,
    "排行榜每页五条不会压缩下钻会话明细分页");
});

test("同名无 id 会话的键在不同明细和分页中一致，账本的源路径不泄漏", () => {
  const base = { ...makeSession(null, ROOT_WORK, usageOn(FROM, MODEL, [3, 2, 1, 0])), label: "同名" };
  const sessions = [
    { ...base, key: "path:C:/private-log-root/a/session.jsonl" },
    { ...base, key: "path:C:/private-log-root/b/session.jsonl" },
    { ...base }, { ...base }, // 旧快照没有发布稳定键，仍区分两条记录
  ];
  const options = { from: FROM, to: TO, model: MODEL, projectKey: core.normalizeProjectKey(ROOT_WORK) };
  const all = core.sessionPage(sessions, options).sessions;
  assert.ok(all.every((r) => r.id === null && typeof r.key === "string" && r.key));
  assert.equal(new Set(all.map((r) => r.key)).size, 4);
  assert.equal(JSON.stringify(all).includes("private-log-root"), false);
  assert.deepEqual(core.rankedSessions(sessions, options).sessions.map((r) => r.key), all.map((r) => r.key));
  assert.deepEqual(core.sessionPage(sessions, { ...options, offset: 2, limit: 1 }).sessions, [all[2]]);
  const withKeys = sessions.slice(0, 2);
  const keysFor = (records) => core.rankedSessions(records, options).sessions.map((r) => r.key);
  assert.deepEqual(keysFor(withKeys), keysFor(withKeys.slice().reverse()), "持有账本键的行在同分并列时也保持确定顺序");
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
