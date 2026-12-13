// dsh-usage-stats —— 使用统计(宿主侧)
//
// 数据来源：直接读取 DSH 的会话日志（~/.dsh/sessions 下的
// session[.vN].jsonl[.zstd]），回放事件聚合 Token 用量：
//   - 按天聚合(趋势图 + 热力图素材)
//   - 按小时聚合到天(单日窗口"按小时"趋势图素材)
//   - 按模型聚合(仪表盘)
//   - 额外统计:会话数、消息数、活跃天数、当前连续天数、最常用模型
//
// 为什么不再走 sessionPersistence 全量 readFrom/open：
//   DSH 0.2.x 起会话日志默认 zstd 压缩，单库可达数百 MB；官方读取接口会逐事件
//   校验/快照，全量读取在 1400+ 会话时要数分钟，60s 超时只能拿到约 10% 的数据。
//   本条直接解析路径约 20s 完成一次全量冷扫描；之后按文件 size+mtime 做增量，
//   只重读追加过的会话，通常 <2s。
//
// 暴露 GET /api/usage-stats   (?refresh=1 强制重新扫描)
//      GET /api/usage-stats/detail            （模型 → 项目聚合，读已发布快照）
//      GET /api/usage-stats/detail/sessions   （项目 → 会话分页，读同一份已发布快照）
//      GET /api/usage-stats/insights          （项目分布、项目内模型、全局会话排行）
// 缓存：一次成功扫描后原子发布不可变快照 usage-stats-snapshot.json（schema 1 + generation），
//       内存里只保留「已发布指针」；扫描进度/账本另存 usage-stats-state.json（按会话文件增量）。
//       usage-stats-cache.json（schema 3）只作为 v3→v4 迁移输入与升级用户的启动兜底，不再写入。
//
// 保留账本（state schema 4）：贡献按会话头里的稳定 id 记账，一个 id 只有一份贡献；
// 源文件归档/移动/删除都不会扣数，只有旧缓存里解释不了的历史量才进 legacy 残差。
import { randomUUID } from "node:crypto";
import { buildCards, checkUpgrade, emptyCardState, normalizeCardState, preserveReclassifiedCardTiers, setModelFamily } from "./tier-core.mjs";
import { CARD_ASSETS } from "./card-assets.mjs";
import { readFile, writeFile, mkdir, rename, readdir, stat } from "node:fs/promises";
import { homedir, cpus } from "node:os";
import { join, dirname, basename } from "node:path";
import {
  newSessionState,
  parseSessionBuffer,
  parseSessionText,
  dateKey,
  hourOf,
} from "./scan-core.mjs";
import {
  isFresh,
  pickLatest,
  pickLatestFromAtom,
  updateAvailable,
  updatePrompt,
  VERSION_TTL_MS,
  VERSION_RETRY_MS,
} from "./version-core.mjs";
import { readSessionTitles } from "./session-title-core.mjs";
import {
  CACHE_SCHEMA_V3,
  STATE_SCHEMA,
  createSessionRecord,
  distributionProjects,
  emptyLegacy,
  legacyFromCache,
  migrateV3State,
  identityWarningsOf,
  projectModels,
  pruneMissingSources,
  rankedSessions,
  selectCanonicalSource,
  sessionKeyFor,
  sessionPage,
  sourceFallbackKey,
  stateFromSnapshot,
} from "./usage-core.mjs";
import { legacyMatches, markLedger, recoveryDecision, snapshotKindOf } from "./recovery-core.mjs";

// 更新检查的来源：仓库只打 tag，没有 GitHub Release，npm 停在 0.1.2。
// 先查 API（有文档、信息全），403（未登录配额按 IP 算）或网络失败时退到 tags.atom（无配额）。
const REPO = "Amer-CN/zcode-usage-stats";
const TAGS_URL = `https://api.github.com/repos/${REPO}/tags?per_page=100`;
const TAGS_ATOM_URL = `https://github.com/${REPO}/tags.atom`;
const REPO_URL = `https://github.com/${REPO}`;

// Current WebServer admits protected routes before calling handlers; older
// hosts require the connection request fence in each handler (see rejectStatus).
export const inject = ["webServer", "connection"];

// 已知模型 → 固定颜色(与「使用统计子组件库」视觉一致);其余按名称散列取调色板
const MODEL_COLORS = {
  "GLM-5.2": "#3d91e7",
  "jiaorong-deepseek-v4-pro": "#41b87b",
  "glm-5.2": "#8c64ef",
  "deepseek-v4-flash": "#ff4d4f",
  "deepseek-v4-pro": "#faad14",
};
const FALLBACK_PALETTE = [
  "#4da6ff", "#50d682", "#a684ff", "#ff7a9e", "#f2b95b",
  "#5ad0ce", "#e07bd0", "#7ac04f", "#e28a5a", "#6d8ef2",
];

// 缓存/状态 schema：结构变化时递增，旧缓存自动失效并重建（避免读出旧口径数字）
// 缓存 schema 本任务升到 4：summary 的 schemaVersion 是发布口径；状态是保留账本 schema 4。
// 迁移残差只认 usage-core 导出的 CACHE_SCHEMA_V3（单一常量，提升 CACHE_SCHEMA 时不会漂移）。
const CACHE_SCHEMA = 4;
// 不可变快照文件：{ schemaVersion: 1, generation, generatedAt, summary, sessions, legacy }
const SNAPSHOT_SCHEMA = 1;
const SNAPSHOT_FILE = "usage-stats-snapshot.json";
const STATE_FILE = "usage-stats-state.json";
const CACHE_FILE = "usage-stats-cache.json"; // v3 旧缓存：只读，绝不写
const LEGACY_WARNING = "部分历史数据仅有汇总，归属与小时明细不可用";
const CACHE_TTL = 60_000; // 60s 后触发后台刷新(SWR)
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const READ_CONCURRENCY = 2; // 解压并发；整份解压后即释放，限制峰值内存
const SESSION_FILE_RE = /^session(?:\.[A-Za-z0-9_-]+)?\.jsonl(?:\.zstd)?$/;
const MAX_SESSION_DEPTH = 4;

// 自身版本：读随包发布的 package.json（link 安装时就是仓库里那份）
let selfVersionPromise = null;
function selfVersion() {
  if (!selfVersionPromise) {
    selfVersionPromise = readFile(new URL("../package.json", import.meta.url), "utf8")
      .then((text) => {
        const version = JSON.parse(text).version;
        return typeof version === "string" ? version : "";
      })
      .catch(() => "");
  }
  return selfVersionPromise;
}

function modelColor(model) {
  if (MODEL_COLORS[model]) return MODEL_COLORS[model];
  let h = 0;
  for (let i = 0; i < model.length; i++) h = (h * 31 + model.charCodeAt(i)) >>> 0;
  return FALLBACK_PALETTE[h % FALLBACK_PALETTE.length];
}

// 连续活跃天数(活跃日 = 当天有 ≥1 条 usage 事件):当前连续 / 历史最长
function computeStreaks(activeKeys) {
  const sorted = [...activeKeys].sort();
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const key of sorted) {
    // 日期键 YYYY-MM-DD 按整日比较,相邻日恰好差 86400000ms
    const diff = prev === null ? -1 : Math.round((Date.parse(key) - Date.parse(prev)) / 86_400_000);
    run = diff === 1 ? run + 1 : 1;
    if (run > longest) longest = run;
    prev = key;
  }
  let current = 0;
  if (sorted.length > 0 && activeKeys.has(dateKey(Date.now()))) {
    current = 1;
    const d = new Date();
    while (true) {
      d.setDate(d.getDate() - 1);
      if (activeKeys.has(dateKey(d.getTime()))) current += 1;
      else break;
    }
  }
  return { current, longest };
}

const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER;

function counterValue(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(-MAX_SAFE_COUNT, Math.min(MAX_SAFE_COUNT, parsed)) : 0;
}

function addCounter(left, right) {
  return counterValue(counterValue(left) + counterValue(right));
}

function emptyMetrics() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
}

function metricsOf(arr) {
  const input = counterValue(arr?.[0]);
  const output = counterValue(arr?.[1]);
  const cacheRead = counterValue(arr?.[2]);
  const cacheWrite = counterValue(arr?.[3]);
  return { input, output, cacheRead, cacheWrite, total: addCounter(addCounter(input, output), addCounter(cacheRead, cacheWrite)) };
}

function addMetrics(target, metrics) {
  target.input = addCounter(target.input, metrics.input);
  target.output = addCounter(target.output, metrics.output);
  target.cacheRead = addCounter(target.cacheRead, metrics.cacheRead);
  target.cacheWrite = addCounter(target.cacheWrite, metrics.cacheWrite);
  target.total = addCounter(target.total, metrics.total);
}

function addToMap(map, model, metrics) {
  let m = map.get(model);
  if (!m) {
    m = emptyMetrics();
    map.set(model, m);
  }
  addMetrics(m, metrics);
}

// DSH 数据根：显式 DSH_HOME > ~/.dsh（与 @deepseek-ai/dsh-home-paths 的默认一致）
function dshHome() {
  const env = process.env.DSH_HOME;
  if (typeof env === "string" && env.trim()) return env.trim();
  return join(homedir(), ".dsh");
}

