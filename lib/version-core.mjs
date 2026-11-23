// 版本比较与更新判定（纯函数，无 IO）
// 宿主侧 /api/usage-stats/version 与 tests/version-core.cjs 共用这份口径。
//
// 约定：
//   · 仓库只打 tag（v0.1.2 / v0.1.3 / v0.1.4 …），npm 发布不是更新来源；
//   · 只把「稳定版」当作可更新目标，预发布 tag（-rc.1 之类）不外发；
//   · 拿不到/解析失败一律当作「不知道」，绝不猜。

export const VERSION_TTL_MS = 6 * 60 * 60 * 1000; // 查到了：6 小时后再查
export const VERSION_RETRY_MS = 30 * 60 * 1000; // 没查到：30 分钟后再试

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseVersion(value) {
  if (typeof value !== "string") return null;
  const m = SEMVER_RE.exec(value.trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split(".") : [],
  };
}

function comparePre(a, b) {
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1; // 无预发布 > 有预发布
  if (b.length === 0) return -1;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) {
      const d = Number(x) - Number(y);
      if (d !== 0) return d < 0 ? -1 : 1;
      continue;
    }
    if (xn) return -1;
    if (yn) return 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

// 无法比较时返回 0（调用方不需要区分「相等」和「不知道」）
export function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  if (x.major !== y.major) return x.major < y.major ? -1 : 1;
  if (x.minor !== y.minor) return x.minor < y.minor ? -1 : 1;
  if (x.patch !== y.patch) return x.patch < y.patch ? -1 : 1;
  return comparePre(x.pre, y.pre);
}

// tags: ["v0.1.2", ...] 或 [{ name: "v0.1.4" }, ...]；返回不带 v 的最高稳定版
export function pickLatest(names, options) {
  const includePre = Boolean(options && options.includePre);
  let best = null;
  for (const raw of Array.isArray(names) ? names : []) {
    const name = typeof raw === "string" ? raw : raw && raw.name;
    const parsed = parseVersion(name);
    if (!parsed) continue;
    if (parsed.pre.length > 0 && !includePre) continue;
    const clean = name.trim().replace(/^v/, "");
    if (!best || compareVersions(clean, best) > 0) best = clean;
  }
  return best;
}

// GitHub 未登录 API 是每 IP 每小时 60 次，共享出口/公司网很容易打满；
// tags.atom 是同一份公开信息、不收配额，作为兜底来源。
export function pickLatestFromAtom(xml) {
  const names = [...String(xml || "").matchAll(/<title>([^<]*)<\/title>/g)]
    .map((match) => match[1].trim())
    .filter((name) => /^v?\d+\.\d+\.\d+/.test(name));
  return pickLatest(names);
}

export function isFresh(checkedAt, now, ttl = VERSION_TTL_MS) {
  return Number.isFinite(checkedAt) && checkedAt > 0 && now - checkedAt < ttl;
}

export function updateAvailable(current, latest) {
  if (!parseVersion(current) || !parseVersion(latest)) return false;
  return compareVersions(latest, current) > 0;
}

// 给用户的「让 AI 去更新」的一句话：装法因机器而异，所以不写死路径，让 AI 自己找
export function updatePrompt(latest, repo = "Amer-CN/zcode-usage-stats") {
  const version = String(latest || "").trim().replace(/^v/, "");
  if (!version) return "";
  return `我的 DSH 里装了 zcode-usage-stats 插件，帮我把它更新到 v${version}（仓库 https://github.com/${repo}）`;
}
