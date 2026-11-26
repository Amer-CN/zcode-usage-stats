// 会话用量归组的纯函数（无 IO、不依赖宿主）：宿主账本、/api 明细与测试共用同一份口径。
//
// 约定：
//   · 日期键一律是本地 YYYY-MM-DD 字符串；from / to 都是闭区间，直接按字符串比较，
//     不构造 Date、不引入时区；
//   · 模型身份就是 u[date] 里的精确键，不做大小写折叠，也不把 other 当特例；
//   · 项目身份是会话记录里原始的 cwd：显示始终用原始值，归一化 key 只用来分组；
//   · 缺 cwd / cwd 非字符串 / 纯空白 cwd 的用量绝不丢弃，统一进「工作目录不可用」保留组。
//
// 保留键 UNAVAILABLE_PROJECT_KEY 以 NUL 开头：NUL 不可能出现在真实文件系统路径里，
// 因此它永远不会和任何归一化后的路径相等。

export const UNAVAILABLE_PROJECT_KEY = "\u0000unavailable";
export const UNAVAILABLE_PROJECT_LABEL = "工作目录不可用";

// 迁移残差专用保留键：只有聚合缓存、没有会话归属的历史量。和 UNAVAILABLE 一样用 NUL
// 前缀，真实路径归一化后永远不可能撞上；明细表把它当成一个显式的「仅历史汇总」行返回，
// 但不提供任何会话行（legacy 没有会话身份，绝不编造）。
export const LEGACY_PROJECT_KEY = "\u0000legacy";
export const LEGACY_PROJECT_LABEL = "归属不可用（仅历史汇总）";

// 明细会话分页固定 50 条/页（宿主路由与纯函数共用同一个常量）。
export const SESSION_PAGE_SIZE = 50;

function emptyUsage() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
}

