/* 宿主侧扫描回归：按会话 id 保留账本 + 按文件增量复用 + v3→v4 迁移 + 快照/明细接口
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
const CORE_URL = pathToFileURL(path.join(__dirname, "..", "lib", "usage-core.mjs")).href;
const INSIGHTS = "/api/usage-stats/insights";
const IS_WIN = process.platform === "win32";
const projPath = (...parts) => (IS_WIN ? `C:\\usage-proj\\${parts.join("\\")}` : `/usage-proj/${parts.join("/")}`);
const DAY1 = "2026-10-28";
const DAY2 = "2026-10-29";
const DAY3 = "2026-11-30";
const D1 = new Date(2026, 9, 28, 10, 0, 0).getTime();
const D2 = new Date(2026, 9, 29, 11, 0, 0).getTime();
const D3 = new Date(2026, 10, 30, 12, 0, 0).getTime();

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
function makeCtx(rejection) {
  const routes = new Map();
  const ctx = {
    effect(acquire) { return acquire(); },
    webServer: { register(r) { routes.set(r.path, r); } },
    connection: { requestRejection() { return rejection; } },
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

// 直接打某个端点（明细/认证测试用），返回状态码与解析后的 JSON
async function call(routes, routePath, params, method = "GET") {
  const route = routes.get(routePath);
  assert.ok(route, `注册了 ${routePath} 路由`);
  assert.equal(route.kind, "exact", `${routePath} 是 exact 路由`);
  const search = params ? "?" + new URLSearchParams(params).toString() : "";
  const res = makeRes();
  await route.handler({ url: routePath + search, method, headers: {} }, res);
  let json = null;
  try { json = JSON.parse(res.body); } catch { /* 认证失败是纯文本 */ }
  return { status: res.statusCode, body: res.body, json };
}

// 等后台刷新发布新的一代（不是 refresh 的那次同步响应）
async function waitForGeneration(routes, previous, label) {
  for (let attempt = 0; attempt < 300; attempt++) {
    const summary = await query(routes);
    if (!summary.refreshing && summary.generation && summary.generation !== previous) return summary;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`${label}：刷新未在预期时间内发布新 generation`);
}

function totalsOf(data) {
  return Object.fromEntries((data.totals || []).map((m) => [m.model, m.total]));
}

function sumProjects(projects) {
  return projects.reduce((sum, row) => sum + row.total, 0);
}

