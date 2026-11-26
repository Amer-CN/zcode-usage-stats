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

function compareRows(a, b) {
  if (a.total !== b.total) return b.total - a.total; // 总量降序
  return compareText(a.label, b.label) || compareText(a.key, b.key); // 确定性兜底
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

  rows.sort(compareRows);
  return rows;
}
