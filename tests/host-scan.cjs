/* 宿主侧扫描回归：按会话 id 保留账本 + 按文件增量复用 + v3→v4 迁移
 * 用真实 zstd 会话文件跑一遍 apply()/HTTP handler，不依赖 DSH 运行时。
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { pathToFileURL } = require("node:url");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "usage-stats-scan-"));
const HOME = path.join(TMP, "home");
const SESSIONS = path.join(HOME, "sessions");
const PROFILE = path.join(TMP, "profile");
const CACHE = path.join(TMP, "cache");
process.env.DSH_HOME = HOME;
process.env.USAGE_STATS_CACHE_DIR = CACHE;
process.env.USAGE_STATS_SCAN_TIMEOUT_MS = "30000";

const ENTRY = pathToFileURL(path.join(__dirname, "..", "lib", "index.mjs")).href;

const S1 = path.join(SESSIONS, "proj-a", "session-aaa");
const S2 = path.join(SESSIONS, "proj-b", "session-bbb");
const S3 = path.join(SESSIONS, "proj-c", "session-bbb-copy");
const S4 = path.join(SESSIONS, "proj-d", "session-bbb-moved");
for (const dir of [S1, S2, S3, S4]) fs.mkdirSync(dir, { recursive: true });

const t0 = new Date(2026, 9, 28, 10, 0, 0).getTime(); // 2026-10-28 10:00 本地
const DAY = "2026-10-28";

function usageEvent(seq, minute, model, i, o, cr, cw) {
  return {
    type: "assistant/message",
    seq,
    time: t0 + minute * 60_000,
    data: {
      turn: 1,
      step: seq,
      message: { role: "assistant", source: { provider: "p", model } },
      usage: { inputTokens: i, outputTokens: o, cacheReadTokens: cr, cacheWriteTokens: cw },
    },
  };
}

function sessionLines(header, events) {
  return [JSON.stringify(header), ...events.map((e) => JSON.stringify(e))].join("\n") + "\n";
}

const s1Header = { type: "session", version: 4, id: "session-aaa", createdAt: t0, cwd: "x" };
const s1Events = [
  { type: "request/context", seq: 0, time: t0, data: { model: "model-a" } },
  { type: "step/end", seq: 1, time: t0 + 60_000, data: { turn: 1 } },
  usageEvent(2, 2, "model-a", 10, 5, 2, 1),
];
const s2Header = { type: "session", version: 3, id: "session-bbb", createdAt: t0 + 120_000, cwd: "y" };
const s2Events = [
  { type: "request/context", seq: 0, time: t0 + 120_000, data: { model: "model-b" } },
  { type: "step/end", seq: 1, time: t0 + 180_000, data: { turn: 1 } },
  usageEvent(2, 3, "model-b", 20, 10, 4, 2),
];

function writeZstd(file, text) {
  fs.writeFileSync(file, zlib.zstdCompressSync(Buffer.from(text, "utf8")));
}

function zstdFrame(text) {
  return zlib.zstdCompressSync(Buffer.from(text, "utf8"));
}

function appendZstd(file, text) {
  fs.appendFileSync(file, zstdFrame(text));
}

const linesOf = (events) => events.map((e) => JSON.stringify(e)).join("\n") + "\n";

const f1 = path.join(S1, "session.v4.jsonl.zstd");
const f2 = path.join(S2, "session.v3.jsonl.zstd");
// 多帧拼接（模拟 DSH 每次追加一帧；Electron 自带 zstd 只解第一帧，必须逐帧解）
writeZstd(f1, JSON.stringify(s1Header) + "\n");
appendZstd(f1, linesOf(s1Events));
writeZstd(f2, sessionLines(s2Header, s2Events));
// 迁移残留：同目录的 v3 旧档必须让位给 v4，不能重复计数
writeZstd(path.join(S1, "session.v3.jsonl.zstd"), sessionLines({ ...s1Header, version: 3 }, s1Events));
// .bak 文件必须被忽略
writeZstd(path.join(S1, "session.v4.jsonl.zstd.bak-20260101"), sessionLines(s1Header, s1Events));

function makeRes() {
  return {
    statusCode: 0,
    headers: null,
    body: "",
    writeHead(code, headers) { this.statusCode = code; this.headers = headers; },
    end(chunk) { this.body = chunk || ""; },
  };
}

// 每个「模块实例 + 路由表」都独立：重启测试要新 import 一份模块
function makeCtx() {
  const routes = new Map();
  const ctx = {
    webServer: { register(r) { routes.set(r.path, r); } },
    connection: { requestRejection() { return undefined; } },
    get(name) { return name === "profileContext" ? { name: "test", dir: PROFILE } : null; },
  };
  return { ctx, routes };
}

async function query(routes, search = "") {
  const route = routes.get("/api/usage-stats");
  // 首次扫描/强制刷新先回 pending 或 refreshing，前端轮询取结果；这里按同样方式等结果
  for (let attempt = 0; attempt < 300; attempt++) {
    const res = makeRes();
    await route.handler({ url: "/api/usage-stats" + search, headers: {} }, res);
    assert.equal(res.statusCode, 200, "HTTP 200");
    const json = JSON.parse(res.body);
    // pending=首屏还在扫；refreshing=后台刷新中。两种都要等，才拿得到目标数据
    if (!json.pending && !json.refreshing) return json;
    search = "";
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("扫描未在预期时间内完成");
}

function totalsOf(data) {
  return Object.fromEntries((data.totals || []).map((m) => [m.model, m.total]));
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

(async () => {
  const main = makeCtx();
  const mod = await import(ENTRY);
  mod.apply(main.ctx);
  assert.ok(main.routes.get("/api/usage-stats"), "注册了 /api/usage-stats 路由");
  assert.equal(main.routes.get("/api/usage-stats").kind, "exact");
  assert.equal(main.routes.get("/api/usage-stats").path, "/api/usage-stats");
  assert.ok(main.routes.get("/api/usage-stats/version"), "注册了 /api/usage-stats/version 路由");

  // 首次：全量扫描
  const first = await query(main.routes, "?refresh=1");
  assert.equal(first.ok, true);
  assert.equal(first.sessionCount, 2, "两个会话（.bak 不计）");
  assert.equal(first.messageCount, 2);
  assert.equal(first.days.length, 1);
  assert.equal(first.days[0].turns, 2);
  assert.deepEqual(totalsOf(first), { "model-a": 18, "model-b": 36 });
  assert.equal(first.grandTotal, 54);
  assert.equal(first.partial, false);
  assert.ok(first.scan.read === 2, "首次读取 2 个会话");

  // 第二次：未变化 → 全部复用
  const second = await query(main.routes, "?refresh=1");
  assert.deepEqual(totalsOf(second), totalsOf(first));
  assert.equal(second.scan.read, 0, "增量扫描不重读");
  assert.equal(second.scan.reused, 2);

  // 给 s1 追加一个 turn（新 zstd 帧）：只重读 s1，总数增加 7
  const appended = [
    { type: "step/end", seq: 3, time: t0 + 300_000, data: { turn: 2 } },
    usageEvent(4, 5, "model-a", 4, 2, 1, 0),
  ];
  appendZstd(f1, linesOf(appended));

  const third = await query(main.routes, "?refresh=1");
  assert.deepEqual(totalsOf(third), { "model-a": 25, "model-b": 36 });
  assert.equal(third.grandTotal, 61);
  assert.equal(third.messageCount, 3);
  assert.equal(third.scan.read, 1, "只重读追加过的会话");
  assert.equal(third.scan.reused, 1);

  // ---- testMoveAndDeleteRetainSession：复制/移动/删除后仍是一份保留贡献 ----
  // 复制同一 id 的文件：只能有一份贡献
  fs.copyFileSync(f2, path.join(S3, "session.v3.jsonl.zstd"));
  const f2copy = path.join(S3, "session.v3.jsonl.zstd");
  // Windows 的 CopyFile 会保留 mtime，这里显式改成更新的时间，让副本成为 canonical 源，
  // 从而覆盖「从新源更新同一份贡献」这条路径（否则同 mtime 会按 path 升序选回原文件）
  const newer = new Date(Date.now() + 5_000);
  fs.utimesSync(f2copy, newer, newer);
  const duplicated = await query(main.routes, "?refresh=1");
  assert.deepEqual(totalsOf(duplicated), { "model-a": 25, "model-b": 36 }, "同 id 复制不得相加");
  assert.equal(duplicated.grandTotal, 61, "复制不改总额");
  assert.equal(duplicated.sessionCount, 2, "同 id 仍是一个会话");
  assert.equal(duplicated.messageCount, 3, "复制不加消息数");

  // ---- 移动同一 id 的文件：更新同一份贡献，不新增 ----
  const f2moved = path.join(S4, "session.v3.jsonl.zstd");
  fs.renameSync(f2copy, f2moved);
  const moved = await query(main.routes, "?refresh=1");
  assert.deepEqual(totalsOf(moved), { "model-a": 25, "model-b": 36 }, "移动不改总量");
  assert.equal(moved.grandTotal, 61);
  assert.equal(moved.sessionCount, 2);

  // ---- 删掉移动后的副本：已捕获的贡献保留 ----
  fs.rmSync(f2moved);
  const afterCopyRemoval = await query(main.routes, "?refresh=1");
  assert.deepEqual(totalsOf(afterCopyRemoval), { "model-a": 25, "model-b": 36 });
  assert.equal(afterCopyRemoval.grandTotal, 61, "副本消失不扣数");
  assert.equal(afterCopyRemoval.sessionCount, 2);

  // ---- 删除 s2 的源文件：贡献仍然保留（这是本功能的核心）----
  fs.rmSync(f2);
  const fourth = await query(main.routes, "?refresh=1");
  assert.deepEqual(totalsOf(fourth), { "model-a": 25, "model-b": 36 }, "删除源文件后 model-b 仍是 36");
  assert.equal(fourth.sessionCount, 2, "保留的会话数仍是 2");
  assert.equal(fourth.messageCount, 3, "消息数不降");
  assert.equal(fourth.grandTotal, 61, "删除源文件不扣总额");
  assert.equal(fourth.days[0].turns, 3, "turn 数不降");

  const stateAfterDelete = readJson(path.join(CACHE, "usage-stats-state.json"));
  assert.equal(stateAfterDelete.schema, 4, "状态是 schema 4");
  assert.equal(stateAfterDelete.sessions["id:session-bbb"].m, 1, "已删除会话的贡献留在账本里");
  assert.deepEqual(stateAfterDelete.sessions["id:session-bbb"].u[DAY]["model-b"], [20, 10, 4, 2]);
  assert.equal(stateAfterDelete.sessions["id:session-bbb"].sourcePath, f2moved, "sourcePath 指向最后一份真实文件");
  assert.deepEqual(Object.keys(stateAfterDelete.sources), [f1], "只清掉已消失的源索引");
  assert.equal(stateAfterDelete.sessions["path:" + path.join(S2, "session.v3.jsonl.zstd").replace(/\\/g, "/")], undefined,
    "按 id 记账，不残留按路径的重复键");
  console.log("  ok  testMoveAndDeleteRetainSession：复制/移动/删除后仍是一份保留贡献");

  // 末尾半帧（正在追加）必须被忽略，不能丢掉已完整的帧
  fs.appendFileSync(f1, Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x00]));
  const tail = await query(main.routes, "?refresh=1");
  assert.equal(tail.grandTotal, 61, "半帧不丢已完成数据");
  assert.equal(tail.scan.failed, 0);

  // 超时：仍复用已持久化的状态，标记 partial 并给出续扫提示
  process.env.USAGE_STATS_SCAN_TIMEOUT_MS = "0";
  const partial = await query(main.routes, "?refresh=1");
  assert.equal(partial.partial, true);
  assert.ok((partial.warnings || []).some((w) => w.includes("扫描超时")), "超时警告");
  assert.equal(partial.grandTotal, 61, "超时也返回已缓存状态");
  process.env.USAGE_STATS_SCAN_TIMEOUT_MS = "30000";
  const recovered = await query(main.routes, "?refresh=1");
  assert.equal(recovered.partial, false);
  assert.equal(recovered.grandTotal, 61);

  // ---- 重启（新模块实例 + 新路由表）：没有刷新也不能掉数 ----
  const restartedMain = makeCtx();
  const restartMod = await import(ENTRY + "?restart=1");
  restartMod.apply(restartedMain.ctx);
  const afterRestart = await query(restartedMain.routes);
  assert.deepEqual(totalsOf(afterRestart), { "model-a": 25, "model-b": 36 }, "重启后账本照旧");
  assert.equal(afterRestart.grandTotal, 61, "重启后不刷新也不掉数");
  assert.equal(afterRestart.sessionCount, 2, "重启后保留会话数仍是 2");
  const afterRestartRefresh = await query(restartedMain.routes, "?refresh=1");
  assert.equal(afterRestartRefresh.grandTotal, 61, "重启后再刷新仍不变");
  assert.equal(afterRestartRefresh.sessionCount, 2);

  const cache = readJson(path.join(CACHE, "usage-stats-cache.json"));
  assert.equal(cache.schemaVersion, 3, "本任务暂不提升缓存 schema（Task 3 才到 4）");
  assert.equal(cache.grandTotal, 61);
  assert.equal(cache.sessionCount, 2);

  // ---- v3 → v4 迁移：独立 DSH_HOME / 缓存目录，不影响主流程的 61/36/2 ----
  const HOME2 = path.join(TMP, "home2");
  const SESSIONS2 = path.join(HOME2, "sessions");
  const CACHE2 = path.join(TMP, "cache2");
  const liveDir = path.join(SESSIONS2, "proj-x", "session-live");
  fs.mkdirSync(liveDir, { recursive: true });
  const fLive = path.join(liveDir, "session.v4.jsonl.zstd");
  const gonePath = path.join(SESSIONS2, "proj-gone", "session-gone", "session.v3.jsonl.zstd");
  const liveHeader = { type: "session", version: 4, id: "session-live", createdAt: t0, cwd: "C:\\live-proj" };
  const liveEvents = [
    { type: "request/context", seq: 0, time: t0, data: { model: "model-a" } },
    { type: "step/end", seq: 1, time: t0 + 60_000, data: { turn: 1 } },
    usageEvent(2, 2, "model-a", 4, 2, 1, 0),
  ];
  writeZstd(fLive, sessionLines(liveHeader, liveEvents));

  // 旧状态：可读行 + 一个源文件已消失、只有数字的旧行
  const seedState3 = {
    schema: 3,
    files: {
      [fLive]: {
        rev: "seed-live", m: 1, t: { [DAY]: 1 }, u: { [DAY]: { "model-a": [4, 2, 1, 0] } },
        h: { [DAY]: { 10: { "model-a": [4, 2, 1, 0] } } }, last: t0 + 120_000, created: t0, ver: 4,
      },
      [gonePath]: {
        rev: "seed-gone", m: 2, t: { [DAY]: 2 }, u: { [DAY]: { "model-legacy": [5, 5, 0, 0] } },
        h: {}, last: t0 + 240_000, created: t0 - 60_000, ver: 3,
      },
    },
  };
  // 旧缓存：还包含「只有聚合缓存才记得」的 model-other，以及多出来的消息/会话/turn
  const seedCache3 = {
    ok: true,
    schemaVersion: 3,
    generatedAt: Date.now() - 60_000,
    sessionCount: 4,
    messageCount: 7,
    dayCount: 1,
    summary: { totalTokens: 20, peakDayTokens: 20, longestSessionMs: 0, currentStreak: 1, longestStreak: 1 },
    grandTotal: 20,
    totals: [
      { model: "model-a", color: "#000", input: 4, output: 2, cacheRead: 1, cacheWrite: 0, total: 7 },
      { model: "model-legacy", color: "#000", input: 5, output: 5, cacheRead: 0, cacheWrite: 0, total: 10 },
      { model: "model-other", color: "#000", input: 3, output: 0, cacheRead: 0, cacheWrite: 0, total: 3 },
    ],
    days: [{
      date: DAY,
      total: 20,
      turns: 5,
      byModel: [
        { model: "model-a", color: "#000", input: 4, output: 2, cacheRead: 1, cacheWrite: 0, total: 7 },
        { model: "model-legacy", color: "#000", input: 5, output: 5, cacheRead: 0, cacheWrite: 0, total: 10 },
        { model: "model-other", color: "#000", input: 3, output: 0, cacheRead: 0, cacheWrite: 0, total: 3 },
      ],
    }],
  };
  fs.mkdirSync(CACHE2, { recursive: true });
  fs.writeFileSync(path.join(CACHE2, "usage-stats-state.json"), JSON.stringify(seedState3));
  fs.writeFileSync(path.join(CACHE2, "usage-stats-cache.json"), JSON.stringify(seedCache3));

  process.env.DSH_HOME = HOME2;
  process.env.USAGE_STATS_CACHE_DIR = CACHE2;
  try {
    const migrateCtx = makeCtx();
    const migrateMod = await import(ENTRY + "?migrate=1");
    migrateMod.apply(migrateCtx.ctx);
    const migrated = await query(migrateCtx.routes, "?refresh=1");
    assert.equal(migrated.partial, false);
    assert.equal(migrated.grandTotal, 20, "旧缓存总额 = 账本 + 残差（不丢不重）");
    assert.deepEqual(totalsOf(migrated), { "model-a": 7, "model-legacy": 10, "model-other": 3 });
    assert.equal(migrated.sessionCount, 4, "账本 2 个会话 + 残差 2 个");
    assert.equal(migrated.messageCount, 7, "账本 3 条消息 + 残差 4 条");
    assert.equal(migrated.days.length, 1);
    assert.equal(migrated.days[0].turns, 5, "账本 3 turn + 残差 2 turn");
    assert.equal(migrated.days[0].total, 20);
    assert.equal(migrated.summary.totalTokens, 20);

    const state4 = readJson(path.join(CACHE2, "usage-stats-state.json"));
    assert.equal(state4.schema, 4, "迁移后落盘的是 schema 4");
    const goneKey = "path:" + gonePath.replace(/\\/g, "/");
    assert.deepEqual(Object.keys(state4.sessions).sort(), ["id:session-live", goneKey].sort());
    assert.equal(state4.sessions["id:session-live"].cwd, "C:\\live-proj", "可读行映射到稳定 id 并保留 cwd");
    assert.equal(state4.sessions["id:session-live"].created, t0, "createdAt 随解析结果进账本（移动折叠靠它匹配）");
    assert.equal(state4.sessions["id:session-live"].sourcePath, fLive);
    assert.equal(state4.sessions[goneKey].id, null, "只有数字的旧行不编造 id");
    assert.equal(state4.sessions[goneKey].cwd, null, "缺 cwd 就是 null");
    assert.deepEqual(state4.sessions[goneKey].u[DAY]["model-legacy"], [5, 5, 0, 0], "旧行的贡献保留");
    assert.deepEqual(Object.keys(state4.sources), [fLive], "已消失的源不进索引");
    assert.equal(state4.legacy.messageCount, 4);
    assert.equal(state4.legacy.sessionCount, 2);
    assert.equal(state4.legacy.t[DAY], 2);
    assert.deepEqual(state4.legacy.u[DAY]["model-other"], [3, 0, 0, 0], "聚合残差按四桶顺序保存");
    assert.equal(state4.legacy.u[DAY]["model-a"], undefined, "账本已解释的量不进残差");

    // 迁移只发生一次：再刷一次、重启一次都不重复加残差
    const migratedAgain = await query(migrateCtx.routes, "?refresh=1");
    assert.equal(migratedAgain.grandTotal, 20, "再次刷新不多算");
    assert.equal(migratedAgain.sessionCount, 4);

    const migrateRestartCtx = makeCtx();
    const migrateRestartMod = await import(ENTRY + "?migrate=2");
    migrateRestartMod.apply(migrateRestartCtx.ctx);
    const afterMigrateRestart = await query(migrateRestartCtx.routes, "?refresh=1");
    assert.equal(afterMigrateRestart.grandTotal, 20, "重启后不重新迁移、不重复加残差");
    assert.equal(afterMigrateRestart.messageCount, 7);
    assert.equal(afterMigrateRestart.sessionCount, 4);

    // ---- 把归档日志恢复回旧路径：同一个会话不能变成两份贡献（restored-archived 变体）----
    const restoredGoneHeader = { type: "session", version: 3, id: "session-gone", createdAt: t0 - 60_000, cwd: "z" };
    const restoredGoneEvents = [
      { type: "request/context", seq: 0, time: t0, data: { model: "model-legacy" } },
      { type: "step/end", seq: 1, time: t0, data: { turn: 1 } },
      usageEvent(2, 0, "model-legacy", 5, 5, 0, 0),
      { type: "step/end", seq: 3, time: t0 + 60_000, data: { turn: 2 } },
      usageEvent(4, 1, "model-legacy", 0, 0, 0, 0), // 第二条消息但没有用量：只加消息数
    ];
    fs.mkdirSync(path.dirname(gonePath), { recursive: true });
    writeZstd(gonePath, sessionLines(restoredGoneHeader, restoredGoneEvents));
    const afterArchivedRestore = await query(migrateRestartCtx.routes, "?refresh=1");
    assert.equal(afterArchivedRestore.grandTotal, 20, "恢复归档日志后仍是同一份贡献（不是 30）");
    assert.equal(afterArchivedRestore.sessionCount, 4, "会话数不增加");
    assert.equal(afterArchivedRestore.messageCount, 7, "消息数不增加");
    assert.equal(afterArchivedRestore.days[0].turns, 5, "turn 数不增加");
    const stateAfterArchivedRestore = readJson(path.join(CACHE2, "usage-stats-state.json"));
    assert.equal(stateAfterArchivedRestore.sessions[goneKey], undefined, "path: 回退行被替换，不是并存");
    assert.ok(stateAfterArchivedRestore.sessions["id:session-gone"], "恢复的日志按 id 记账");
    assert.deepEqual(Object.keys(stateAfterArchivedRestore.sources).sort(), [fLive, gonePath].sort());

    // ---- 迁移遇到超时：保留磁盘上的 schema-3 状态，下一次完整扫描再迁移（R4）----
    fs.writeFileSync(path.join(CACHE2, "usage-stats-state.json"), JSON.stringify(seedState3));
    fs.writeFileSync(path.join(CACHE2, "usage-stats-cache.json"), JSON.stringify(seedCache3));
    process.env.USAGE_STATS_SCAN_TIMEOUT_MS = "0";
    const timeoutMigrateCtx = makeCtx();
    const timeoutMigrateMod = await import(ENTRY + "?migrate-timeout=1");
    timeoutMigrateMod.apply(timeoutMigrateCtx.ctx);
    const timedOutMigration = await query(timeoutMigrateCtx.routes, "?refresh=1");
    assert.equal(timedOutMigration.partial, true, "迁移扫描超时 → partial");
    assert.ok((timedOutMigration.warnings || []).some((w) => w.includes("扫描超时")));
    assert.equal(timedOutMigration.grandTotal, 17, "超时时按旧 v3 文件状态出数（7 + 10，不迁移）");
    const stillV3 = readJson(path.join(CACHE2, "usage-stats-state.json"));
    assert.equal(stillV3.schema, 3, "超时不得写半份 v4 覆盖 v3 状态");
    assert.deepEqual(Object.keys(stillV3.files).sort(), [fLive, gonePath].sort(), "v3 状态原样保留");
    process.env.USAGE_STATS_SCAN_TIMEOUT_MS = "30000";
    const recoveredMigration = await query(timeoutMigrateCtx.routes, "?refresh=1");
    assert.equal(recoveredMigration.grandTotal, 20, "下一次完整扫描补上迁移残差");
    assert.equal(recoveredMigration.sessionCount, 4, "迁移后账本 2 + 残差 2");
    assert.equal(recoveredMigration.messageCount, 7);
    assert.equal(readJson(path.join(CACHE2, "usage-stats-state.json")).schema, 4, "完整扫描后才落 schema 4");
  } finally {
    process.env.DSH_HOME = HOME;
    process.env.USAGE_STATS_CACHE_DIR = CACHE;
  }

  // ---- 迁移那一刻源文件读不出来：先保留回退行，之后同一路径可读时仍只有一个贡献 ----
  // 评审复现：迁移扫描里 parse 失败 → migrate 只留 path: 回退行且不建源索引；文件修好后
  // 下一轮解析出 id: 键，如果 remap 只看 sources[path] 就会漏删回退行 → 永久双计。
  const HOME4 = path.join(TMP, "home4");
  const SESSIONS4 = path.join(HOME4, "sessions");
  const CACHE4 = path.join(TMP, "cache4");
  const brokenDir = path.join(SESSIONS4, "proj-r", "session-restored");
  fs.mkdirSync(brokenDir, { recursive: true });
  const fBroken = path.join(brokenDir, "session.v4.jsonl.zstd");
  fs.writeFileSync(fBroken, Buffer.from([0x00, 0x01, 0x02, 0x03])); // 不是 zstd 帧 → 解析失败
  const restoredCreated = t0 - 3_600_000;
  const brokenFallbackKey = "path:" + fBroken.replace(/\\/g, "/");
  const seedBrokenRow = {
    rev: "seed-broken", m: 1, t: { [DAY]: 1 }, u: { [DAY]: { "model-gone": [10, 0, 0, 0] } },
    h: {}, last: t0, created: restoredCreated, ver: 4,
  };
  const seedBrokenCache = {
    ok: true,
    schemaVersion: 3,
    sessionCount: 1,
    messageCount: 1,
    dayCount: 1,
    summary: { totalTokens: 10, peakDayTokens: 10, longestSessionMs: 0, currentStreak: 1, longestStreak: 1 },
    grandTotal: 10,
    totals: [{ model: "model-gone", color: "#000", input: 10, output: 0, cacheRead: 0, cacheWrite: 0, total: 10 }],
    days: [{
      date: DAY,
      total: 10,
      turns: 1,
      byModel: [{ model: "model-gone", color: "#000", input: 10, output: 0, cacheRead: 0, cacheWrite: 0, total: 10 }],
    }],
  };
  fs.mkdirSync(CACHE4, { recursive: true });
  fs.writeFileSync(path.join(CACHE4, "usage-stats-state.json"), JSON.stringify({ schema: 3, files: { [fBroken]: seedBrokenRow } }));
  fs.writeFileSync(path.join(CACHE4, "usage-stats-cache.json"), JSON.stringify(seedBrokenCache));

  process.env.DSH_HOME = HOME4;
  process.env.USAGE_STATS_CACHE_DIR = CACHE4;
  try {
    const brokenCtx = makeCtx();
    const brokenMod = await import(ENTRY + "?migrate-broken=1");
    brokenMod.apply(brokenCtx.ctx);
    const afterBroken = await query(brokenCtx.routes, "?refresh=1");
    assert.equal(afterBroken.partial, true, "迁移扫描里有读不出来的源 → partial");
    assert.equal(afterBroken.scan.failed, 1);
    assert.equal(afterBroken.grandTotal, 10, "读不出来时先保留旧行的贡献");
    assert.equal(afterBroken.sessionCount, 1);
    const stateAfterBroken = readJson(path.join(CACHE4, "usage-stats-state.json"));
    assert.equal(stateAfterBroken.schema, 4);
    assert.deepEqual(Object.keys(stateAfterBroken.sessions), [brokenFallbackKey], "只能有回退行");
    assert.equal(stateAfterBroken.sessions[brokenFallbackKey].id, null);
    assert.equal(stateAfterBroken.sessions[brokenFallbackKey].cwd, null);
    assert.deepEqual(Object.keys(stateAfterBroken.sources), [], "读失败的源不进索引");

    // 同一路径变成可读：必须替换回退行，而不是并排再加一份
    writeZstd(fBroken, sessionLines(
      { type: "session", version: 4, id: "session-gone", createdAt: restoredCreated, cwd: "C:\\gone" },
      [
        { type: "request/context", seq: 0, time: t0, data: { model: "model-gone" } },
        { type: "step/end", seq: 1, time: t0, data: { turn: 1 } },
        usageEvent(2, 0, "model-gone", 10, 0, 0, 0),
      ],
    ));
    const afterReadable = await query(brokenCtx.routes, "?refresh=1");
    assert.equal(afterReadable.partial, false);
    assert.equal(afterReadable.grandTotal, 10, "同一会话只有一份贡献（不是 20）");
    assert.equal(afterReadable.sessionCount, 1, "会话数不重复");
    assert.equal(afterReadable.messageCount, 1);
    assert.equal(afterReadable.days[0].turns, 1);
    const stateAfterReadable = readJson(path.join(CACHE4, "usage-stats-state.json"));
    assert.deepEqual(Object.keys(stateAfterReadable.sessions), ["id:session-gone"], "回退行被替换，不是并存");
    assert.deepEqual(Object.keys(stateAfterReadable.sources), [fBroken]);
  } finally {
    process.env.DSH_HOME = HOME;
    process.env.USAGE_STATS_CACHE_DIR = CACHE;
  }

  // ---- 版本路由：查 tag / 跳过预发布 / 命中缓存不重复联网 ----
  const versionRoute = main.routes.get("/api/usage-stats/version");
  const realFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return {
      ok: true,
      json: async () => [{ name: "v0.1.4" }, { name: "v0.2.1-rc.2" }, { name: "v0.2.0" }, { name: "nightly" }],
    };
  };
  const v1 = makeRes();
  await versionRoute.handler({ url: "/api/usage-stats/version", headers: {} }, v1);
  assert.equal(v1.statusCode, 200);
  const info1 = JSON.parse(v1.body);
  assert.equal(info1.ok, true);
  assert.equal(info1.latest, "0.2.0", "取最高稳定版；预发布和非版本 tag 跳过");
  assert.ok(info1.current, "带出自身版本号");
  assert.ok(info1.prompt.includes("v0.2.0"), "给出可复制的更新指令");
  assert.ok(info1.url.startsWith("https://github.com/"), "带仓库地址");
  assert.equal(fetchCount, 1);

  const v2 = makeRes();
  await versionRoute.handler({ url: "/api/usage-stats/version", headers: {} }, v2);
  assert.equal(fetchCount, 1, "缓存期内不重复联网");
  assert.equal(JSON.parse(v2.body).latest, "0.2.0");

  // API 被限流（未登录配额按 IP 算）→ 退到 tags.atom，同一次请求内换源
  const ATOM = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Tags from zcode-usage-stats</title>
<entry><title>v0.2.1</title></entry><entry><title>v0.2.0</title></entry></feed>`;
  let atomHits = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("api.github.com")) return { ok: false, status: 403, json: async () => ({}) };
    atomHits += 1;
    return { ok: true, status: 200, text: async () => ATOM };
  };
  const v3 = makeRes();
  await versionRoute.handler({ url: "/api/usage-stats/version?refresh=1", headers: {} }, v3);
  const info3 = JSON.parse(v3.body);
  assert.equal(info3.latest, "0.2.1", "API 限流时用 atom 兜底");
  assert.equal(info3.source, "tags-atom");
  assert.equal(atomHits, 1);

  // 两个源都失败：仍然回 200、带上错误原因，不把前端搞崩
  globalThis.fetch = async () => { throw new Error("offline"); };
  const v4 = makeRes();
  await versionRoute.handler({ url: "/api/usage-stats/version?refresh=1", headers: {} }, v4);
  const info4 = JSON.parse(v4.body);
  assert.equal(info4.ok, true, "联网失败仍然回 200，不让前端报错");
  assert.match(info4.error, /offline/, "错误原因保留给诊断");
  globalThis.fetch = realFetch;

  fs.rmSync(TMP, { recursive: true, force: true });
  console.log("host-scan: PASS");
})().catch((e) => {
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.error(e);
  process.exit(1);
});