// 测试/特殊部署可覆盖会话根；默认 <dshHome>/sessions
function sessionsRoot() {
  const env = process.env.USAGE_STATS_SESSIONS_ROOT;
  if (typeof env === "string" && env.trim()) return env.trim();
  return join(dshHome(), "sessions");
}

// 扫描超时：默认 120s；冷扫描实测 20s 左右，留足慢盘/大库余量
function scanTimeoutMs() {
  const n = Number(process.env.USAGE_STATS_SCAN_TIMEOUT_MS);
  return Number.isFinite(n) && n >= 0 ? n : 120_000;
}

// 会话文件发现：sessions/<project>/<session-dir>/session[.vN].jsonl[.zstd]
async function listSessionFiles(root) {
  const files = [];
  const failures = [];
  const stack = [[root, 0]];
  while (stack.length > 0) {
    const [dir, depth] = stack.pop();
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      // A missing path may have disappeared during traversal; other failures
      // mean the discovery set is incomplete and must not be committed.
      if (error && error.code === "ENOENT") continue;
      failures.push({ path: dir, code: String(error && error.code ? error.code : "EIO"),
        message: String(error && error.message ? error.message : error) });
      continue;
    }
    for (const entry of entries) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < MAX_SESSION_DEPTH) stack.push([p, depth + 1]);
      } else if (entry.isFile() && SESSION_FILE_RE.test(entry.name)) {
        files.push(p);
      }
    }
  }
  return { files, failures };
}

function sessionFileVersion(file) {
  const m = /\.v(\d+)\.jsonl/.exec(basename(file));
  return m ? Number(m[1]) : 0;
}

// 同一会话目录可能同时留着迁移前的 v3 和迁移后的 v4（内容重叠）。
// 每个目录只保留版本最高的一份；同版本取更大的文件，避免重复计数。
async function dedupeSessionFiles(files) {
  const byDir = new Map();
  for (const file of files) {
    const dir = dirname(file);
    const version = sessionFileVersion(file);
    const prev = byDir.get(dir);
    if (!prev) {
      byDir.set(dir, { file, version });
      continue;
    }
    if (version > prev.version) {
      byDir.set(dir, { file, version });
      continue;
    }
    if (version < prev.version) continue;
    try {
      const [current, kept] = await Promise.all([stat(file), stat(prev.file)]);
      if (current.size > kept.size) byDir.set(dir, { file, version });
    } catch { /* 取不到大小就保留先遇到的一份 */ }
  }
  return [...byDir.values()].map((entry) => entry.file);
}

// 读一个会话文件 → 可跨进程复用的聚合状态
async function readSessionState(file) {
  const state = newSessionState();
  const ctx = { header: null, currentModel: "other", lastTurn: null, badLines: 0 };
  const buf = await readFile(file);
  if (file.endsWith(".zstd")) parseSessionBuffer(buf, ctx, state);
  else parseSessionText(buf.toString("utf8"), ctx, state);
  if (!ctx.header) throw new Error("缺少会话头");
  return state;
}

function fileRevision(info) {
  // size + mtime 足够判断“文件是否被追加/重写”；比哈希整份文件便宜得多
  return `${info.size}:${Math.floor(info.mtimeMs)}`;
}

function emptyScanState() {
  return { schema: STATE_SCHEMA, sources: {}, sessions: {}, legacy: emptyLegacy() };
}

// v4：保留账本 { schema, sources, sessions, legacy }
function isV4State(value) {
  return Boolean(value)
    && typeof value === "object"
    && value.schema === STATE_SCHEMA
    && value.sources
    && typeof value.sources === "object"
    && value.sessions
    && typeof value.sessions === "object";
}

// v3：按文件聚的旧状态 { schema: 3, files: { [path]: { rev, m, t, u, h, ... } } }
function isV3State(value) {
  return Boolean(value)
    && typeof value === "object"
    && value.schema === 3
    && value.files
    && typeof value.files === "object";
}

// 读 legacy 时容错：缺字段/类型错误一律回空残差，不让坏状态把整轮统计带崩
function legacyOf(state) {
  const legacy = state && typeof state === "object" && state.legacy && typeof state.legacy === "object"
    ? state.legacy
    : null;
  return legacy || emptyLegacy();
}

// 并发池
async function runPool(items, limit, worker) {
  let index = 0;
  const n = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: n }, async () => {
    while (true) {
      const i = index++;
      if (i >= items.length) return;
      await worker(items[i], i);
    }
  }));
}

// 扫描并发度：worker 线程数（默认取 CPU-1，封顶 4）
function workerCount() {
  const raw = Number(process.env.USAGE_STATS_WORKERS);
  if (Number.isFinite(raw) && raw >= 0) return Math.min(Math.floor(raw), 8);
  let cores = 4;
  try { cores = cpus().length || 4; } catch { /* 查询失败就保守取 4 */ }
  return Math.max(1, Math.min(4, cores - 1));
}

// 线程池：每个 worker 同时只跑一个文件；失败的文件由调用方回退到主线程解析。
// 冷扫描的瓶颈是同步的 zstd 解压 + 解析（900MB+ 日志单线程要 40s），
// 除了并行，放到线程池还让宿主事件循环在扫描期间保持响应。
async function createWorkerPool(size) {
  const { Worker } = await import("node:worker_threads");
  const url = new URL("./scan-worker.mjs", import.meta.url);
  const slots = [];    // 存活的 worker
  const idle = [];     // 空闲 worker
  const waiting = [];  // 等空闲 worker 的调用方
  let seq = 0;
  let closed = false;
  const limit = Math.max(1, size); // 需要时才起线程：没有待重读文件的热扫描不必付启动成本

  const release = (slot) => {
    if (closed || slots.indexOf(slot) < 0) return;
    const waiter = waiting.shift();
    if (waiter) waiter(slot);
    else idle.push(slot);
  };

  const remove = (slot) => {
    const i = slots.indexOf(slot);
    if (i >= 0) slots.splice(i, 1);
    const j = idle.indexOf(slot);
    if (j >= 0) idle.splice(j, 1);
  };

  // enqueue=false：调用方立刻接手这个 worker，不放进空闲队列
  const spawn = (enqueue = true) => {
    const worker = new Worker(url);
    const slot = { worker, job: null };
    slots.push(slot);
    if (enqueue) idle.push(slot);

    const fail = (error) => {
      const job = slot.job;
      slot.job = null;
      remove(slot);
      if (job) job.reject(error instanceof Error ? error : new Error(String(error)));
      // 掉的线程要补回来，否则排队的任务永远等不到
      if (!closed && waiting.length > 0) {
        const waiter = waiting.shift();
        try { waiter(spawn(false)); } catch { waiter(null); }
      }
    };

    worker.on("message", (message) => {
      const job = slot.job;
      slot.job = null;
      if (job) {
        if (message && message.ok) job.resolve(message.state);
        else job.reject(new Error(message && message.error ? message.error : "worker 解析失败"));
      }
      release(slot);
    });
    worker.on("error", fail);
    worker.on("exit", (code) => { if (code !== 0) fail(new Error(`worker 退出（code=${code}）`)); });
    return slot;
  };

  // 线程按需启动：热扫描（没有待重读文件）完全不付起线程的成本
  const acquire = () => new Promise((resolve) => {
    const slot = idle.pop();
    if (slot) return resolve(slot);
    if (slots.length < limit) {
      try { return resolve(spawn(false)); } catch { /* 落到下面 */ }
    }
    if (slots.length === 0) return resolve(null);
    waiting.push(resolve);
  });

  return {
    get size() { return limit; },
    async run(file) {
      const slot = await acquire();
      if (!slot) throw new Error("没有可用的扫描线程");
      return new Promise((resolve, reject) => {
        slot.job = { id: ++seq, resolve, reject };
        try {
          slot.worker.postMessage({ type: "file", file });
        } catch (error) {
          slot.job = null;
          release(slot);
          reject(error);
        }
      });
    },
    async close() {
      closed = true;
      waiting.length = 0;
      for (const slot of slots.slice()) {
        if (slot.job) { slot.job.reject(new Error("扫描已结束")); slot.job = null; }
        try { await slot.worker.terminate(); } catch { /* 已退出 */ }
      }
      slots.length = 0;
      idle.length = 0;
    },
  };
}