function summaryModelTotal(summary, date, model) {
  const day = (summary.days || []).find((d) => d.date === date);
  const row = day ? (day.byModel || []).find((m) => m.model === model) : null;
  return row ? row.total : 0;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

(async () => {
  const core = await import(CORE_URL);
  const main = makeCtx();
  const mod = await import(ENTRY);
  mod.apply(main.ctx);
  assert.ok(main.routes.get("/api/usage-stats"), "注册了 /api/usage-stats 路由");
  assert.equal(main.routes.get("/api/usage-stats").kind, "exact");
  assert.equal(main.routes.get("/api/usage-stats").path, "/api/usage-stats");
  assert.ok(main.routes.get("/api/usage-stats/version"), "注册了 /api/usage-stats/version 路由");
  for (const detailPath of ["/api/usage-stats/detail", "/api/usage-stats/detail/sessions"]) {
    assert.ok(main.routes.get(detailPath), `注册了 ${detailPath} 路由`);
    assert.equal(main.routes.get(detailPath).kind, "exact", `${detailPath} 是 exact 路由`);
  }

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
  assert.equal(typeof first.generation, "string");
  assert.ok(first.generation.length > 0, "summary 带 generation");
  assert.equal(first.schemaVersion, 4, "summary schemaVersion 升到 4");

  // ---- Task 1: 会话页批量带出 DSH 生成标题，行数据/分页/总额不变 ----
  const titleParams = {
    generation: first.generation, model: "model-a", from: DAY, to: DAY, project: core.normalizeProjectKey("x"),
  };
  const sessionsBeforeTitle = await call(main.routes, "/api/usage-stats/detail/sessions", titleParams);
  assert.equal(sessionsBeforeTitle.status, 200);
  assert.deepEqual(sessionsBeforeTitle.json.sessions.map((row) => row.id), ["session-aaa"]);
  const titleDir = path.join(HOME, "storages", "session_projcache", "sessions");
  fs.mkdirSync(titleDir, { recursive: true });
  fs.writeFileSync(path.join(titleDir, "session-aaa.json"), JSON.stringify({
    rows: {
      title: { val: "修复连接池泄漏" },
      titleInput: { val: { first: { text: "ignored first message" } } },
    },
  }));
  const sessionsWithTitle = await call(main.routes, "/api/usage-stats/detail/sessions", titleParams);
  assert.equal(sessionsWithTitle.status, 200);
  assert.equal(sessionsWithTitle.json.titles["session-aaa"], "修复连接池泄漏", "会话页返回 DSH 生成标题");
  assert.deepEqual(sessionsWithTitle.json.sessions, sessionsBeforeTitle.json.sessions, "标题 enrichment 不改会话行形状");
  assert.equal(sessionsWithTitle.json.nextOffset, sessionsBeforeTitle.json.nextOffset, "标题 enrichment 不改分页");
  assert.equal((await query(main.routes)).grandTotal, first.grandTotal, "标题 enrichment 不改用量总额");
  console.log("  ok  testSessionPageIncludesDshTitles：标题批量 enrichment 且用量数据不变");

  // 第二次：未变化 → 全部复用
  const second = await query(main.routes, "?refresh=1");
  assert.deepEqual(totalsOf(second), totalsOf(first));
  assert.equal(second.scan.read, 0, "增量扫描不重读");
  assert.equal(second.scan.reused, 2);
  assert.notEqual(second.generation, first.generation, "每次成功发布都是新一代 generation");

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
  assert.equal(stateAfterDelete.sessions["id:session-bbb"].sourcePath, f2copy,
    "同版本/大小/mtime 下保留 path 排序领先的历史 canonical 来源证据，移动到较后路径不替换它");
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

  // 发布产物：不可变快照（schema 1 + generation），旧的 usage-stats-cache.json 不再写
  assert.equal(fs.existsSync(path.join(CACHE, "usage-stats-cache.json")), false,
    "T3 起不再写 usage-stats-cache.json（快照取代它）");
  const snapshot = readJson(path.join(CACHE, "usage-stats-snapshot.json"));
  assert.equal(snapshot.schemaVersion, 1, "快照文件 schema 1");
  assert.equal(typeof snapshot.generation, "string");
  assert.ok(snapshot.generation.length > 0, "快照带 generation");
  assert.equal(snapshot.summary.schemaVersion, 4, "summary 的 schemaVersion 升到 4");
  assert.equal(snapshot.summary.grandTotal, 61);
  assert.equal(snapshot.summary.sessionCount, 2);
  assert.ok(Array.isArray(snapshot.sessions), "快照带明细会话数组");
  assert.equal(snapshot.sessions.length, 2, "已删除源的贡献仍保留在快照明细里");
  for (const record of snapshot.sessions) {
    assert.equal(record.sourcePath, undefined, "快照不发布扫描内部路径");
    assert.equal(record.sourceRev, undefined);
    for (const field of ["id", "cwd", "label", "created", "last", "ver", "m", "t", "u", "h"]) {
      assert.ok(Object.prototype.hasOwnProperty.call(record, field), `快照会话含 ${field}`);
    }
  }
  assert.ok(snapshot.legacy && typeof snapshot.legacy === "object", "快照带 legacy 残差");

  // ---- 快照文件丢失但 v4 账本在：启动直接从账本重建并发布，不重扫日志 ----
  fs.rmSync(path.join(CACHE, "usage-stats-snapshot.json"));
  const rebuildCtx = makeCtx();
  const rebuildMod = await import(ENTRY + "?snapshot-rebuild=1");
  rebuildMod.apply(rebuildCtx.ctx);
  const rebuilt = await call(rebuildCtx.routes, "/api/usage-stats", null);
  assert.equal(rebuilt.status, 200);
  assert.equal(rebuilt.json.grandTotal, 61, "v4 账本重建快照不改总量");
  assert.equal(rebuilt.json.sessionCount, 2);
  assert.equal(rebuilt.json.refreshing, false, "账本重建不触发扫描");
  assert.ok(rebuilt.json.generation, "重建也是一个完整 generation");
  const rebuiltFile = readJson(path.join(CACHE, "usage-stats-snapshot.json"));
  assert.equal(rebuiltFile.schemaVersion, 1, "重建后快照文件重新落盘");
  assert.equal(rebuiltFile.generation, rebuilt.json.generation);
  const rebuiltDetail = await call(rebuildCtx.routes, "/api/usage-stats/detail", {
    generation: rebuilt.json.generation, model: "model-a", from: DAY1, to: DAY1,
  });
  assert.equal(rebuiltDetail.status, 200);
  assert.equal(sumProjects(rebuiltDetail.json.projects), 25, "重建快照的明细同样可用");

  // ---- 快照兜底恢复：账本缺失/损坏但快照完整时，已保留（含已删除源）的会话不能丢 ----
  // 真实触发：atomicWrite 在 rename 失败时退化为直接覆盖，进程终止会留下截断的 state。
  // 这里的语料里 s2 的源文件已删除，只有账本还记着它的 36 tokens。
  const snapshotPath = path.join(CACHE, "usage-stats-snapshot.json");
  // 顺带覆盖「旧快照没有 key 字段」：剥离 key 后仍必须能恢复（按稳定 id 派生键）
  const legacySnapshotFile = readJson(snapshotPath);
  for (const row of legacySnapshotFile.sessions) delete row.key;
  fs.writeFileSync(snapshotPath, JSON.stringify(legacySnapshotFile));
  assert.equal(legacySnapshotFile.sessions.length, 2);
  fs.writeFileSync(path.join(CACHE, "usage-stats-state.json"), '{"schema":4,"sessions":{"id:session-aaa"');

  const recoverCtx = makeCtx();
  const recoverMod = await import(ENTRY + "?snapshot-recover=1");
  recoverMod.apply(recoverCtx.ctx);
  // 启动：快照照常发布（含已删除源的贡献），账本由快照恢复
  const recoveredBefore = await call(recoverCtx.routes, "/api/usage-stats", null);
  assert.equal(recoveredBefore.status, 200);
  assert.equal(recoveredBefore.json.grandTotal, 61, "启动先服务完整快照（含已删除源的会话）");
  assert.equal(recoveredBefore.json.sessionCount, 2);
  assert.equal(recoveredBefore.json.refreshing, false, "账本恢复不阻塞首屏，也不自动扫描");
  const recoveredDetail = await call(recoverCtx.routes, "/api/usage-stats/detail", {
    generation: recoveredBefore.json.generation, model: "model-b", from: DAY1, to: DAY1,
  });
  assert.equal(recoveredDetail.status, 200);
  assert.equal(sumProjects(recoveredDetail.json.projects), 36, "启动明细里仍有已删除源的会话");

  // 完整扫描：恢复的保留贡献必须原样留在新账本/新快照里（RED 时会掉到 25）
  const recoveredScan = await query(recoverCtx.routes, "?refresh=1");
  assert.equal(recoveredScan.grandTotal, 61, "刷新扫描不得丢掉快照里保留的贡献");
  assert.equal(recoveredScan.sessionCount, 2);
  assert.equal(recoveredScan.messageCount, 3);
  assert.equal(summaryModelTotal(recoveredScan, DAY1, "model-a"), 25);
  assert.equal(summaryModelTotal(recoveredScan, DAY1, "model-b"), 36, "已删除源的 model-b 仍是 36");
  assert.notEqual(recoveredScan.generation, recoveredBefore.json.generation, "扫描发布新代次");
  const recoveredState = readJson(path.join(CACHE, "usage-stats-state.json"));
  assert.equal(recoveredState.schema, 4, "恢复后的账本是 v4（不是半迁移）");
  assert.deepEqual(Object.keys(recoveredState.sessions).sort(), ["id:session-aaa", "id:session-bbb"].sort(),
    "恢复的会话 + 本轮重读的会话都在账本里");
  assert.equal(recoveredState.sessions["id:session-bbb"].sourcePath, null, "恢复行没有源路径（保留但不可重读）");
  assert.deepEqual(recoveredState.sessions["id:session-bbb"].u[DAY]["model-b"], [20, 10, 4, 2],
    "恢复的保留贡献原样留给下一次扫描");
  assert.deepEqual(Object.keys(recoveredState.sources), [f1], "源索引仍只指向现存文件");
  const recoveredDetailAfter = await call(recoverCtx.routes, "/api/usage-stats/detail", {
    generation: recoveredScan.generation, model: "model-b", from: DAY1, to: DAY1,
  });
  assert.equal(recoveredDetailAfter.status, 200);
  assert.equal(sumProjects(recoveredDetailAfter.json.projects), 36, "新快照继续服务保留会话的明细");
  console.log("  ok  testSnapshotRecoversRetainedLedgerWhenStateLost：账本丢失时从快照恢复保留贡献");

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
    assert.equal(migrated.schemaVersion, 4, "迁移后的发布 summary 是 schema 4");
    assert.ok(migrated.generation, "迁移发布带 generation");

    // ---- Task 3: legacy 残差在明细里是显式的「仅历史汇总」项目 ----
    {
      const gen = migrated.generation;
      const legacyParams = { generation: gen, model: "model-other", from: DAY, to: DAY };
      const legacyDetail = await call(migrateCtx.routes, "/api/usage-stats/detail", legacyParams);
      assert.equal(legacyDetail.status, 200);
      assert.equal(legacyDetail.json.ok, true);
      assert.equal(legacyDetail.json.generation, gen, "明细与 summary 同一 generation");
      assert.equal(legacyDetail.json.model, "model-other");
      assert.equal(legacyDetail.json.from, DAY);
      assert.equal(legacyDetail.json.to, DAY);
      assert.equal(legacyDetail.json.projects.length, 1, "legacy 用量单独成一行");
      assert.deepEqual(legacyDetail.json.projects[0], {
        key: core.LEGACY_PROJECT_KEY,
        label: core.LEGACY_PROJECT_LABEL,
        cwd: null,
        total: 3,
        input: 3,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        sessionCount: null,
        legacy: true,
      }, "legacy 行：显式标签、无 cwd、无会话数、不是真实项目");
      assert.equal(legacyDetail.json.projects[0].key.charCodeAt(0), 0, "legacy 保留键以 NUL 开头");
      assert.equal(sumProjects(legacyDetail.json.projects), summaryModelTotal(migrated, DAY, "model-other"),
        "Σ projects === summary 该模型窗口总量（legacy 残差对账）");
      assert.equal(summaryModelTotal(migrated, DAY, "model-other"), 3);

      // 账本能解释的模型不出现 legacy 行；缺 cwd 的账本行走「工作目录不可用」
      const modelADetail = await call(migrateCtx.routes, "/api/usage-stats/detail", {
        generation: gen, model: "model-a", from: DAY, to: DAY,
      });
      assert.equal(modelADetail.json.projects.length, 1);
      assert.equal(modelADetail.json.projects[0].cwd, "C:\\live-proj", "可读行的 cwd 保留");
      assert.equal(modelADetail.json.projects[0].total, 7);
      assert.equal(modelADetail.json.projects[0].legacy, undefined, "账本行没有 legacy 标记");
      assert.equal(sumProjects(modelADetail.json.projects), summaryModelTotal(migrated, DAY, "model-a"));

      // 缺源旧行（cwd 不可用）在本模型上完全被账本解释：进不可用组，没有 legacy 残差
      const legacyModelDetail = await call(migrateCtx.routes, "/api/usage-stats/detail", {
        generation: gen, model: "model-legacy", from: DAY, to: DAY,
      });
      assert.deepEqual(legacyModelDetail.json.projects.map((row) => row.key), [core.UNAVAILABLE_PROJECT_KEY]);
      assert.equal(legacyModelDetail.json.projects[0].total, 10);
      assert.equal(sumProjects(legacyModelDetail.json.projects), summaryModelTotal(migrated, DAY, "model-legacy"));

      // legacy 项目没有会话身份：无论怎么翻页都是空页
      const legacySessions = await call(migrateCtx.routes, "/api/usage-stats/detail/sessions", {
        generation: gen, model: "model-other", from: DAY, to: DAY, project: core.LEGACY_PROJECT_KEY,
      });
      assert.equal(legacySessions.status, 200);
      assert.deepEqual(legacySessions.json.sessions, [], "legacy 项目没有会话行");
      assert.equal(legacySessions.json.nextOffset, null);
      assert.ok((migrated.warnings || []).some((w) => w.includes("归属与小时明细不可用")),
        "summary 明说部分历史数据只有汇总");
      console.log("  ok  testLegacyResidualAppearsAsUnattributedProject：legacy 残差显式成行且对账");

      const window = { generation: gen, from: DAY, to: DAY };
      const distribution = await call(migrateCtx.routes, INSIGHTS, { ...window, view: "projects" });
      assert.equal(distribution.status, 200);
      assert.deepEqual(distribution.json.projects.map((row) => [row.key, row.total, row.sessionCount]), [
        [core.UNAVAILABLE_PROJECT_KEY, 10, 1], [modelADetail.json.projects[0].key, 7, 1],
        [core.LEGACY_PROJECT_KEY, 3, null],
      ], "真实项目、缺工作目录、仅历史汇总分别记账");
      const residual = await call(migrateCtx.routes, INSIGHTS, { ...window, view: "projects", q: "仅历史" });
      assert.deepEqual(residual.json.projects, legacyDetail.json.projects);
      const residualModels = await call(migrateCtx.routes, INSIGHTS, {
        ...window, view: "models", project: core.LEGACY_PROJECT_KEY,
      });
      assert.deepEqual(residualModels.json.models.map((row) => [row.key, row.total, row.sessionCount]),
        [["model-other", 3, null]]);
      const ranked = await call(migrateCtx.routes, INSIGHTS, { ...window, view: "sessions" });
      assert.deepEqual(ranked.json.sessions.map((row) => [row.id, row.total]), [[null, 10], ["session-live", 7]],
        "汇总残差不产生会话，有账本贡献的匿名会话仍可排序");
    }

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
    // 同时清掉上一轮发布的快照，回到「只有 v3 状态 + 旧缓存」的升级前现场；
    // 否则新的启动规则会优先用快照恢复账本，这个用例就不再覆盖 v3 迁移了。
    fs.writeFileSync(path.join(CACHE2, "usage-stats-state.json"), JSON.stringify(seedState3));
    fs.writeFileSync(path.join(CACHE2, "usage-stats-cache.json"), JSON.stringify(seedCache3));
    fs.rmSync(path.join(CACHE2, "usage-stats-snapshot.json"), { force: true });
    process.env.USAGE_STATS_SCAN_TIMEOUT_MS = "0";
    const timeoutMigrateCtx = makeCtx();
    const timeoutMigrateMod = await import(ENTRY + "?migrate-timeout=1");
    timeoutMigrateMod.apply(timeoutMigrateCtx.ctx);
    const timedOutMigration = await query(timeoutMigrateCtx.routes, "?refresh=1");
    assert.equal(timedOutMigration.partial, true, "迁移扫描超时 → partial");
    assert.ok((timedOutMigration.warnings || []).some((w) => w.includes("扫描超时")));
    // 警告是「合并」不是「替换」：旧快照里的 legacy 披露不能因为一次超时扫描就消失
    assert.ok((timedOutMigration.warnings || []).some((w) => w.includes("归属与小时明细不可用")),
      "超时响应必须同时保留已发布快照的 legacy 披露");
    // 超时不得发布半份快照：启动时的 legacy-only 快照（旧缓存口径 20）继续服务
    assert.equal(timedOutMigration.grandTotal, 20, "超时保留已发布快照（旧缓存 20，不是半迁移的 17）");
    assert.equal(timedOutMigration.schemaVersion, 4, "已发布 summary 是 schema 4 口径");
    assert.ok(timedOutMigration.generation, "超时也带 generation（仍是旧快照的）");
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

  // ---- Task 3: 已发布快照 + 明细接口（独立语料：多项目/多日期/多模型/缺 cwd）----
  // 账本口径：项目由 cwd 决定；缺 cwd 进「工作目录不可用」；同 basename 不同路径不合并。
  const HOME5 = path.join(TMP, "home5");
  const SESSIONS5 = path.join(HOME5, "sessions");
  const CACHE5 = path.join(TMP, "cache5");
  const P_ALPHA1 = projPath("alpha");
  const P_ALPHA2 = projPath("other", "alpha");
  const P_BETA = projPath("beta");
  const P_GAMMA = projPath("gamma");
  const P_TIES = projPath("ties");
  const P1_KEY = core.normalizeProjectKey(P_ALPHA1);
  const P2_KEY = core.normalizeProjectKey(P_ALPHA2);
  const BETA_KEY = core.normalizeProjectKey(P_BETA);
  const TIES_KEY = core.normalizeProjectKey(P_TIES);

  const usageAt = (seq, time, model, i, o, cr, cw) => ({
    type: "assistant/message",
    seq,
    time,
    data: {
      turn: 1,
      step: seq,
      message: { role: "assistant", source: { provider: "p", model } },
      usage: { inputTokens: i, outputTokens: o, cacheReadTokens: cr, cacheWriteTokens: cw },
    },
  });
  const writeFixture = (dirName, id, cwd, events) => {
    const dir = path.join(SESSIONS5, dirName, "s");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "session.v4.jsonl.zstd");
    const createdAt = events.length > 0 ? Math.min(...events.map((e) => e.time)) : D1;
    const header = { type: "session", version: 4, id, createdAt };
    if (typeof cwd === "string") header.cwd = cwd;
    writeZstd(file, sessionLines(header, events));
    return file;
  };

  writeFixture("session-d1", "session-d1", P_ALPHA1, [
    usageAt(2, D1, "model-a", 10, 20, 15, 5),
    usageAt(4, D2, "model-a", 50, 0, 0, 0),
  ]);
  writeFixture("session-d2", "session-d2", P_ALPHA1, [usageAt(2, D1, "model-a", 40, 0, 0, 0)]);
  writeFixture("session-d3", "session-d3", P_ALPHA1, [usageAt(2, D1, "model-a", 10, 0, 0, 0)]);
  writeFixture("session-d4", "session-d4", P_ALPHA2, [usageAt(2, D1, "model-a", 30, 5, 0, 0)]);
  writeFixture("session-d5", "session-d5", P_BETA, [
    usageAt(2, D1, "model-a", 20, 10, 5, 5),
    usageAt(4, D1, "model-b", 100, 0, 0, 0),
    usageAt(6, D3, "model-a", 7, 0, 0, 0),
  ]);
  writeFixture("session-d6", "session-d6", null, [usageAt(2, D1, "model-a", 9, 1, 0, 0)]);
  const d7File = writeFixture("session-d7", "session-d7", P_GAMMA, [usageAt(2, D1, "model-a", 35, 0, 0, 0)]);
  // 先写 tie-b 再写 tie-a：账本顺序与期望顺序相反，靠排序保证确定性
  writeFixture("session-d8", "session-tie-b", P_TIES, [usageAt(2, D1, "model-a", 5, 0, 0, 0)]);
  writeFixture("session-d9", "session-tie-a", P_TIES, [usageAt(2, D1, "model-a", 5, 0, 0, 0)]);

  process.env.DSH_HOME = HOME5;
  process.env.USAGE_STATS_CACHE_DIR = CACHE5;
  try {
    const fixtureCtx = makeCtx();
    const fixtureMod = await import(ENTRY + "?detail=1");
    fixtureMod.apply(fixtureCtx.ctx);
    const detailFirst = await query(fixtureCtx.routes, "?refresh=1");
    assert.equal(detailFirst.ok, true);
    assert.equal(detailFirst.grandTotal, 387);
    assert.equal(detailFirst.sessionCount, 9);
    assert.equal(detailFirst.messageCount, 12);
    assert.equal(summaryModelTotal(detailFirst, DAY1, "model-a"), 230);
    assert.equal(summaryModelTotal(detailFirst, DAY1, "model-b"), 100);
    assert.equal(summaryModelTotal(detailFirst, DAY2, "model-a"), 50);
    assert.equal(summaryModelTotal(detailFirst, DAY3, "model-a"), 7);
    const gen = detailFirst.generation;
    assert.ok(gen, "summary 带 generation");

    const insights = (view, params = {}) => call(fixtureCtx.routes, INSIGHTS, {
      generation: gen, from: DAY1, to: DAY1, view, ...params,
    });
    const distribution = await insights("projects");
    assert.equal(distribution.status, 200);
    assert.equal(distribution.json.ok, true);
    assert.equal(distribution.json.generation, gen);
    assert.deepEqual(distribution.json.projects.map((row) => [row.key, row.total, row.sessionCount]), [
      [BETA_KEY, 140, 1], [P1_KEY, 100, 3], [P2_KEY, 35, 1], [core.normalizeProjectKey(P_GAMMA), 35, 1],
      [TIES_KEY, 10, 2], [core.UNAVAILABLE_PROJECT_KEY, 10, 1],
    ], "跨模型合计与会话去重均基于日期窗口");
    assert.deepEqual((await insights("projects", { q: "OTHER" })).json.projects.map((row) => row.key), [P2_KEY]);
    const betaModels = await insights("models", { project: BETA_KEY });
    assert.equal(betaModels.status, 200);
    assert.equal(betaModels.json.generation, gen);
    assert.deepEqual(betaModels.json.models.map((row) => [row.key, row.total, row.input, row.output, row.cacheRead, row.cacheWrite]), [
      ["model-b", 100, 100, 0, 0, 0], ["model-a", 40, 20, 10, 5, 5],
    ], "项目模型仅计本项目在当前窗口的四桶");
    assert.deepEqual((await insights("models", { project: BETA_KEY, q: "-A" })).json.models.map((row) => row.key), ["model-a"]);
    const ranking = await insights("sessions");
    assert.equal(ranking.status, 200);
    assert.equal(ranking.json.generation, gen);
    assert.deepEqual(ranking.json.sessions.map((row) => row.total), [140, 50, 40, 35, 35]);
    assert.equal(ranking.json.nextOffset, 5);
    const rankingSecondPage = await insights("sessions", { offset: ranking.json.nextOffset });
    assert.deepEqual(rankingSecondPage.json.sessions.map((row) => row.total), [10, 10, 5, 5]);
    assert.equal(rankingSecondPage.json.nextOffset, null);
    assert.deepEqual([...ranking.json.sessions, ...rankingSecondPage.json.sessions].map((row) => row.total),
      [140, 50, 40, 35, 35, 10, 10, 5, 5], "五条一页不改变全量排行榜排序");
    assert.equal(ranking.json.sessions[0].id, "session-d5");
    assert.equal(ranking.json.sessions[0].cwd, P_BETA);
    assert.deepEqual((await insights("sessions", { from: DAY2, to: DAY2 })).json.sessions.map((row) => [row.id, row.total]), [["session-d1", 50]]);
    assert.deepEqual((await insights("sessions", { q: "OTHER" })).json.sessions.map((row) => row.id), ["session-d4"]);
    assert.deepEqual((await insights("sessions", { q: "D2" })).json.sessions.map((row) => row.id), ["session-d2"]);
    console.log("  ok  testInsightsGroupByProjectAndRankSessions：跨模型项目、精确模型、全局排行与搜索");

    // ---- 模型 → 项目：精确模型 + 闭区间 + 按 cwd 归组 + 确定性排序 ----
    const detailA = await call(fixtureCtx.routes, "/api/usage-stats/detail", {
      generation: gen, model: "model-a", from: DAY1, to: DAY1,
    });
    assert.equal(detailA.status, 200);
    assert.equal(detailA.json.ok, true);
    assert.equal(detailA.json.generation, gen);
    assert.equal(detailA.json.model, "model-a");
    assert.equal(detailA.json.from, DAY1);
    assert.equal(detailA.json.to, DAY1);
    const rows = detailA.json.projects;
    assert.deepEqual(rows.map((row) => row.label), ["alpha", "beta", "alpha", "gamma", "ties", "工作目录不可用"],
      "总量降序；同量按 label 升序；同 basename 不同路径各成一行");
    assert.deepEqual(rows.map((row) => row.total), [100, 40, 35, 35, 10, 10]);
    for (const row of rows) {
      assert.equal(row.input + row.output + row.cacheRead + row.cacheWrite, row.total, `${row.label} 四桶相加 = total`);
      assert.equal(row.cwd === null, row.label === "工作目录不可用", "缺 cwd 的行 cwd 为 null");
    }
    assert.deepEqual(rows[0], {
      key: P1_KEY, label: "alpha", cwd: P_ALPHA1,
      total: 100, input: 60, output: 20, cacheRead: 15, cacheWrite: 5, sessionCount: 3,
    }, "P_ALPHA1 汇总（d1 50 + d2 40 + d3 10）");
    assert.equal(rows[1].key, BETA_KEY, "beta 40（只算窗口内的 model-a）");
    assert.equal(rows[1].total, 40, "窗口外的 7 不算进来");
    assert.equal(rows[2].key, P2_KEY, "同 basename 的另一个路径是独立项目");
    assert.equal(rows[2].cwd, P_ALPHA2);
    assert.notEqual(rows[2].key, rows[0].key);
    assert.equal(rows[2].total, 35);
    assert.equal(rows[4].key, TIES_KEY);
    assert.equal(rows[4].sessionCount, 2);
    assert.equal(rows[5].key, core.UNAVAILABLE_PROJECT_KEY);
    assert.equal(rows[5].sessionCount, 1);
    assert.equal(rows[5].legacy, undefined, "账本行没有 legacy 标记");
    assert.equal(sumProjects(rows), summaryModelTotal(detailFirst, DAY1, "model-a"),
      "Σ 项目 total === summary 该模型/窗口总量");

    // 别的模型：结果不相交，且同样对账
    const detailB = await call(fixtureCtx.routes, "/api/usage-stats/detail", {
      generation: gen, model: "model-b", from: DAY1, to: DAY1,
    });
    assert.deepEqual(detailB.json.projects.map((row) => row.label), ["beta"]);
    assert.equal(sumProjects(detailB.json.projects), summaryModelTotal(detailFirst, DAY1, "model-b"));
    assert.deepEqual(detailB.json.projects.map((row) => row.key), [BETA_KEY], "不与 model-a 的项目行混在一起");

    // 闭区间：单日窗口只算那一天（d1 在 DAY2 的 50 单独成窗）
    const detailDay2 = await call(fixtureCtx.routes, "/api/usage-stats/detail", {
      generation: gen, model: "model-a", from: DAY2, to: DAY2,
    });
    assert.deepEqual(detailDay2.json.projects.map((row) => row.total), [50]);
    assert.equal(detailDay2.json.projects[0].key, P1_KEY);

    // 项目搜索：label 与完整路径都参与，legacy 不影响过滤
    const searchBy = async (query) => (await call(fixtureCtx.routes, "/api/usage-stats/detail", {
      generation: gen, model: "model-a", from: DAY1, to: DAY1, q: query,
    })).json.projects;
    assert.deepEqual((await searchBy("gamma")).map((row) => row.label), ["gamma"]);
    assert.deepEqual((await searchBy("other")).map((row) => row.total), [35], "命中完整 cwd 片段");
    assert.deepEqual((await searchBy("工作")).map((row) => row.label), ["工作目录不可用"]);
    assert.equal((await searchBy("usage-proj")).length, 5, "命中真实项目路径，缺 cwd 组不参与");
    assert.deepEqual(await searchBy("zzz"), []);
    console.log("  ok  testDetailGroupsExactModelByDateAndCwd：项目行按 cwd/精确模型/闭区间归组");

    // ---- 项目 → 会话分页：四桶、稳定排序、offset、项目过滤、不可用组 ----
    const sessionsFor = async (params) => {
      const res = await call(fixtureCtx.routes, "/api/usage-stats/detail/sessions", {
        generation: gen, model: "model-a", from: DAY1, to: DAY1, ...params,
      });
      assert.equal(res.status, 200);
      assert.equal(res.json.ok, true);
      assert.equal(res.json.generation, gen);
      return res.json;
    };
    const alphaPage = await sessionsFor({ project: P1_KEY });
    assert.deepEqual(alphaPage.sessions.map((row) => row.id), ["session-d1", "session-d2", "session-d3"],
      "会话按 total 降序");
    assert.deepEqual(alphaPage.sessions.map((row) => row.total), [50, 40, 10]);
    assert.deepEqual(alphaPage.sessions[0], {
      id: "session-d1",
      label: null,
      last: D2,
      total: 50,
      input: 10,
      output: 20,
      cacheRead: 15,
      cacheWrite: 5,
      projectKey: P1_KEY,
    }, "会话行：稳定 id + 四桶 + last；label 现在是 null（绝不编造标题）");
    for (const row of alphaPage.sessions) {
      assert.equal(row.input + row.output + row.cacheRead + row.cacheWrite, row.total);
      assert.equal(row.projectKey, P1_KEY);
    }
    assert.equal(alphaPage.nextOffset, null);
    assert.equal(alphaPage.sessions.reduce((sum, row) => sum + row.total, 0), 100, "会话合计 = 项目行 total");
    assert.deepEqual(await sessionsFor({ project: P1_KEY }), alphaPage, "同一请求两次结果一致（稳定排序）");

    // 同分会话按 id 升序（与账本顺序无关）
    const tiePage = await sessionsFor({ project: TIES_KEY });
    assert.deepEqual(tiePage.sessions.map((row) => row.id), ["session-tie-a", "session-tie-b"]);

    // offset 截断与非负整数口径
    assert.deepEqual((await sessionsFor({ project: P1_KEY, offset: "1" })).sessions.map((row) => row.id),
      ["session-d2", "session-d3"]);
    assert.deepEqual((await sessionsFor({ project: P1_KEY, offset: -1 })).sessions.map((row) => row.id),
      ["session-d1", "session-d2", "session-d3"], "负数按 0");
    assert.deepEqual((await sessionsFor({ project: P1_KEY, offset: 3 })), {
      ok: true, generation: gen, sessions: [], nextOffset: null, titles: {},
    });
    assert.deepEqual((await sessionsFor({ project: P1_KEY, offset: 99 })).sessions, []);
    assert.deepEqual((await sessionsFor({ project: P1_KEY, offset: "abc" })).sessions.length, 3, "非法 offset 按 0");

    // 项目过滤：缺 cwd 组、别的模型、legacy 键
    const unavailablePage = await sessionsFor({ project: core.UNAVAILABLE_PROJECT_KEY });
    assert.equal(unavailablePage.sessions.length, 1);
    assert.equal(unavailablePage.sessions[0].id, "session-d6");
    assert.equal(unavailablePage.sessions[0].total, 10);
    assert.equal(unavailablePage.sessions[0].projectKey, core.UNAVAILABLE_PROJECT_KEY);
    assert.deepEqual((await sessionsFor({ project: P1_KEY, model: "model-b" })).sessions, [], "别的模型没有会话");
    const legacyPage = await sessionsFor({ project: core.LEGACY_PROJECT_KEY });
    assert.deepEqual(legacyPage.sessions, [], "legacy 项目永远没有会话行");
    assert.equal(legacyPage.nextOffset, null);

    // 搜索：label / id / 完整 cwd
    assert.deepEqual((await sessionsFor({ project: P1_KEY, q: "d2" })).sessions.map((row) => row.id), ["session-d2"]);
    assert.equal((await sessionsFor({ project: P1_KEY, q: "usage-proj" })).sessions.length, 3);
    assert.deepEqual((await sessionsFor({ project: P1_KEY, q: "zzz" })).sessions, []);
    assert.deepEqual((await sessionsFor({ project: core.UNAVAILABLE_PROJECT_KEY, q: "usage-proj" })).sessions, [],
      "缺 cwd 的会话不会被路径搜索命中");
    console.log("  ok  testSessionPageIncludesBucketsAndStableSort：会话分页四桶/排序/offset/项目过滤");

    // ---- 刷新：先服务旧 generation，原子发布后 summary+detail 一起换代 ----
    const oldGen = gen;
    // 刷新前：旧 generation 的明细可读（同一份已发布快照）
    const oldDetail = await call(fixtureCtx.routes, "/api/usage-stats/detail", {
      generation: oldGen, model: "model-a", from: DAY1, to: DAY1,
    });
    assert.equal(oldDetail.status, 200);
    assert.equal(oldDetail.json.projects.find((row) => row.key === core.normalizeProjectKey(P_GAMMA)).total, 35);

    appendZstd(d7File, linesOf([usageAt(2, D1, "model-a", 10, 0, 0, 0)]));
    const duringRefresh = await call(fixtureCtx.routes, "/api/usage-stats", { refresh: "1" });
    assert.equal(duringRefresh.status, 200);
    assert.equal(duringRefresh.json.generation, oldGen, "刷新期间仍是旧 generation");
    assert.equal(duringRefresh.json.refreshing, true, "明确告诉前端后台在刷新");
    assert.equal(duringRefresh.json.grandTotal, 387, "旧快照总量不变");

    const refreshed = await waitForGeneration(fixtureCtx.routes, oldGen, "testRefreshServesOldThenAtomicallyPublishesNewSnapshot");
    assert.notEqual(refreshed.generation, oldGen, "刷新完成后 generation 改变");
    assert.equal(refreshed.grandTotal, 397, "新快照包含追加的 10");
    assert.equal(refreshed.refreshing, false);
    assert.equal(summaryModelTotal(refreshed, DAY1, "model-a"), 240);

    const newDetail = await call(fixtureCtx.routes, "/api/usage-stats/detail", {
      generation: refreshed.generation, model: "model-a", from: DAY1, to: DAY1,
    });
    assert.equal(newDetail.status, 200);
    assert.equal(newDetail.json.generation, refreshed.generation);
    assert.equal(sumProjects(newDetail.json.projects), 240, "新 generation 的明细与 headline 对账");
    assert.equal(newDetail.json.projects.find((row) => row.key === core.normalizeProjectKey(P_GAMMA)).total, 45);
    const staleDetail = await call(fixtureCtx.routes, "/api/usage-stats/detail", {
      generation: oldGen, model: "model-a", from: DAY1, to: DAY1,
    });
    assert.equal(staleDetail.status, 409, "旧 generation 的明细返回 409");
    assert.deepEqual(staleDetail.json, { ok: false, stale: true });
    for (const view of ["projects", "models", "sessions"]) {
      const stale = await insights(view, { project: P1_KEY });
      assert.equal(stale.status, 409, `旧 generation 的 ${view} 返回 409`);
      assert.deepEqual(stale.json, { ok: false, stale: true });
    }
    console.log("  ok  testRefreshServesOldThenAtomicallyPublishesNewSnapshot：旧快照先服务、发布后整体换代");

    // ---- 409 / 鉴权栅栏：认证先于任何项目路径出现 ----
    const currentGen = refreshed.generation;
    for (const detailPath of ["/api/usage-stats/detail", "/api/usage-stats/detail/sessions"]) {
      const stale = await call(fixtureCtx.routes, detailPath, {
        generation: "not-the-published-generation", model: "model-a", from: DAY1, to: DAY1, project: P1_KEY,
      });
      assert.equal(stale.status, 409, `${detailPath} 对过期 generation 返回 409`);
      assert.deepEqual(stale.json, { ok: false, stale: true });
      const live = await call(fixtureCtx.routes, detailPath, {
        generation: currentGen, model: "model-a", from: DAY1, to: DAY1, project: P1_KEY,
      });
      assert.equal(live.status, 200, `${detailPath} 对当前 generation 返回 200`);
    }

    const unauthorizedCtx = makeCtx(401);
    const unauthorizedMod = await import(ENTRY + "?detail-unauth=1");
    unauthorizedMod.apply(unauthorizedCtx.ctx);
    for (const detailPath of ["/api/usage-stats/detail", "/api/usage-stats/detail/sessions", INSIGHTS]) {
      const denied = await call(unauthorizedCtx.routes, detailPath, {
        generation: currentGen, model: "model-a", from: DAY1, to: DAY1, project: P1_KEY, view: "sessions",
      });
      assert.equal(denied.status, 401, `${detailPath} 未认证请求被拒绝`);
      assert.equal(denied.body, "unauthorized", "认证失败只回纯文本，不泄露数据");
      for (const secret of [P_ALPHA1, P_ALPHA2, "usage-proj", "alpha", "session-d1", core.LEGACY_PROJECT_LABEL]) {
        assert.ok(!denied.body.includes(secret), `认证失败响应里不能出现 ${secret}`);
      }
    }
    const valid = { generation: currentGen, from: DAY1, to: DAY1, view: "projects" };
    const staleWithoutGeneration = await call(fixtureCtx.routes, INSIGHTS, { view: "projects", from: DAY1, to: DAY1 });
    assert.equal(staleWithoutGeneration.status, 409, "缺 generation 同样不能读取快照");
    for (const params of [
      { generation: currentGen, view: "projects", to: DAY1 },
      { generation: currentGen, view: "projects", from: DAY1 },
      { generation: currentGen, from: DAY1, to: DAY1 },
      { ...valid, from: DAY2 }, { ...valid, to: "28/10/2026" }, { ...valid, view: "unknown" },
      { ...valid, view: "models" }, { ...valid, view: "models", project: "" },
    ]) assert.equal((await call(fixtureCtx.routes, INSIGHTS, params)).status, 400, `拒绝参数 ${JSON.stringify(params)}`);
    for (const method of ["POST", "DELETE", "HEAD"]) {
      assert.equal((await call(fixtureCtx.routes, INSIGHTS, valid, method)).status, 405, `拒绝 ${method}`);
    }
    assert.equal((await call(unauthorizedCtx.routes, INSIGHTS, {}, "POST")).status, 401, "方法和参数检查仍先经过信任栅栏");
    console.log("  ok  testStaleGenerationReturnsConflict：409 stale + 鉴权栅栏先于数据");

    // ---- 重启：读持久快照即可服务同一 generation，刷新才发布新代 ----
    const restartDetailCtx = makeCtx();
    const restartDetailMod = await import(ENTRY + "?detail-restart=1");
    restartDetailMod.apply(restartDetailCtx.ctx);
    const afterRestart = await call(restartDetailCtx.routes, "/api/usage-stats", null);
    assert.equal(afterRestart.status, 200);
    assert.equal(afterRestart.json.generation, currentGen, "重启后读持久快照，generation 不变");
    assert.equal(afterRestart.json.refreshing, false, "重启首屏不触发扫描");
    assert.equal(afterRestart.json.grandTotal, 397);
    const restartedDetail = await call(restartDetailCtx.routes, "/api/usage-stats/detail", {
      generation: currentGen, model: "model-a", from: DAY1, to: DAY1,
    });
    assert.equal(restartedDetail.status, 200);
    assert.equal(sumProjects(restartedDetail.json.projects), 240, "重启后明细同样可用（不重扫）");
    const published = await query(restartDetailCtx.routes, "?refresh=1");
    assert.notEqual(published.generation, currentGen, "刷新后发布新 generation");
    assert.equal(published.grandTotal, 397, "刷新不改变总量");
    const staleAfterRestart = await call(restartDetailCtx.routes, "/api/usage-stats/detail", {
      generation: currentGen, model: "model-a", from: DAY1, to: DAY1,
    });
    assert.equal(staleAfterRestart.status, 409, "重启+刷新后旧 generation 过期");

    // 补两份小日志跨过 10 条边界；首尾页各自只带出页内的真实标题。
    for (const id of ["session-small-a", "session-small-b"]) {
      writeFixture(id, id, P_BETA, [usageAt(2, D1, "model-a", 1, 0, 0, 0)]);
    }
    const withExtra = await query(restartDetailCtx.routes, "?refresh=1");
    const pageWindow = { generation: withExtra.generation, from: DAY1, to: DAY1, view: "sessions" };
    const cacheDir = path.join(HOME5, "storages", "session_projcache", "sessions");
    fs.mkdirSync(cacheDir, { recursive: true });
    for (const [id, title] of [["session-d5", "榜首会话"], ["session-small-b", "末页会话"]]) {
      fs.writeFileSync(path.join(cacheDir, id + ".json"), JSON.stringify({ record: { rows: { title: { val: title } } } }));
    }
    const firstPage = (await call(restartDetailCtx.routes, INSIGHTS, pageWindow)).json;
    assert.equal(firstPage.sessions.length, 5);
    assert.equal(firstPage.nextOffset, 5);
    assert.deepEqual(firstPage.titles, { "session-d5": "榜首会话" });
    const secondPage = (await call(restartDetailCtx.routes, INSIGHTS, { ...pageWindow, offset: firstPage.nextOffset })).json;
    assert.equal(secondPage.sessions.length, 5);
    assert.equal(secondPage.nextOffset, 10);
    assert.deepEqual(secondPage.titles, {});
    const lastPage = (await call(restartDetailCtx.routes, INSIGHTS, { ...pageWindow, offset: secondPage.nextOffset })).json;
    assert.deepEqual(lastPage.sessions.map((row) => row.id), ["session-small-b"]);
    assert.deepEqual(lastPage.titles, { "session-small-b": "末页会话" });
    assert.equal(lastPage.nextOffset, null);
    console.log("  ok  testInsightsPagingAndTitles：榜单默认 5 条，仅返回当页标题");
  } finally {
    process.env.DSH_HOME = HOME;
    process.env.USAGE_STATS_CACHE_DIR = CACHE;
  }

  // ---- 极大有限计数：summary 与跨模型项目接口不能序列化出 null ----
  const overflowHome = path.join(TMP, "overflow-home");
  const overflowSessions = path.join(overflowHome, "sessions", "project", "session-overflow");
  const overflowCache = path.join(TMP, "overflow-cache");
  fs.mkdirSync(overflowSessions, { recursive: true });
  writeZstd(path.join(overflowSessions, "session.v4.jsonl.zstd"), sessionLines(
    { type: "session", version: 4, id: "session-overflow", createdAt: t0, cwd: "/project" },
    [usageEvent(2, 2, "model-a", 1e308, 0, 0, 0), usageEvent(4, 3, "model-b", 1e308, 0, 0, 0)],
  ));
  const previousHome = process.env.DSH_HOME;
  const previousCache = process.env.USAGE_STATS_CACHE_DIR;
  process.env.DSH_HOME = overflowHome;
  process.env.USAGE_STATS_CACHE_DIR = overflowCache;
  try {
    const overflowCtx = makeCtx();
    const overflowMod = await import(ENTRY + "?overflow-check=1");
    overflowMod.apply(overflowCtx.ctx);
    const overflowSummary = await query(overflowCtx.routes, "?refresh=1");
    assert.equal(overflowSummary.grandTotal, Number.MAX_SAFE_INTEGER);
    assert.ok(Number.isSafeInteger(overflowSummary.grandTotal));
    const overflowProjects = await call(overflowCtx.routes, INSIGHTS, {
      generation: overflowSummary.generation, from: DAY, to: DAY, view: "projects",
    });
    assert.equal(overflowProjects.status, 200);
    assert.equal(overflowProjects.json.projects[0].input, Number.MAX_SAFE_INTEGER);
    assert.equal(overflowProjects.json.projects[0].total, Number.MAX_SAFE_INTEGER);
    assert.ok(Number.isSafeInteger(overflowProjects.json.projects[0].total));
    console.log("  ok  testExtremeCountersRemainFinite：summary 与全模型项目合计饱和于安全整数上限");
  } finally {
    process.env.DSH_HOME = previousHome;
    process.env.USAGE_STATS_CACHE_DIR = previousCache;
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