// 状态文件里的计数可能来自旧版本/手工编辑：只认数字与数字字符串，其余按 0。
function toCount(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function inWindow(dateKey, from, to) {
  if (typeof dateKey !== "string" || dateKey === "") return false;
  if (typeof from === "string" && from !== "" && dateKey < from) return false;
  if (typeof to === "string" && to !== "" && dateKey > to) return false;
  return true;
}

function normalizeWin32Key(cwd) {
  // 与 path.win32 一致的识别口径：/ 与 \ 都是分隔符，盘符大小写不敏感。
  // 不解析 "." / ".."：记录里的 cwd 已是实际工作目录，宁可分成两行也不错误合并。
  let value = cwd.replace(/\//g, "\\");
  // UNC（\\server\share）的前导双分隔符有意义，折叠后要补回来；纯分隔符不算 UNC。
  const unc = /^\\\\[^\\]/.test(value);
  value = value.replace(/\\{2,}/g, "\\");
  if (unc) value = "\\" + value;
  // 盘根（C:\、C:\\、C:/）保留分隔符，与盘相对路径 C: 区分；两者不是同一条路径。
  if (/^[A-Za-z]:\\+$/.test(value)) return value[0].toLowerCase() + ":\\";
  value = value.replace(/\\+$/, "");
  if (value === "") value = unc ? "\\\\" : "\\";
  return value.toLowerCase();
}

function normalizePosixKey(cwd) {
  let value = cwd.replace(/\/{2,}/g, "/");
  value = value.replace(/\/+$/, "");
  return value === "" ? "/" : value;
}

// 归一化项目身份键；无法构成身份时返回 null（调用方归入不可用组）。
// 不同路径的 key 永不相等：Windows 只折叠大小写，POSIX 保留大小写。
export function normalizeProjectKey(cwd, platform = process.platform) {
  if (typeof cwd !== "string" || cwd.trim() === "") return null;
  return platform === "win32" ? normalizeWin32Key(cwd) : normalizePosixKey(cwd);
}

// 项目行显示的文件夹名：取原始记录路径的最后一段（大小写保持原样）；盘根用盘符本身。
function folderLabel(cwd, platform) {
  if (platform === "win32") {
    const value = cwd.replace(/\//g, "\\").replace(/\\+$/, "");
    if (/^[A-Za-z]:$/.test(value)) return value;
    const parts = value.split("\\").filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : value || "\\";
  }
  const value = cwd.replace(/\/+$/, "");
  if (value === "") return "/";
  const parts = value.split("/").filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : "/";
}

// 精确模型、闭区间四个桶之和。session 形状不合法一律回零，绝不抛异常。
// from / to 缺失（或空串）时该侧视为不设限，方便「全部时间」的调用方复用。
export function usageForWindow(session, model, from, to) {
  const result = emptyUsage();
  if (!session || typeof session !== "object") return result;
  if (typeof model !== "string") return result;
  const byDate = session.u;
  if (!byDate || typeof byDate !== "object") return result;

  for (const date of Object.keys(byDate)) {
    if (!inWindow(date, from, to)) continue;
    const byModel = byDate[date];
    if (!byModel || typeof byModel !== "object") continue;
    const buckets = byModel[model];
    if (!Array.isArray(buckets)) continue;
    result.input += toCount(buckets[0]);
    result.output += toCount(buckets[1]);
    result.cacheRead += toCount(buckets[2]);
    result.cacheWrite += toCount(buckets[3]);
  }
  result.total = result.input + result.output + result.cacheRead + result.cacheWrite;
  return result;
}

function rankNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

function compareDesc(a, b) {
  return a === b ? 0 : a > b ? -1 : 1;
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// 同一会话 id 可能对应多个文件（迁移残留/移动/复制）：只选一份作为贡献来源。
// 排序：格式版本降序 → 文件大小降序 → mtime 降序 → path 升序（确定性兜底）。
// 返回命中的原候选对象；不修改入参。
export function selectCanonicalSource(candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const ranked = candidates.slice().sort((a, b) => {
    const left = a && typeof a === "object" ? a : {};
    const right = b && typeof b === "object" ? b : {};
    return compareDesc(rankNumber(left.ver), rankNumber(right.ver))
      || compareDesc(rankNumber(left.size), rankNumber(right.size))
      || compareDesc(rankNumber(left.mtimeMs), rankNumber(right.mtimeMs))
      || compareText(String(left.path ?? ""), String(right.path ?? ""));
  });
  return ranked[0];
}

// ---------- v4 保留账本（稳定会话身份 + v3 迁移）----------
// 状态文件 schema：宿主与测试共用同一个常量，避免两处各写一个 4 而漂移。
export const STATE_SCHEMA = 4;

// 稳定键前缀命名空间：id 与路径不可能撞键（首段就不同）。
const ID_PREFIX = "id:";
const PATH_PREFIX = "path:";
// v3 公开缓存的 schema；只有这种缓存才能当迁移残差的对照基准。
// 导出给宿主复用（Task 3 提升 CACHE_SCHEMA 时这个常量必须保持 3，避免两处各写一份而漂移）。
export const CACHE_SCHEMA_V3 = 3;

function numberOr(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function addUsageInto(map, u) {
  for (const [date, models] of Object.entries(u && typeof u === "object" ? u : {})) {
    let byModel = map.get(date);
    if (!byModel) {
      byModel = new Map();
      map.set(date, byModel);
    }
    for (const [model, arr] of Object.entries(models && typeof models === "object" ? models : {})) {
      const current = byModel.get(model) || [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) current[i] += toCount(Array.isArray(arr) ? arr[i] : 0);
      byModel.set(model, current);
    }
  }
}

// 回退身份用的源路径键：反斜杠统一成正斜杠、折叠重复分隔符、去掉尾部分隔符。
// 结果与平台无关（Windows 与 POSIX 共用同一套规则），大小写保持原样。
// 前缀 "path:" 让回退键永远不会和 "id:" + 会话 id 撞键。
export function sourceFallbackKey(path) {
  if (typeof path !== "string" || path === "") return null;
  let value = path.replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  value = value.replace(/\/+$/, "");
  return PATH_PREFIX + (value === "" ? "/" : value);
}

// 稳定会话键：header id 是非空字符串就用它，否则退到源路径键（并记录这条限制）。
export function sessionKeyFor(id, sourcePath) {
  if (typeof id === "string" && id !== "") return ID_PREFIX + id;
  return sourceFallbackKey(sourcePath);
}

// 账本里一条会话贡献：解析态的字段 + 来源信息；缺字段补 null/0/空对象，绝不抛异常。
// label 目前恒为 null（真实会话头没有可靠的标题字段），显示端回退到稳定 id。
export function createSessionRecord(parsed, sourcePath, sourceRev, label = null) {
  const source = parsed && typeof parsed === "object" ? parsed : {};
  return {
    id: typeof source.id === "string" && source.id ? source.id : null,
    cwd: typeof source.cwd === "string" && source.cwd ? source.cwd : null,
    label: typeof label === "string" && label ? label : null,
    created: numberOr(source.created, 0),
    last: numberOr(source.last, 0),
    ver: numberOr(source.ver, 0),
    m: numberOr(source.m, 0),
    t: source.t && typeof source.t === "object" ? source.t : {},
    u: source.u && typeof source.u === "object" ? source.u : {},
    h: source.h && typeof source.h === "object" ? source.h : {},
    sourcePath: typeof sourcePath === "string" && sourcePath ? sourcePath : null,
    sourceRev: typeof sourceRev === "string" && sourceRev ? sourceRev : null,
  };
}

// 归属不可用的历史量：u 的桶顺序与扫描器一致 [input, output, cacheRead, cacheWrite]。
export function emptyLegacy() {
  return { u: {}, t: {}, messageCount: 0, sessionCount: 0 };
}

// 只读 legacy 的「精确模型 + 闭区间」用量：和账本共用 usageForWindow 的同一套实现，
// 避免两处各写一份求和逻辑而漂移。legacy 形状不合法时回零。
export function legacyUsageForWindow(legacy, model, from, to) {
  const source = legacy && typeof legacy === "object" ? legacy : null;
  return usageForWindow(source ? { u: source.u } : null, model, from, to);
}

// schema-3 旧公开缓存 → 只有汇总的 legacy 账本（启动时的 legacy-only 快照用）。
// 老版本升级用户的首屏不必等迁移扫描：旧缓存里所有已知量都进 legacy，会话明细为空，
// 归属显示为「仅历史汇总」。只累计正数；结构不认识/字段类型错误一律跳过，绝不抛异常。
// 注意：只认 v3 公开缓存（其它版本字段语义不同，宁可不留也不编造历史）。
export function legacyFromCache(cacheV3) {
  const legacy = emptyLegacy();
  if (!cacheV3 || typeof cacheV3 !== "object") return legacy;
  if (cacheV3.ok !== true || Number(cacheV3.schemaVersion) !== CACHE_SCHEMA_V3) return legacy;

  for (const day of Array.isArray(cacheV3.days) ? cacheV3.days : []) {
    if (!day || typeof day !== "object") continue;
    const date = typeof day.date === "string" && day.date ? day.date : null;
    if (!date) continue;
    for (const row of Array.isArray(day.byModel) ? day.byModel : []) {
      if (!row || typeof row !== "object") continue;
      const model = typeof row.model === "string" && row.model ? row.model : null;
      if (!model) continue;
      const buckets = [
        Math.max(0, toCount(row.input)),
        Math.max(0, toCount(row.output)),
        Math.max(0, toCount(row.cacheRead)),
        Math.max(0, toCount(row.cacheWrite)),
      ];
      if (buckets[0] + buckets[1] + buckets[2] + buckets[3] === 0) continue;
      const byModel = legacy.u[date] || (legacy.u[date] = {});
      const current = byModel[model] || [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) current[i] += buckets[i];
      byModel[model] = current;
    }
    const turns = Math.max(0, toCount(day.turns));
    if (turns > 0) legacy.t[date] = (legacy.t[date] || 0) + turns;
  }
  legacy.messageCount = Math.max(0, toCount(cacheV3.messageCount));
  legacy.sessionCount = Math.max(0, toCount(cacheV3.sessionCount));
  return legacy;
}

// 迁移残差：旧缓存里有、迁移后账本解释不了的正差，才算 legacy。
// 逐日期/模型逐桶相减并 clamp 到 0（账本更大就说明没有残差，而不是负数），
// 计数同理。紧约束：账本 + legacy 必须正好等于旧缓存，同一笔钱不得记两次。
function legacyResidual(cacheV3, sessions) {
  const legacy = emptyLegacy();
  if (!cacheV3 || typeof cacheV3 !== "object") return legacy;
  // 只认 v3 公开缓存：别的版本字段语义不同，宁可不留残差也不编造历史
  if (cacheV3.ok !== true || Number(cacheV3.schemaVersion) !== CACHE_SCHEMA_V3) return legacy;

  const usage = new Map(); // date -> Map(model -> [4])
  const turns = new Map(); // date -> n
  let messageCount = 0;
  let sessionCount = 0;
  for (const record of Object.values(sessions && typeof sessions === "object" ? sessions : {})) {
    if (!record || typeof record !== "object") continue;
    sessionCount += 1;
    messageCount += toCount(record.m);
    addUsageInto(usage, record.u);
    for (const [date, n] of Object.entries(record.t && typeof record.t === "object" ? record.t : {})) {
      turns.set(date, (turns.get(date) || 0) + toCount(n));
    }
  }

  legacy.messageCount = Math.max(0, toCount(cacheV3.messageCount) - messageCount);
  legacy.sessionCount = Math.max(0, toCount(cacheV3.sessionCount) - sessionCount);

  for (const day of Array.isArray(cacheV3.days) ? cacheV3.days : []) {
    if (!day || typeof day !== "object") continue;
    const date = typeof day.date === "string" && day.date ? day.date : null;
    if (!date) continue;
    const ledgerByModel = usage.get(date);
    for (const row of Array.isArray(day.byModel) ? day.byModel : []) {
      if (!row || typeof row !== "object") continue;
      const model = typeof row.model === "string" && row.model ? row.model : null;
      if (!model) continue;
      const cached = [toCount(row.input), toCount(row.output), toCount(row.cacheRead), toCount(row.cacheWrite)];
      const ledger = (ledgerByModel && ledgerByModel.get(model)) || [];
      const residual = cached.map((value, index) => Math.max(0, value - toCount(ledger[index])));
      if (residual[0] + residual[1] + residual[2] + residual[3] === 0) continue;
      const byModel = legacy.u[date] || (legacy.u[date] = {});
      byModel[model] = residual;
    }
    const residualTurns = Math.max(0, toCount(day.turns) - (turns.get(date) || 0));
    if (residualTurns > 0) legacy.t[date] = residualTurns;
  }
  return legacy;
}

// 纯函数：schema-3 的按文件状态 + 旧公开缓存 + 本轮成功解析到的源 → schema-4 账本。
//   · liveSessions 契约：{ path, rev, size, mtimeMs, parsed }。身份（id/cwd/label）只从 parsed
//     的 header 字段读，不接受任何平铺字段（宿主只生产这一种形状）；
//   · 可读行映射到 header 稳定 id；同 id 多份源按 canonical 排名取一份，绝不把同一次会话的
//     两份日志相加；
//   · 旧行路径已消失、但同一会话被移动/改名到新路径时，无 id 的旧行用 header createdAt 折叠
//     回 live 的那一份（只有唯一候选才折）；带 header id 的旧行直接按 id 关联，同样只算一份；
//   · 只有旧状态数字、没有 live 对应的行，按记录里的 header id 记账（没有 id 才用
//     "path:<归一化路径>" 回退身份），cwd 一律 null（诚实表示归属不可用），不做任何猜测；
//   · legacy 只放旧缓存里账本解释不了的正差（见 legacyResidual）。
export function migrateV3State({ stateV3, cacheV3, liveSessions } = {}) {
  const oldFiles = stateV3 && typeof stateV3 === "object" && stateV3.files && typeof stateV3.files === "object"
    ? stateV3.files
    : {};
  const liveByPath = new Map();
  for (const live of Array.isArray(liveSessions) ? liveSessions : []) {
    if (!live || typeof live !== "object") continue;
    if (typeof live.path !== "string" || live.path === "") continue;
    if (!liveByPath.has(live.path)) liveByPath.set(live.path, live);
  }

  const groups = new Map(); // key -> { candidates: [] }
  const addCandidate = (key, candidate) => {
    if (!key) return;
    let group = groups.get(key);
    if (!group) {
      group = { candidates: [] };
      groups.set(key, group);
    }
    group.candidates.push(candidate);
  };

  // 先把可读行整理出来：下面「按 createdAt 折叠移动过的旧行」要用它们的解析结果
  const parsedLive = [];
  for (const [path, live] of liveByPath) {
    const parsed = live.parsed && typeof live.parsed === "object"
      ? live.parsed
      : (oldFiles[path] && typeof oldFiles[path] === "object" ? oldFiles[path] : null);
    parsedLive.push({ path, live, parsed });
  }

  // 移动/改名：旧状态里的那条路径已经不在了，但磁盘上有一份同一个会话（同一个 createdAt）。
  // 只有「旧行没有 header id、createdAt 是有限正数、且恰好一个未被路径关联的 live 会话拥有
  // 同一个 createdAt」时才折叠：贡献以 live 的解析结果为准，不把旧行再加一遍；零个/多个候选
  // 都不猜。带 id 的旧行不靠时间猜，直接按 id 关联（见下面的缺源行处理）。
  const unmatchedLive = parsedLive.filter((entry) => !Object.prototype.hasOwnProperty.call(oldFiles, entry.path));
  const foldedPaths = new Set();
  for (const path of Object.keys(oldFiles)) {
    if (liveByPath.has(path)) continue;
    const row = oldFiles[path];
    if (row && typeof row.id === "string" && row.id) continue;
    const created = numberOr(row && row.created, 0);
    if (!(created > 0)) continue;
    const matches = unmatchedLive.filter((entry) => entry.parsed && numberOr(entry.parsed.created, 0) === created);
    if (matches.length === 1) foldedPaths.add(path);
  }

  // 缺源行：旧状态里有、磁盘上已经找不到的文件（已经折进 live 的不再单独记一份）。
  // Task-1 时代的状态行可能已经带 header id/cwd：按 id 收敛，cwd 不用（归属不可用）。
  for (const path of Object.keys(oldFiles)) {
    if (liveByPath.has(path)) continue;
    if (foldedPaths.has(path)) continue;
    const row = oldFiles[path];
    const rowId = row && typeof row.id === "string" && row.id ? row.id : null;
    addCandidate(sessionKeyFor(rowId, path), {
      path,
      ver: numberOr(row && row.ver, 0),
      size: 0,
      mtimeMs: 0,
      rev: row && row.rev,
      parsed: row && typeof row === "object" ? row : null,
      live: null,
    });
  }

  // 可读行：身份来自 parsed 的 header id，否则退到路径键
  for (const { path, live, parsed } of parsedLive) {
    addCandidate(sessionKeyFor(parsed && parsed.id, path), {
      path,
      ver: numberOr(parsed && parsed.ver, 0),
      size: numberOr(live.size, 0),
      mtimeMs: numberOr(live.mtimeMs, 0),
      rev: live.rev,
      parsed,
      live,
    });
  }

  const sessions = {};
  const sources = {};
  for (const [key, group] of groups) {
    // 同 id 多份源：ver 降序 → size 降序 → mtime 降序 → path 升序，只取一份贡献
    const canonical = selectCanonicalSource(group.candidates);
    if (canonical && canonical.parsed) {
      const record = createSessionRecord(canonical.parsed, canonical.path, canonical.rev);
      // 缺源行：cwd 一律 null（归属不可用）；可读行保留解析出来的 cwd
      if (!canonical.live) record.cwd = null;
      sessions[key] = record;
    }
    for (const candidate of group.candidates) {
      // 只索引「本轮真的读到了」的源：读失败的不记 rev，下一轮会重读
      if (!candidate.live || !candidate.live.parsed) continue;
      if (typeof candidate.rev !== "string" || candidate.rev === "") continue;
      sources[candidate.path] = { rev: candidate.rev, sessionKey: key };
    }
  }

  return { schema: STATE_SCHEMA, sources, sessions, legacy: legacyResidual(cacheV3, sessions) };
}

// 纯函数：只删「本次没发现的源」索引；sessions / legacy 原样保留（源消失不等于贡献消失）。
// 返回新对象，不修改入参。discoveredPaths 可以是数组或 Set。
export function pruneMissingSources(state, discoveredPaths) {
  const discovered = discoveredPaths instanceof Set
    ? discoveredPaths
    : new Set(Array.isArray(discoveredPaths) ? discoveredPaths : []);
  const current = state && typeof state === "object" && state.sources && typeof state.sources === "object"
    ? state.sources
    : {};
  const sources = {};
  for (const [path, value] of Object.entries(current)) {
    if (discovered.has(path)) sources[path] = value;
  }
  return {
    schema: STATE_SCHEMA,
    sources,
    sessions: state && typeof state === "object" && state.sessions && typeof state.sessions === "object"
      ? state.sessions
      : {},
    legacy: state && typeof state === "object" && state.legacy && typeof state.legacy === "object"
      ? state.legacy
      : emptyLegacy(),
  };
}

// 从已发布快照恢复 v4 账本：state 缺失/损坏时，快照是唯一的保留数据来源。
//   · key 优先用行自带 key（新快照）；旧快照按稳定 id 派生 sessionKeyFor(id, null)；
//     两者都没有（id-less 旧行）时用确定性的 "snapshot:<序号>"，避免所有 null 键互相覆盖；
//   · 快照不记录源路径：sourcePath/sourceRev 一律 null（保留但不可从日志重读，诚实不猜）；
//   · legacy 残差原样随账本恢复；结构畸形一律补零/空对象，绝不抛异常。
// 注意：调用方只能对「带明细行」的快照使用；legacy-only 快照不能当账本（会重复计旧缓存量）。
export function stateFromSnapshot(snapshot) {
  const source = snapshot && typeof snapshot === "object" ? snapshot : {};
  const rows = Array.isArray(source.sessions) ? source.sessions : [];
  const sessions = {};
  rows.forEach((row, index) => {
    if (!row || typeof row !== "object") return;
    const id = typeof row.id === "string" && row.id ? row.id : null;
    let key = typeof row.key === "string" && row.key ? row.key : null;
    if (!key) key = sessionKeyFor(id, null);
    if (!key) key = `snapshot:${index}`;
    sessions[key] = {
      id,
      cwd: typeof row.cwd === "string" && row.cwd ? row.cwd : null,
      label: typeof row.label === "string" && row.label ? row.label : null,
      created: numberOr(row.created, 0),
      last: numberOr(row.last, 0),
      ver: numberOr(row.ver, 0),
      m: numberOr(row.m, 0),
      t: row.t && typeof row.t === "object" ? row.t : {},
      u: row.u && typeof row.u === "object" ? row.u : {},
      h: row.h && typeof row.h === "object" ? row.h : {},
      sourcePath: null,
      sourceRev: null,
    };
  });
  const legacySource = source.legacy && typeof source.legacy === "object" ? source.legacy : null;
  const legacy = legacySource
    ? {
      u: legacySource.u && typeof legacySource.u === "object" ? { ...legacySource.u } : {},
      t: legacySource.t && typeof legacySource.t === "object" ? { ...legacySource.t } : {},
      messageCount: numberOr(legacySource.messageCount, 0),
      sessionCount: numberOr(legacySource.sessionCount, 0),
    }
    : emptyLegacy();
  return { schema: STATE_SCHEMA, sources: {}, sessions, legacy };
}

function compareRows(a, b) {
  if (a.total !== b.total) return b.total - a.total; // 总量降序
  return compareText(a.label, b.label) || compareText(a.key, b.key); // 确定性兜底
}

// 项目行排序（宿主把 legacy 行并进来后也要用同一套顺序，避免两处排序口径漂移）。
// 总量降序 → label 升序 → key 升序；返回新数组，不修改入参。
export function sortProjectRows(rows) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  list.sort(compareRows);
  return list;
}

// 按归一化 cwd 分组，只统计「精确模型 + 闭区间日期」的贡献，query 过滤 label/完整路径。
// 只有在该窗口内对该模型有正贡献的会话才计入 sessionCount；纯空白 cwd 归一化不出 key，
// 也归入不可用组而不是被丢掉。同组显示用的 cwd/label 取输入顺序里第一份有贡献的记录
// （账本顺序稳定，显示值始终是记录里的原始路径）。
export function projectRows(sessions, model, from, to, query = "") {
  const platform = process.platform;
  const groups = new Map();

  for (const session of Array.isArray(sessions) ? sessions : []) {
    if (!session || typeof session !== "object") continue;
    const usage = usageForWindow(session, model, from, to);
    if (!(usage.total > 0)) continue;
    const key = normalizeProjectKey(session.cwd, platform);
    const groupKey = key === null ? UNAVAILABLE_PROJECT_KEY : key;
    let row = groups.get(groupKey);
    if (!row) {
      row = key === null
        ? { key: groupKey, label: UNAVAILABLE_PROJECT_LABEL, cwd: null }
        : { key: groupKey, label: folderLabel(session.cwd, platform), cwd: session.cwd };
      row.total = 0;
      row.input = 0;
      row.output = 0;
      row.cacheRead = 0;
      row.cacheWrite = 0;
      row.sessionCount = 0;
      groups.set(groupKey, row);
    }
    row.input += usage.input;
    row.output += usage.output;
    row.cacheRead += usage.cacheRead;
    row.cacheWrite += usage.cacheWrite;
    row.sessionCount += 1;
  }

  let rows = [...groups.values()];
  for (const row of rows) {
    row.total = row.input + row.output + row.cacheRead + row.cacheWrite;
  }

  const needle = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (needle) {
    rows = rows.filter((row) => row.label.toLowerCase().includes(needle)
      || (typeof row.cwd === "string" && row.cwd.toLowerCase().includes(needle)));
  }

  rows = sortProjectRows(rows);
  return rows;
}

// 明细会话分页：项目行点开后的会话列表（纯函数，宿主路由与测试共用）。
//   · 只保留「精确模型 + 闭区间日期」里有正贡献的会话；四个桶与 total 同一口径；
//   · projectKey 必须是归一化后的项目键（cwd 缺失/非字符串 → UNAVAILABLE_PROJECT_KEY）；
//     legacy 保留键没有会话身份，永远回空页；
//   · q 大小写不敏感，匹配 label、稳定 id、完整 cwd 三个字段；
//   · 排序：total 降序 → (label || id) 升序 → id 升序（同位分时结果确定）；
//   · offset 按非负整数截断（非法值按 0），limit 默认 50；后续是否还有页由 nextOffset 表达。
export function sessionPage(sessions, options = {}) {
  const emptyPage = () => ({ sessions: [], nextOffset: null });
  const settings = options && typeof options === "object" ? options : {};
  const { model, from, to } = settings;
  const projectKey = settings.projectKey;
  const query = settings.query;
  const limitValue = Number(settings.limit);
  const limit = Number.isFinite(limitValue) && limitValue > 0 ? Math.floor(limitValue) : SESSION_PAGE_SIZE;

  // 项目身份是必填的：非字符串无法构成归属，legacy 保留键没有会话行。
  if (typeof projectKey !== "string" || projectKey === LEGACY_PROJECT_KEY) return emptyPage();

  const needle = typeof query === "string" ? query.trim().toLowerCase() : "";
  const rows = [];
  for (const session of Array.isArray(sessions) ? sessions : []) {
    if (!session || typeof session !== "object") continue;
    const usage = usageForWindow(session, model, from, to);
    if (!(usage.total > 0)) continue;
    const key = normalizeProjectKey(session.cwd);
    const groupKey = key === null ? UNAVAILABLE_PROJECT_KEY : key;
    if (groupKey !== projectKey) continue;
    const id = typeof session.id === "string" && session.id ? session.id : null;
    const label = typeof session.label === "string" && session.label ? session.label : null;
    if (needle) {
      const haystack = [label, id, session.cwd]
        .filter((value) => typeof value === "string" && value !== "")
        .join("\n")
        .toLowerCase();
      if (!haystack.includes(needle)) continue;
    }
    rows.push({
      id,
      label,
      last: Number.isFinite(Number(session.last)) ? Number(session.last) : 0,
      total: usage.total,
      input: usage.input,
      output: usage.output,
      cacheRead: usage.cacheRead,
      cacheWrite: usage.cacheWrite,
      projectKey: groupKey,
    });
  }

  rows.sort((a, b) => (b.total - a.total)
    || compareText(a.label || a.id || "", b.label || b.id || "")
    || compareText(a.id || "", b.id || ""));

  const rawOffset = Number(settings.offset);
  const start = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;
  const page = rows.slice(start, start + limit);
  const nextOffset = start + limit < rows.length ? start + limit : null;
  return { sessions: page, nextOffset };
}