// 把一次扫描并进账本：同 id 只留一份贡献、已消失的源保留贡献、路径键按 id 重映射。
// 纯计算（不碰 IO）：返回新的 state 对象，入参 state 不被修改。
function applyScanResults(state, discoveredPaths, fileInfo, liveSessions, failedPaths) {
  const sessions = { ...(state.sessions || {}) };
  const parsedByPath = new Map();
  for (const live of liveSessions) parsedByPath.set(live.path, live);
  const discovered = new Set(discoveredPaths);

  // 1) 每个当前文件属于哪个稳定键：本轮解析出来的用 header id，否则沿用上次记录的键
  const keyByPath = new Map();
  for (const path of discoveredPaths) {
    const live = parsedByPath.get(path);
    if (live) {
      keyByPath.set(path, sessionKeyFor(live.parsed && live.parsed.id, path));
      continue;
    }
    const prev = state.sources && state.sources[path];
    if (prev && prev.sessionKey && sessions[prev.sessionKey]) keyByPath.set(path, prev.sessionKey);
  }

  // 2) path: 键 → id: 键的重映射：同一路径重新解析出 id 后，旧键的记录必须让位，
  //    否则同一个文件会以两个键各记一次。重新解析的贡献已包含旧记录的全部数字，
  //    所以这里是「替换」而不是「相加」（相加必然重复计数）。
  for (const [path, newKey] of keyByPath) {
    const prev = state.sources && state.sources[path];
    // 源索引里没有这条路径时（迁移扫描里解析失败、或归档日志之后被放回旧路径），
    // 回退身份键可能还留着一条旧贡献：同样要替换掉，否则就是永久双计。
    const oldKey = prev && prev.sessionKey ? prev.sessionKey : sourceFallbackKey(path);
    if (!oldKey || oldKey === newKey || !sessions[oldKey]) continue;
    const stillReferenced = Object.entries(state.sources || {})
      .some(([otherPath, value]) => otherPath !== path && value && value.sessionKey === oldKey);
    if (!stillReferenced) delete sessions[oldKey];
  }

  // 3) 每个键收集当前候选源：ver 优先取解析态，复用文件用保留记录的 ver；size/mtime 来自 stat
  const groups = new Map();
  for (const path of discoveredPaths) {
    const key = keyByPath.get(path);
    if (!key) continue;
    const live = parsedByPath.get(path) || null;
    const info = fileInfo.get(path) || null;
    const retained = sessions[key] || null;
    const ver = live && live.parsed && Number.isFinite(Number(live.parsed.ver))
      ? Number(live.parsed.ver)
      : (retained ? Number(retained.ver) || 0 : 0);
    let group = groups.get(key);
    if (!group) {
      group = { candidates: [] };
      groups.set(key, group);
    }
    group.candidates.push({
      path,
      ver,
      size: info ? info.size : 0,
      mtimeMs: info ? info.mtimeMs : 0,
      rev: info ? info.rev : null,
      live,
    });
  }

  // 4) 每个键只留一份贡献：重新解析的 canonical 源覆盖记录；复用则保留记录
  const dropKeys = new Set();
  for (const [key, group] of groups) {
    const canonical = selectCanonicalSource(group.candidates);
    const retained = sessions[key];
    const historicalEvidence = retained && retained.canonicalSource && typeof retained.canonicalSource === "object"
      ? retained.canonicalSource
      : retained && typeof retained.sourcePath === "string"
        ? (() => {
          const [size, mtimeMs] = String(retained.sourceRev || "").split(":").map(Number);
          return { path: retained.sourcePath, ver: Number(retained.ver) || 0,
            size: Number.isFinite(size) ? size : 0, mtimeMs: Number.isFinite(mtimeMs) ? mtimeMs : 0,
            mtimeExact: false };
        })()
        : null;
    const historicalPath = historicalEvidence && historicalEvidence.path;
    const retainedSourceSurvives = typeof historicalPath === "string" && discovered.has(historicalPath);
    if (canonical && retained && !historicalEvidence && Number(retained.ver) >= Number(canonical.ver)) {
      // Old snapshots did not carry source rank evidence. Preserve their known
      // version as an opaque historical candidate rather than guessing a downgrade.
      continue;
    }
    if (canonical && retained && !retainedSourceSurvives && historicalEvidence) {
      // Keep a deleted canonical contribution only while its source evidence still
      // outranks every surviving copy under the full version/size/mtime/path order.
      const historical = { path: historicalEvidence.path, ver: Number(historicalEvidence.ver ?? retained.ver) || 0,
        size: Number(historicalEvidence.size) || 0, mtimeMs: Number(historicalEvidence.mtimeMs) || 0 };
      const comparison = selectCanonicalSource([historical, canonical]);
      const tiedAtUnknownPrecision = historicalEvidence.mtimeExact === false
        && historical.ver === Number(canonical.ver) && historical.size === Number(canonical.size)
        && Math.floor(historical.mtimeMs) === Math.floor(Number(canonical.mtimeMs));
      if (comparison === historical || tiedAtUnknownPrecision) continue;
    }
    if (canonical && canonical.live) {
      const record = createSessionRecord(canonical.live.parsed, canonical.path, canonical.rev, null);
      record.canonicalSource = { path: canonical.path, ver: canonical.ver, size: canonical.size,
        mtimeMs: canonical.mtimeMs, mtimeExact: true };
      sessions[key] = record;
      continue;
    }
    if (!retained) continue;
    // 复用（本轮没重读）：保留贡献。但如果记录的来源已经消失、同 id 还有别的副本在，
    // 就把这个键的源索引清掉，让下一轮重新解析那份副本——贡献不能变成不可达的孤儿。
    const sourcePath = retained.sourcePath;
    const survived = typeof sourcePath === "string" && discovered.has(sourcePath);
    const hasOther = group.candidates.some((candidate) => candidate.path !== sourcePath);
    if (!survived && hasOther) dropKeys.add(key);
  }

  // 5) 重建源索引：只索引本轮真的读到/确认过的文件；读失败不记新 rev（下一轮重试）
  const sources = {};
  for (const path of discoveredPaths) {
    const info = fileInfo.get(path);
    if (!info) continue; // stat 失败：沿用旧索引，等下一轮
    if (failedPaths.has(path)) {
      const prev = state.sources && state.sources[path];
      if (prev) sources[path] = prev;
      continue;
    }
    const key = keyByPath.get(path);
    if (!key || dropKeys.has(key)) continue;
    sources[path] = { rev: info.rev, sessionKey: key };
  }
  const merged = { ...(state.sources || {}), ...sources };
  for (const path of Object.keys(merged)) {
    if (dropKeys.has(merged[path] && merged[path].sessionKey)) delete merged[path];
  }

  return pruneMissingSources(
    { schema: STATE_SCHEMA, sources: merged, sessions, legacy: legacyOf(state) },
    discovered,
  );
}

// 一次扫描：复用未变化会话，只重读新增/变化文件；贡献按稳定会话 id 记账。
// 返回 { state, sessionCount, timedOut, reused, read, failed, elapsedMs }：
// state 可能被 replace（v3 迁移完成时），由调用方接过去。
async function scanSessions(currentState, options, warnings, hooks) {
  const startedAt = Date.now();
  const deadline = startedAt + scanTimeoutMs();
  const root = sessionsRoot();
  let files = [];
  let directoryFailures = [];
  try {
    const discovery = await listSessionFiles(root);
    files = await dedupeSessionFiles(discovery.files);
    directoryFailures = discovery.failures;
  } catch (e) {
    directoryFailures = [{ path: root, code: String(e && e.code ? e.code : "EIO"),
      message: String(e && e.message ? e.message : e) }];
  }
  if (directoryFailures.length > 0) {
    for (const failure of directoryFailures) {
      warnings.push(`无法读取会话目录 ${failure.path}（${failure.code}）：${failure.message}`);
    }
    return {
      state: currentState,
      sessionCount: 0,
      timedOut: false,
      reused: 0,
      read: 0,
      failed: 0,
      directoryFailures: directoryFailures.length,
      elapsedMs: Date.now() - startedAt,
    };
  }
  if (files.length === 0) {
    warnings.push(`会话目录为空：${root}`);
  }

  // v3 → v4：旧行没有 id/cwd，无法复用，本轮全部重读；只有完整跑完（没超时）才迁移
  const migrating = Boolean(options && options.stateV3);

  // 线程池：拿不到线程就回退成主线程并发池，功能不受影响
  let pool = null;
  if (process.env.USAGE_STATS_NO_WORKERS !== "1") {
    try {
      pool = await createWorkerPool(workerCount());
    } catch {
      pool = null;
    }
  }
  const concurrency = pool ? Math.max(1, pool.size) : READ_CONCURRENCY;

  const fileInfo = new Map(); // path -> { rev, size, mtimeMs }
  const liveSessions = [];    // 本轮成功解析的文件（供迁移/账本更新）
  const failedPaths = new Set();
  const failedExamples = [];
  let reused = 0;
  let read = 0;
  let failed = 0;
  let timedOut = false;
  let done = 0;
  const total = files.length;

  await runPool(files, concurrency, async (file) => {
    if (Date.now() >= deadline) {
      timedOut = true;
      return;
    }
    let info;
    try {
      info = await stat(file);
    } catch {
      return; // 扫描期间被删除：稍后由 pruneMissingSources 移除
    }
    const rev = fileRevision(info);
    fileInfo.set(file, { rev, size: info.size, mtimeMs: info.mtimeMs });
    if (!migrating) {
      const prev = currentState.sources && currentState.sources[file];
      if (prev && prev.rev === rev) {
        reused += 1;
        done += 1;
        hooks.progress(done, total);
        return;
      }
    }
    try {
      let parsed;
      if (pool) {
        try {
          parsed = await pool.run(file);
        } catch {
          // 线程出错/退出：这份文件回退到主线程解析，不让统计缺口
          parsed = await readSessionState(file);
        }
      } else {
        parsed = await readSessionState(file);
      }
      liveSessions.push({ path: file, rev, size: info.size, mtimeMs: info.mtimeMs, parsed });
      read += 1;
    } catch {
      failed += 1;
      failedPaths.add(file);
      if (failedExamples.length < 5) failedExamples.push(basename(dirname(file)));
      // 读失败不更新源索引（下一轮重试），也绝不动已保留的贡献
    }
    done += 1;
    hooks.progress(done, total);
  }).finally(async () => {
    if (pool) await pool.close();
  });

  let nextState;
  if (migrating) {
    if (timedOut) {
      // 不完整的扫描不能发布迁移结果：磁盘上的 schema-3 状态原样保留，下次完整扫描再迁移
      nextState = options.stateV3;
    } else {
      // 迁移残差要用「迁移前」的 v3 缓存；此时还没写新缓存，读到的一定是旧口径
      const cacheV3 = await loadSchemaV3Cache();
      nextState = pruneMissingSources(
        migrateV3State({ stateV3: options.stateV3, cacheV3, liveSessions }),
        files,
      );
    }
  } else {
    nextState = applyScanResults(currentState, files, fileInfo, liveSessions, failedPaths);
  }

  if (timedOut) {
    warnings.push(`扫描超时：已处理 ${done}/${total} 个会话，下次刷新会继续补齐`);
  }
  if (failed > 0) {
    warnings.push(`${failed} 个会话读取失败${failedExamples.length ? `（${failedExamples.join("、")} 等）` : ""}，已跳过`);
  }
  return {
    state: nextState,
    sessionCount: total,
    timedOut,
    reused,
    read,
    failed,
    elapsedMs: Date.now() - startedAt,
  };
}

// 把账本（sessions + legacy）聚合成前端响应结构。
// 关键：读账本，而不是「当前还能发现文件」的会话——删掉源文件不能扣数。
// schema-3 状态（迁移超时降级）仍按旧口径读 files，行为与改动前一致。
function aggregateStates(state, sessionCountFallback, warnings) {
  const days = new Map();   // dateKey -> { total, turns, byModel: Map(model->metrics) }
  const hourly = new Map(); // dateKey -> Map(hour, { total, byModel: Map(model->metrics) })
  const modelTotals = new Map(); // model -> metrics
  const usageDays = new Set();
  let messageCount = 0;
  let longestSessionMs = 0;

  const ensureDay = (key) => {
    let d = days.get(key);
    if (!d) {
      d = { total: 0, turns: 0, byModel: new Map() };
      days.set(key, d);
    }
    return d;
  };

  const addUsage = (u, t, h) => {
    for (const [date, models] of Object.entries(u || {})) {
      usageDays.add(date);
      const day = ensureDay(date);
      for (const [model, arr] of Object.entries(models || {})) {
        const metrics = metricsOf(arr);
        addToMap(day.byModel, model, metrics);
        addToMap(modelTotals, model, metrics);
        day.total = addCounter(day.total, metrics.total);
      }
    }
    for (const [date, turns] of Object.entries(t || {})) {
      const n = counterValue(turns);
      if (n > 0) {
        const day = ensureDay(date);
        day.turns = addCounter(day.turns, n);
      }
    }
    if (!h) return;
    for (const [date, hours] of Object.entries(h)) {
      let byHour = hourly.get(date);
      if (!byHour) {
        byHour = new Map();
        hourly.set(date, byHour);
      }
      for (const [hourKey, models] of Object.entries(hours || {})) {
        const hour = Number(hourKey);
        if (!Number.isFinite(hour)) continue;
        let bucket = byHour.get(hour);
        if (!bucket) {
          bucket = { total: 0, byModel: new Map() };
          byHour.set(hour, bucket);
        }
        for (const [model, arr] of Object.entries(models || {})) {
          const metrics = metricsOf(arr);
          addToMap(bucket.byModel, model, metrics);
          bucket.total = addCounter(bucket.total, metrics.total);
        }
      }
    }
  };

  const ledger = state && typeof state === "object" && state.sessions && typeof state.sessions === "object"
    ? state.sessions
    : null;
  let sessionCount = 0;
  if (ledger) {
    sessionCount = Object.keys(ledger).length;
    for (const entry of Object.values(ledger)) {
      if (!entry || typeof entry !== "object") continue;
      messageCount = addCounter(messageCount, entry.m);
      const created = counterValue(entry.created);
      const last = counterValue(entry.last);
      if (created > 0 && last > created && last - created > longestSessionMs) {
        longestSessionMs = last - created;
      }
      addUsage(entry.u, entry.t, entry.h);
    }
    // 归属不可用的历史量：只在这里补一次，绝不和账本里的量重复
    const legacy = legacyOf(state);
    messageCount = addCounter(messageCount, legacy.messageCount);
    sessionCount = addCounter(sessionCount, legacy.sessionCount);
    addUsage(legacy.u, legacy.t, null);
  } else {
    const files = state && typeof state === "object" && state.files && typeof state.files === "object"
      ? state.files
      : {};
    for (const entry of Object.values(files)) {
      if (!entry || typeof entry !== "object") continue;
      messageCount = addCounter(messageCount, entry.m);
      const created = counterValue(entry.created);
      const last = counterValue(entry.last);
      if (created > 0 && last > created && last - created > longestSessionMs) {
        longestSessionMs = last - created;
      }
      addUsage(entry.u, entry.t, entry.h);
    }
    sessionCount = counterValue(sessionCountFallback);
  }

  // 当前连续活跃天数（沿用旧口径：按有 turns 的 day 判断）
  let currentStreak = 0;
  const sortedDates = [...days.keys()].sort();
  if (sortedDates.length > 0 && sortedDates[sortedDates.length - 1] === dateKey(Date.now())) {
    currentStreak = 1;
    const d = new Date();
    while (true) {
      d.setDate(d.getDate() - 1);
      if (days.has(dateKey(d.getTime()))) currentStreak += 1;
      else break;
    }
  }

  return {
    days,
    hourly,
    modelTotals,
    sessionCount,
    messageCount,
    currentStreak,
    streaks: computeStreaks(usageDays),
    longestSessionMs,
    warnings,
  };
}

// 把聚合结果转成可序列化、可直接返回给前端的响应结构
function buildCache(s, meta) {
  const dayList = [...s.days.entries()]
    .map(([date, d]) => {
      const hours = [...(s.hourly.get(date) || new Map()).entries()]
        .map(([hour, o]) => ({
          hour,
          total: o.total,
          byModel: [...o.byModel.entries()].map(([model, m]) => ({ model, color: modelColor(model), ...m })),
        }))
        .sort((a, b) => a.hour - b.hour);
      return {
        date,
        total: d.total,
        turns: d.turns,
        byModel: [...d.byModel.entries()].map(([model, m]) => ({ model, color: modelColor(model), ...m })),
        hours: hours.length > 0 ? hours : undefined,
      };
    })
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const totals = [...s.modelTotals.entries()]
    .map(([model, m]) => ({ model, color: modelColor(model), ...m }))
    .sort((a, b) => b.total - a.total);
  const grandTotal = totals.reduce((sum, m) => addCounter(sum, m.total), 0);
  const top = totals[0];
  const topModel = top
    ? { name: top.model, color: top.color, tokens: top.total, percent: grandTotal > 0 ? Math.round((top.total / grandTotal) * 100) : 0 }
    : null;
  // 顶部指标卡(基于全历史,不受时间范围选择影响)
  const peakDayTokens = dayList.reduce((mx, d) => Math.max(mx, d.total), 0);
  const summary = {
    totalTokens: grandTotal, // 累计 Token 数
    peakDayTokens, // 峰值 Token 数(历史单日最大)
    longestSessionMs: s.longestSessionMs || 0, // 最长聊天时长
    currentStreak: s.streaks ? s.streaks.current : 0, // 当前连续天数
    longestStreak: s.streaks ? s.streaks.longest : 0, // 最长连续天数
  };
  return {
    ok: true,
    schemaVersion: CACHE_SCHEMA,
    generatedAt: Date.now(),
    sessionCount: s.sessionCount,
    messageCount: s.messageCount,
    dayCount: dayList.length,
    currentStreak: s.currentStreak,
    summary,
    grandTotal,
    topModel,
    totals,
    days: dayList,
    warnings: s.warnings, // 失败/降级提示
    partial: Boolean(meta && meta.partial),
    scan: meta && meta.scan ? meta.scan : undefined,
  };
}

// ---------- 已发布快照 ----------
// SWR：扫描完成才发布一代不可变快照；过期后先返回旧快照、后台异步刷新，首屏不阻塞。
// 发布顺序是硬约束：完整快照文件先原子落盘，再换内存指针；超时/失败的扫描不换指针，
// 所以 summary 与明细查询可以按 generation 读取同一代数据。
let inflight = null; // 并发重扫互斥:并发期间共享同一份扫描结果
let cacheDir = null; // apply 中按当前 profile 解析；解析不到则回退旧路径

function profileDir() {
  return cacheDir || join(homedir(), ".dsh", "profiles", "web");
}

function legacyCacheFilePath() {
  // 显式指定缓存目录时不做旧路径迁移（测试/隔离部署不应读到宿主真实缓存）
  if (process.env.USAGE_STATS_CACHE_DIR) return null;
  return join(homedir(), ".dsh", "profiles", "web", CACHE_FILE);
}

function cacheFilePath() {
  // schema-3 旧缓存路径：只作为迁移输入/启动兜底读取，本任务起不再写入
  return join(profileDir(), CACHE_FILE);
}

function stateFilePath() {
  return join(profileDir(), STATE_FILE);
}

function snapshotFilePath() {
  return join(profileDir(), SNAPSHOT_FILE);
}

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null;
  }
}

// 读状态：v4 直接用；其它（schema 3 / 文件缺失 / 结构不认识）都作为迁移输入。
// hasV4 区分「真的读到 v4 状态」与「状态缺失时的空账本」：只有前者能直接重建快照，
// 否则首屏会先发布一份空快照、把真正的扫描挡在 TTL 之后。
// 旧行没有 id/cwd 无法复用，所以迁移扫描会全部重读一遍；files 为空时 legacy 残差
// 仍能从旧缓存里把「日志与状态都解释不了」的历史量补回来（绝不用它编造明细）。
async function loadScanState() {
  const j = await readJson(stateFilePath());
  if (isV4State(j)) return { state: j, stateV3: null, hasV4: true };
  return { state: emptyScanState(), stateV3: isV3State(j) ? j : { schema: 3, files: {} }, hasV3: isV3State(j), hasV4: false };
}

// 迁移残差只认 schema-3 的旧公开缓存（新旧路径都试，兼容一次性迁移）。
// 这份缓存可能是升级前留下的，也可能是启动 legacy-only 兜底快照的来源。
async function loadSchemaV3Cache() {
  for (const p of [cacheFilePath(), legacyCacheFilePath()]) {
    if (!p) continue;
    const j = await readJson(p);
    if (j && typeof j === "object" && j.ok === true && Number(j.schemaVersion) === CACHE_SCHEMA_V3) return j;
  }
  return null;
}

export async function atomicWrite(path, text, io = { mkdir, writeFile, rename }) {
  const tmp = `${path}.tmp`;
  await io.mkdir(dirname(path), { recursive: true });
  await io.writeFile(tmp, text, "utf8");
  // Never fall back to writing the destination in place: interrupted fallback
  // writes could truncate the only good snapshot, ledger, or card state file.
  await io.rename(tmp, path);
}

// legacy 里是否有任何正贡献（用量或 turn）。有就说明有一部分历史只剩汇总：
// 明细无法还原归属/小时，必须显式披露而不是编造。
function legacyHasUsage(legacy) {
  if (!legacy || typeof legacy !== "object") return false;
  const usage = legacy.u && typeof legacy.u === "object" ? legacy.u : {};
  for (const models of Object.values(usage)) {
    if (!models || typeof models !== "object") continue;
    for (const arr of Object.values(models)) {
      if (!Array.isArray(arr)) continue;
      for (let i = 0; i < 4; i++) if (Number(arr[i]) > 0) return true;
    }
  }
  const turns = legacy.t && typeof legacy.t === "object" ? legacy.t : {};
  for (const n of Object.values(turns)) if (Number(n) > 0) return true;
  return false;
}

// 汇总里追加「仅有汇总」披露。返回新对象，不改入参。
function discloseLegacy(summary, legacy) {
  if (!legacyHasUsage(legacy)) return summary;
  const warnings = Array.isArray(summary.warnings) ? summary.warnings.slice() : [];
  if (!warnings.includes(LEGACY_WARNING)) warnings.push(LEGACY_WARNING);
  return { ...summary, warnings };
}

// 已发布快照的警告 + 最近一次扫描尝试的警告：合并（不是替换）、去重、顺序确定（已发布在前）。
// 一次超时/读失败的尝试不能让已发布快照里的披露消失——尤其 legacy「仅有汇总」的提示，
// 因为此时返回的总量仍然包含 legacy 残差。非数组/非字符串项按原值保留，绝不抛异常。
function mergeWarnings(publishedWarnings, attemptWarnings) {
  const merged = [];
  const seen = new Set();
  for (const list of [publishedWarnings, attemptWarnings]) {
    if (!Array.isArray(list)) continue;
    for (const warning of list) {
      const key = typeof warning === "string" ? warning : String(warning);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(warning);
    }
  }
  return merged;
}

// 账本 → 快照明细：只发布明细需要的字段（sourcePath/sourceRev 是扫描内部信息，不发布）。
// 每一行额外带 map key（`key`）：账本丢失时靠它无损恢复（含 id-less 旧行），读方忽略即可。
function publishedSessionsOf(state) {
  const ledger = state && typeof state === "object" && state.sessions && typeof state.sessions === "object"
    ? state.sessions
    : {};
  const out = [];
  for (const [key, entry] of Object.entries(ledger)) {
    if (!entry || typeof entry !== "object") continue;
    out.push({
      key,
      id: typeof entry.id === "string" && entry.id ? entry.id : null,
      cwd: typeof entry.cwd === "string" && entry.cwd ? entry.cwd : null,
      label: typeof entry.label === "string" && entry.label ? entry.label : null,
      created: Number(entry.created) || 0,
      last: Number(entry.last) || 0,
      ver: Number(entry.ver) || 0,
      m: Number(entry.m) || 0,
      t: entry.t && typeof entry.t === "object" ? entry.t : {},
      u: entry.u && typeof entry.u === "object" ? entry.u : {},
      h: entry.h && typeof entry.h === "object" ? entry.h : {},
    });
  }
  return out;
}

function recoverySourcesOf(state) {
  const sessions = state && typeof state === "object" && state.sessions && typeof state.sessions === "object"
    ? state.sessions : {};
  const sources = {};
  for (const [key, entry] of Object.entries(sessions)) {
    if (entry?.canonicalSource && typeof entry.canonicalSource.path === "string") {
      sources[key] = entry.canonicalSource;
    } else if (typeof entry?.sourcePath === "string") {
      const [size, mtimeMs] = String(entry.sourceRev || "").split(":").map(Number);
      sources[key] = { path: entry.sourcePath, ver: Number(entry.ver) || 0,
        size: Number.isFinite(size) ? size : 0, mtimeMs: Number.isFinite(mtimeMs) ? mtimeMs : 0,
        mtimeExact: false };
    }
  }
  return sources;
}

// 一份完整快照（summary + 明细 + legacy + 新 generation）。summary 就是公开响应口径。
// options: { warnings, partial, scan, sessionCount, generation }
function snapshotOf(state, options = {}) {
  const warnings = mergeWarnings(Array.isArray(options.warnings) ? options.warnings : [], identityWarningsOf(state));
  const aggregated = aggregateStates(state, options.sessionCount || 0, warnings);
  const built = buildCache(aggregated, {
    partial: Boolean(options.partial),
    scan: options.scan,
  });
  const legacy = legacyOf(state);
  const summary = discloseLegacy(built, legacy);
  return {
    schemaVersion: SNAPSHOT_SCHEMA,
    generation: options.generation || randomUUID(),
    ledgerGeneration: options.ledgerGeneration || state?.ledgerGeneration || null,
    snapshotKind: options.snapshotKind || "full",
    generatedAt: summary.generatedAt,
    summary,
    sessions: publishedSessionsOf(state),
    recoverySources: recoverySourcesOf(state),
    legacy,
  };
}

function isSnapshotFile(value) {
  return Boolean(value)
    && typeof value === "object"
    && value.schemaVersion === SNAPSHOT_SCHEMA
    && typeof value.generation === "string" && value.generation !== ""
    && value.summary && typeof value.summary === "object" && value.summary.ok === true
    && Array.isArray(value.sessions)
    && value.legacy && typeof value.legacy === "object";
}

async function loadSnapshotFile() {
  const j = await readJson(snapshotFilePath());
  return isSnapshotFile(j) ? j : null;
}

async function persistSnapshot(snapshot) {
  await atomicWrite(snapshotFilePath(), JSON.stringify(snapshot));
}

export function apply(ctx) {
  const { webServer, connection } = ctx;
  if (!webServer) return;
  // register() returns a disposer; the plugin fiber must own it so both
  // unloading and failed activation release every API and asset route.
  const registerRoute = (route) => ctx.effect(() => webServer.register({ ...route, auth: "required" }));

  // 缓存跟随当前 profile（此前硬编码 profiles/web 是历史遗留）。
  // 解析不到时回退旧路径，保证不断；读缓存时新旧路径都试（一次性迁移）。
  try {
    const profile = typeof ctx.get === "function" ? ctx.get("profileContext") : null;
    if (profile && typeof profile.dir === "string" && profile.dir) cacheDir = profile.dir;
  } catch { /* 保持旧路径 */ }
  const envCacheDir = process.env.USAGE_STATS_CACHE_DIR;
  if (typeof envCacheDir === "string" && envCacheDir.trim()) cacheDir = envCacheDir.trim();

  // ---------- 版本 / 更新检查 ----------
  // 懒拉取：不在 apply 里联网，等前端第一次问（面板页脚或侧栏图标）时才查。
  // 结果落盘，重启后不必重查；离线/限流只记 error，不影响统计。
  const versionFilePath = () => join(cacheDir || join(homedir(), ".dsh", "profiles", "web"), "usage-stats-version.json");
  let versionState = { checkedAt: 0, latest: null, error: null, source: null };
  let versionInflight = null;
  let versionLoadInflight = null;

  const loadVersionState = () => {
    if (!versionLoadInflight) {
      // Every request must finish the same disk load before checking freshness
      // or starting a refresh, so a late saved value cannot roll back new data.
      versionLoadInflight = (async () => {
        const saved = await readJson(versionFilePath());
        if (saved && typeof saved === "object") {
          versionState = {
            checkedAt: Number(saved.checkedAt) || 0,
            latest: typeof saved.latest === "string" ? saved.latest : null,
            error: typeof saved.error === "string" ? saved.error : null,
            source: typeof saved.source === "string" ? saved.source : null,
          };
        }
      })();
    }
    return versionLoadInflight;
  };

  const refreshVersion = async (force) => {
    await loadVersionState();
    const ttl = versionState.error ? VERSION_RETRY_MS : VERSION_TTL_MS;
    if (!force && isFresh(versionState.checkedAt, Date.now(), ttl)) return versionState;
    if (versionInflight) return versionInflight;
    versionInflight = (async () => {
      const current = await selfVersion();
      const userAgent = `zcode-usage-stats/${current || "unknown"}`;
      const signal = () => (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(6_000)
        : undefined);
      let latest = null;
      let source = null;
      let lastError = null;
      try {
        if (typeof fetch !== "function") throw new Error("当前运行时没有 fetch");
        const res = await fetch(TAGS_URL, {
          headers: { "User-Agent": userAgent, Accept: "application/vnd.github+json" },
          signal: signal(),
        });
        if (!res.ok) throw new Error(`GitHub tags API HTTP ${res.status}`);
        const tags = await res.json();
        latest = pickLatest(Array.isArray(tags) ? tags.map((tag) => tag && tag.name) : []);
        if (latest) source = "tags-api";
        else lastError = new Error("没有可识别的稳定版 tag");
      } catch (e) {
        lastError = e;
      }
      // 未登录 API 每 IP 每小时 60 次，共享出口很容易 403：退到无配额的 tags.atom
      if (!latest) {
        try {
          const res = await fetch(TAGS_ATOM_URL, {
            headers: { "User-Agent": userAgent, Accept: "application/atom+xml" },
            signal: signal(),
          });
          if (!res.ok) throw new Error(`tags.atom HTTP ${res.status}`);
          latest = pickLatestFromAtom(await res.text());
          if (latest) source = "tags-atom";
          else lastError = lastError || new Error("没有可识别的稳定版 tag");
        } catch (e) {
          lastError = lastError || e;
        }
      }
      if (latest) {
        versionState = { checkedAt: Date.now(), latest, error: null, source };
      } else {
        versionState = {
          ...versionState,
          checkedAt: Date.now(),
          error: String((lastError && lastError.message) || lastError || "更新检查失败"),
        };
      }
      try {
        await atomicWrite(versionFilePath(), JSON.stringify(versionState));
      } catch { /* 写盘失败不影响本次返回，下次再写 */ }
      return versionState;
    })().finally(() => { versionInflight = null; });
    return versionInflight;
  };

  const versionPayload = async (force) => {
    const [current, state] = await Promise.all([selfVersion(), refreshVersion(force)]);
    const latest = state.latest || null;
    // 读不到自身版本时不猜「有没有新版」：宁可不显示，也不误导用户去升一个可能更旧的版本
    const comparable = Boolean(current) && Boolean(latest);
    return {
      ok: true,
      current: current || "",
      latest,
      updateAvailable: comparable ? updateAvailable(current, latest) : false,
      checkedAt: state.checkedAt || 0,
      error: state.error || null,
      source: state.source || null,
      repo: REPO,
      url: REPO_URL,
      prompt: latest ? updatePrompt(latest, REPO) : "",
    };
  };

  // New hosts pass the Peer already admitted by WebServer/Connection, including
  // Host/Origin and credential checks. Never authenticate it twice or replace it
  // with browserPeer; this plugin exposes private owner-only usage and writes.
  const rejectStatus = (req, peer) => {
    if (peer !== undefined) {
      if (peer?.principal?.kind !== "owner") return 403;
      return peer.signal?.aborted === false ? undefined : 401;
    }
    // Old hosts have no route Peer. Keep their trust fence; no fence means deny.
    return connection && typeof connection.requestRejection === "function"
      ? connection.requestRejection(req)
      : 503;
  };

  const rejectResponse = (res, status) => {
    res.statusCode = status;
    res.end(status === 401 ? "unauthorized" : status === 403 ? "forbidden" : "service unavailable");
  };

  let state = emptyScanState();
  let pendingV3 = null;   // 还没迁移的 schema-3 状态（完整扫描跑完才消费）
  let migrating = false;  // 迁移进行中：禁止 checkpoint，避免用半份 v4 覆盖磁盘上的 v3
  let stateDirty = false;
  let stateWrite = Promise.resolve();
  // 每份汇总和明细响应只读一个已发布指针。
  let published = null;
  let lastAttempt = null;   // 最近一次扫描尝试的 partial/warnings/scan（超时也要如实反映）
  let lastScanFinishedAt = 0; // 最近一次扫描尝试完成的时间（超时也要算）：避免每次轮询都重扫
  let startupError = null;  // 启动/首次扫描彻底失败：没有已发布快照时用它回 500（与旧行为一致）
  let recoveryConflict = false;
  // 首屏进度：无快照时立刻回 pending，前端轮询等结果，不再干等整轮扫描
  const progress = { running: false, done: 0, total: 0 };

  const persistScanState = async (nextState = state, { generation = nextState?.ledgerGeneration || null, snapshotGeneration = nextState?.snapshotGeneration || null, complete = nextState?.ledgerComplete === true, force = false } = {}) => {
    if (migrating) return stateWrite;
    if (!force && !stateDirty && nextState === state) return stateWrite;
    const candidate = { ...nextState, ledgerGeneration: generation, snapshotGeneration, ledgerComplete: Boolean(complete) };
    const serialized = JSON.stringify(candidate);
    const pending = stateWrite.catch(() => {}).then(() => atomicWrite(stateFilePath(), serialized));
    stateWrite = pending.catch(() => {});
    try {
      await pending;
      state = candidate;
      stateDirty = false;
    } catch (error) {
      stateDirty = true;
      throw error;
    }
    return stateWrite;
  };

  const stateReady = loadScanState().then((loaded) => {
    state = loaded.state;
    pendingV3 = loaded.stateV3;
    return loaded;
  });

  const publishSnapshot = (snapshot) => {
    published = {
      generation: snapshot.generation,
      summary: snapshot.summary,
      sessions: snapshot.sessions,
      legacy: snapshot.legacy,
      generatedAt: Number(snapshot.generatedAt)
        || Number(snapshot.summary && snapshot.summary.generatedAt)
        || 0,
    };
  };

  // 启动顺序：已落盘的完整快照 → v4 账本（不重扫）→ v3 旧缓存（legacy-only 兜底）。
  // 快照与账本一起读：快照有效但账本缺失/损坏（例如原子写退化为直接覆盖时进程被终止，
  // 留下半份 state）时，必须先用快照恢复账本。否则下一次扫描只按现存日志重建，
  // 归档/永久删除的会话会悄悄从总量和重写后的快照里消失（partial:false、无告警）。
  // 三者都没有就保持未发布：summary 回 pending，等第一次成功扫描发布。
  // 启动失败不阻塞 apply：没有快照时由 summary 路由回 500（与旧口径一致）。
  const startupReady = (async () => {
    const [snapshot, loaded] = await Promise.all([loadSnapshotFile(), stateReady]);
    const v3SnapshotMigration = loaded.hasV3 && snapshot
      && (snapshotKindOf(snapshot) === "legacy-only"
        || (snapshotKindOf(snapshot) === "unknown" && Array.isArray(snapshot.sessions) && snapshot.sessions.length === 0));
    const migrationCache = v3SnapshotMigration ? await loadSchemaV3Cache() : null;
    const decision = recoveryDecision({ state: loaded.state, hasState: loaded.hasV4, snapshot,
      hasSnapshot: Boolean(snapshot), isV3: loaded.hasV3, hasV3Cache: Boolean(migrationCache),
      legacyMatchesV3: Boolean(migrationCache && legacyMatches(snapshot.legacy, legacyFromCache(migrationCache))) });
    if (decision.mode === "conflict") {
      recoveryConflict = true;
      publishSnapshot(snapshot);
      lastAttempt = { partial: true, warnings: ["账本与快照实际贡献冲突，刷新与卡册升级已冻结"], scan: undefined };
      return;
    }
    if (decision.mode === "use-state" || decision.mode === "rebuild-from-state") {
      state = markLedger(loaded.state, loaded.state.ledgerGeneration || randomUUID());
      if (decision.mode === "use-state") {
        const rebuilt = snapshotOf(state, { generation: state.ledgerGeneration, ledgerGeneration: state.ledgerGeneration });
        if (snapshot) { publishSnapshot(snapshot); return; }
        try {
          await persistSnapshot(rebuilt);
          publishSnapshot(rebuilt);
          stateDirty = true;
          await persistScanState(state, { generation: rebuilt.generation, snapshotGeneration: rebuilt.generation, complete: true, force: true });
        } catch (error) {
          // Without a committed snapshot, a failed rebuild must not publish this ledger.
          startupError = String(error && error.message ? error.message : error);
        }
        return;
      }
      const rebuildGeneration = loaded.state.ledgerGeneration || randomUUID();
      const rebuilt = snapshotOf(loaded.state, { generation: rebuildGeneration, ledgerGeneration: rebuildGeneration });
      try {
        await persistSnapshot(rebuilt);
      } catch (error) { startupError = String(error && error.message ? error.message : error); return; }
      publishSnapshot(rebuilt);
      return;
    }
    if (decision.mode === "restore-snapshot" || decision.mode === "adopt-matching") {
      publishSnapshot(snapshot);
      state = markLedger(stateFromSnapshot(snapshot), snapshot.ledgerGeneration || snapshot.generation);
      pendingV3 = null;
      stateDirty = true;
      try { await persistScanState(state, { generation: snapshot.generation, snapshotGeneration: snapshot.generation, complete: true, force: true }); }
      catch (error) { lastAttempt = { partial: true, warnings: [`账本恢复失败：${error.message || error}`] }; }
      return;
    }
    if (decision.mode === "use-legacy-only") { publishSnapshot(snapshot); return; }
    const cacheV3 = migrationCache || await loadSchemaV3Cache();
    if (!cacheV3) return;
    // 升级用户：只有聚合缓存也要立刻有首屏。所有已知量进 legacy（不编造会话归属），
    // 然后由常规的过期逻辑（generatedAt 较旧）启动迁移扫描。
    const legacy = legacyFromCache(cacheV3);
    const summary = discloseLegacy({ ...cacheV3, schemaVersion: CACHE_SCHEMA }, legacy);
    const legacySnapshot = {
      schemaVersion: SNAPSHOT_SCHEMA,
      generation: randomUUID(),
      ledgerGeneration: null,
      snapshotKind: "legacy-only",
      generatedAt: Number(cacheV3.generatedAt) || Date.now(),
      summary,
      sessions: [],
      legacy,
    };
    try {
      await persistSnapshot(legacySnapshot);
    } catch { /* 写盘失败不影响本次服务 */ }
    publishSnapshot(legacySnapshot);
  })().catch((e) => {
    startupError = String(e && e.message ? e.message : e);
  });

  let lastCheckpoint = Date.now();
  const hooks = {
    progress(done, total) {
      progress.done = done;
      progress.total = total;
      stateDirty = true;
      if (done < total && Date.now() - lastCheckpoint > 5000) {
        lastCheckpoint = Date.now();
        void persistScanState().catch(() => { stateDirty = true; });
      }
    },
  };

  const ensureScan = () => {
    if (recoveryConflict) return Promise.resolve();
    if (!inflight) {
      progress.running = true;
      progress.done = 0;
      progress.total = 0;
      inflight = (async () => {
        await stateReady;
        const warnings = [];
        const stateV3 = pendingV3;
        migrating = Boolean(stateV3);
        const scan = await scanSessions(state, { stateV3 }, warnings, hooks)
          .finally(() => { migrating = false; });
        const previousState = state;
        const candidateState = scan.state;
        const discoveryIncomplete = Number(scan.directoryFailures) > 0;
        // 只有完整目录枚举且未超时的扫描才消费待迁移输入。
        const migrationPending = Boolean(stateV3) && (scan.timedOut || discoveryIncomplete);
        // 超时或目录枚举不完整只更新 lastAttempt；保留已发布指针。
        const nextGeneration = randomUUID();
        const candidate = snapshotOf(candidateState, {
          generation: nextGeneration,
          ledgerGeneration: nextGeneration,
          sessionCount: scan.sessionCount,
          warnings,
          partial: scan.timedOut || discoveryIncomplete || scan.failed > 0,
          scan: {
            sessions: scan.sessionCount,
            read: scan.read,
            reused: scan.reused,
            failed: scan.failed,
            directoryFailures: scan.directoryFailures || 0,
            elapsedMs: scan.elapsedMs,
            timedOut: scan.timedOut,
          },
        });
        lastAttempt = {
          partial: candidate.summary.partial,
          warnings: candidate.summary.warnings,
          scan: candidate.summary.scan,
        };
        if (discoveryIncomplete || migrationPending) {
          // 发现集合不完整时，不推进账本或源 revision；恢复后的完整扫描必须重新对账。
          stateDirty = false;
          return;
        }
        if (scan.timedOut) {
          state = previousState;
          stateDirty = false;
          return; // 不完整扫描不能覆盖唯一完整账本
        }
        candidateState.ledgerGeneration = nextGeneration;
        candidateState.ledgerComplete = true;
        stateDirty = true;
        await persistScanState(candidateState, { generation: nextGeneration, snapshotGeneration: published?.generation || null, complete: false });
        if (stateV3) pendingV3 = null; // consume migration input only after candidate state is durably accepted
        // 完整快照原子写入是公开提交点；失败时磁盘state仍只是未发布候选。
        await persistSnapshot(candidate);
        publishSnapshot(candidate);
        try { await persistScanState(candidateState, { generation: nextGeneration, snapshotGeneration: nextGeneration, complete: true, force: true }); }
        catch { /* snapshot提交已成功；启动按generation恢复 */ }
      })().catch((e) => {
        const message = String(e && e.message ? e.message : e);
        if (published) {
          lastAttempt = {
            partial: true,
            warnings: [...((lastAttempt && lastAttempt.warnings) || []), `刷新失败：${message}`],
            scan: lastAttempt ? lastAttempt.scan : undefined,
          };
        } else {
          startupError = message;
        }
      }).finally(() => {
        inflight = null;
        progress.running = false;
        lastScanFinishedAt = Date.now();
      });
    }
    return inflight;
  };

  const writeJson = (res, status, payload) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(payload));
  };

  const cardsPath = join(profileDir(), "usage-stats-cards.json");
  let cardState = emptyCardState();
  let cardStateError = null;
  const cardsReady = readFile(cardsPath, "utf8").then((text) => {
    cardState = normalizeCardState(JSON.parse(text));
  }).catch((error) => {
    if (error.code !== "ENOENT") cardStateError = "卡册状态读取失败，请检查状态文件后重启宿主";
  });
  let cardWrite = Promise.resolve();

  registerRoute({
    kind: "exact",
    path: "/api/usage-stats/cards/upgrade",
    handler: async (req, res, peer) => {
      const rejection = rejectStatus(req, peer);
      if (rejection !== undefined) return rejectResponse(res, rejection);
      if (req.method !== "POST") return writeJson(res, 405, { ok: false, error: "method-not-allowed" });
      // 自定义 JSON 请求头防止浏览器用跨站表单发起写操作。
      if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers?.["content-type"] || ""))) {
        return writeJson(res, 415, { ok: false, error: "json-required" });
      }
      let input;
      try {
        let text = "";
        for await (const chunk of req) {
          text += chunk;
          if (Buffer.byteLength(text) > 4096) return writeJson(res, 413, { ok: false, error: "body-too-large" });
        }
        input = JSON.parse(text);
        if (!input || typeof input.family !== "string" || typeof input.tier !== "string") throw new Error();
      } catch {
        return writeJson(res, 400, { ok: false, error: "invalid-request" });
      }
      // 串行校验 + 落盘 + 发布：重复点击和并发请求不能越级，写失败不改内存。
      const operation = cardWrite.then(async () => {
        await Promise.all([startupReady, cardsReady]);
        if (cardStateError) return writeJson(res, 503, { ok: false, error: cardStateError });
        if (recoveryConflict) return writeJson(res, 409, { ok: false, error: "recovery-conflict" });
        const snapshot = published;
        if (!snapshot) return writeJson(res, 409, { ok: false, error: "snapshot-pending" });
        const view = buildCards(snapshot.summary.days, cardState);
        const family = view.cards.find((card) => card.key === input.family);
        if (!family) return writeJson(res, 404, { ok: false, error: "unknown-family" });
        if (family.artwork !== true) return writeJson(res, 409, { ok: false, error: "artwork-not-ready", cards: view });
        const checked = checkUpgrade(family.tier, input.tier, family);
        if (!checked.ok) return writeJson(res, 409, { ok: false, error: checked.reason, cards: view });
        const next = preserveReclassifiedCardTiers(snapshot.summary.days, cardState);
        next.revision += 1;
        const saved = next.families[family.key];
        next.families[family.key] = {
          tier: input.tier,
          history: [...(saved ? saved.history : []), { tier: input.tier, at: Date.now() }],
        };
        await atomicWrite(cardsPath, JSON.stringify(next));
        cardState = next;
        writeJson(res, 200, { ok: true, cards: buildCards(snapshot.summary.days, cardState) });
      });
      cardWrite = operation.catch(() => {});
      try { await operation; }
      catch { writeJson(res, 500, { ok: false, error: "卡册保存失败，请重试" }); }
    },
  });

  registerRoute({
    kind: "exact",
    path: "/api/usage-stats/cards/model-family",
    handler: async (req, res, peer) => {
      const rejection = rejectStatus(req, peer);
      if (rejection !== undefined) return rejectResponse(res, rejection);
      if (req.method !== "POST") return writeJson(res, 405, { ok: false, error: "method-not-allowed" });
      if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers?.["content-type"] || ""))) {
        return writeJson(res, 415, { ok: false, error: "json-required" });
      }
      let input;
      try {
        const chunks = [];
        let byteLength = 0;
        for await (const chunk of req) {
          const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          byteLength += bytes.length;
          if (byteLength > 4096) return writeJson(res, 413, { ok: false, error: "body-too-large" });
          chunks.push(bytes);
        }
        input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!input || typeof input.model !== "string" ||
            !(input.family === null || typeof input.family === "string") ||
            !Number.isSafeInteger(input.revision) || input.revision < 0) throw new Error();
      } catch {
        return writeJson(res, 400, { ok: false, error: "invalid-request" });
      }
      const operation = cardWrite.then(async () => {
        await Promise.all([startupReady, cardsReady]);
        if (cardStateError) return writeJson(res, 503, { ok: false, error: cardStateError });
        if (recoveryConflict) return writeJson(res, 409, { ok: false, error: "recovery-conflict" });
        const snapshot = published;
        if (!snapshot) return writeJson(res, 409, { ok: false, error: "snapshot-pending" });
        const current = buildCards(snapshot.summary.days, cardState);
        if (input.revision !== current.revision) {
          return writeJson(res, 409, { ok: false, error: "stale-revision", cards: current });
        }
        const changed = setModelFamily(snapshot.summary.days, cardState, input.model, input.family);
        if (!changed.ok) {
          const status = changed.error === "unknown-model" ? 404 : 400;
          return writeJson(res, status, { ok: false, error: changed.error, cards: current });
        }
        if (changed.unchanged) return writeJson(res, 200, { ok: true, cards: current });
        await atomicWrite(cardsPath, JSON.stringify(changed.state));
        cardState = changed.state;
        writeJson(res, 200, { ok: true, cards: buildCards(snapshot.summary.days, cardState) });
      });
      cardWrite = operation.catch(() => {});
      try { await operation; }
      catch { writeJson(res, 500, { ok: false, error: "模型归属保存失败，请重试" }); }
    },
  });

  // 文件名来自构建白名单，URL 不参与文件路径拼接。
  for (const [name, mime] of Object.entries(CARD_ASSETS)) {
    const assetUrl = new URL("../assets/cards/" + name, import.meta.url);
    registerRoute({
      kind: "exact",
      path: "/api/usage-stats/card-assets/" + name,
      handler: async (req, res, peer) => {
        const rejection = rejectStatus(req, peer);
        if (rejection !== undefined) return rejectResponse(res, rejection);
        if (req.method && req.method !== "GET" && req.method !== "HEAD") return writeJson(res, 405, { ok: false });
        try {
          const bytes = await readFile(assetUrl);
          res.writeHead(200, { "Content-Type": mime, "Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff" });
          res.end(req.method === "HEAD" ? undefined : bytes);
        } catch { writeJson(res, 404, { ok: false, error: "asset-unavailable" }); }
      },
    });
  }

  registerRoute({
    kind: "exact",
    path: "/api/usage-stats/version",
    handler: async (req, res, peer) => {
      const rejection = rejectStatus(req, peer);
      if (rejection !== undefined) return rejectResponse(res, rejection);
      const force = new URL(req.url, "http://x").searchParams.get("refresh") === "1";
      let payload;
      try {
        payload = await versionPayload(force);
      } catch (e) {
        payload = { ok: false, current: "", error: String((e && e.message) || e) };
      }
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(payload));
    },
  });

  registerRoute({
    kind: "exact",
    path: "/api/usage-stats",
    handler: async (req, res, peer) => {
      const rejection = rejectStatus(req, peer);
      if (rejection !== undefined) return rejectResponse(res, rejection);
      await startupReady;
      const url = new URL(req.url, "http://x");
      const refresh = url.searchParams.get("refresh") === "1";
      // 过期判定同时看「快照发布时间」与「最近一次扫描尝试完成时间」：超时/失败不发布新快照，
      // 但也不能让每个轮询请求都重新起一轮扫描（否则强制刷新会无限重扫、客户端一直等待）。
      // 强制 refresh=1 仍然立即重扫；60s 后自动重扫的旧行为不变。
      const freshAt = Math.max(published?.generatedAt || 0, lastScanFinishedAt);
      const age = freshAt ? Date.now() - freshAt : Number.POSITIVE_INFINITY;
      if (refresh || age > CACHE_TTL) ensureScan(); // 无快照失败也遵守冷却；force 仍可立即重试
      const current = published;
      if (!current) {
        if (startupError && !progress.running) {
          writeJson(res, 500, { ok: false, schemaVersion: CACHE_SCHEMA, error: startupError, generatedAt: Date.now() });
          return;
        }
        // 首次安装 / 快照丢失：立刻告诉前端「还在扫，扫到哪了」，由前端轮询取结果
        writeJson(res, 200, {
          ok: false,
          pending: true,
          schemaVersion: CACHE_SCHEMA,
          progress: { done: progress.done, total: progress.total },
        });
        return;
      }
      // 有快照就立刻返回（SWR）；refreshing 让「刷新」按钮知道后台还在跑。
      // partial/scan 反映最近一次扫描尝试；warnings 是「已发布快照 + 本次尝试」的并集，
      // 超时/失败不会把旧快照里的 legacy 披露冲掉（此时总量仍含 legacy 残差）。
      await cardsReady;
      const payload = { ...current.summary, generation: current.generation, refreshing: progress.running,
        cards: { ...buildCards(current.summary.days, cardState), error: cardStateError } };
      if (lastAttempt) {
        payload.partial = lastAttempt.partial;
        payload.warnings = mergeWarnings(current.summary.warnings, lastAttempt.warnings);
        if (lastAttempt.scan !== undefined) payload.scan = lastAttempt.scan;
      }
      if (recoveryConflict) { payload.partial = true; payload.warnings = mergeWarnings(payload.warnings, lastAttempt.warnings); }
      writeJson(res, current.summary.ok ? 200 : 500, payload);
    },
  });

  const registerSnapshotQuery = (path, read, { requireModel = false } = {}) => {
    registerRoute({
      kind: "exact",
      path,
      handler: async (req, res, peer) => {
        const rejection = rejectStatus(req, peer);
        if (rejection !== undefined) return rejectResponse(res, rejection);
        if (req.method && req.method !== "GET") return writeJson(res, 405, { ok: false, error: "method-not-allowed" });
        await startupReady;
        const params = new URL(req.url, "http://x").searchParams;
        const current = published;
        if (!current || params.get("generation") !== current.generation) {
          return writeJson(res, 409, { ok: false, stale: true });
        }
        const model = requireModel ? params.get("model") : null;
        const from = params.get("from");
        const to = params.get("to");
        const invalid = (error) => writeJson(res, 400, { ok: false, error });
        if (requireModel && !model?.trim()) return invalid("model 必须是非空字符串");
        if (!DATE_KEY_RE.test(from)) return invalid("from 必须是 YYYY-MM-DD");
        if (!DATE_KEY_RE.test(to)) return invalid("to 必须是 YYYY-MM-DD");
        if (from > to) return invalid("from 不能晚于 to");
        const result = await read(current, { model, from, to, query: params.get("q") || "" }, params);
        if (result.error) return invalid(result.error);
        writeJson(res, 200, { ok: true, generation: current.generation, ...result });
      },
    });
  };

  const withTitles = async (page) => {
    const titles = await readSessionTitles(dshHome(), page.sessions.map((row) => row.id)).catch(() => ({}));
    return { ...page, titles };
  };

  registerSnapshotQuery("/api/usage-stats/detail", (current, window) => ({
    model: window.model, from: window.from, to: window.to,
    projects: distributionProjects(current.sessions, current.legacy, window),
  }), { requireModel: true });

  registerSnapshotQuery("/api/usage-stats/detail/sessions", (current, window, params) => {
    const projectKey = params.get("project");
    if (!projectKey) return { error: "project 不能为空" };
    return withTitles(sessionPage(current.sessions, { ...window, projectKey, offset: params.get("offset") }));
  }, { requireModel: true });

  registerSnapshotQuery("/api/usage-stats/insights", (current, window, params) => {
    switch (params.get("view")) {
      case "projects":
        return { projects: distributionProjects(current.sessions, current.legacy, window) };
      case "models": {
        const projectKey = params.get("project");
        if (!projectKey) return { error: "project 不能为空" };
        return { models: projectModels(current.sessions, current.legacy, { ...window, projectKey }) };
      }
      case "sessions":
        return withTitles(rankedSessions(current.sessions, { ...window, offset: params.get("offset") }));
      default:
        return { error: "view 必须是 projects、models 或 sessions" };
    }
  });
}
