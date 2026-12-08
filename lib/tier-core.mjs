// 模型卡册：自适应等级门槛 adaptive-v1（纯函数，无 I/O）。
// 规格：docs/superpowers/specs/2026-12-01-adaptive-tier-and-album-design.md
//   B = 全部模型「有用量的日子」单日总量中位数（个人基准）
//   d = 该家族单日用量 ≥ 1% B 的天数（活跃天数）
//   e = 该家族累计用量 ÷ B（等效天数）
// d、e 同时达标才有资格升到该级；每个家族从 N 起步，用户手动一次升一级，只升不降。

export const ALGORITHM = "adaptive-v1";
export const TIER_CODES = ["N", "R", "SR", "SSR", "UR"];
export const THRESHOLDS = [
  { code: "N", days: 1, equiv: 0 },
  { code: "R", days: 7, equiv: 5 },
  { code: "SR", days: 15, equiv: 15 },
  { code: "SSR", days: 40, equiv: 50 },
  { code: "UR", days: 90, equiv: 150 },
];
export const ACTIVE_DAY_FLOOR = 0.01;
// 已完成正式卡面的家族；其余显示待制作卡背并暂不可升级
export const ARTWORK_FAMILIES = new Set(["deepseek", "claude", "gpt"]);
const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER;

function positiveCount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(MAX_SAFE_COUNT, parsed) : 0;
}

function addMetric(left, right) {
  return Math.min(MAX_SAFE_COUNT, left + right);
}

const FAMILY_RULES = [
  ["deepseek", /deepseek/i, "DeepSeek"],
  ["glm", /glm|zhipu|chatglm/i, "GLM"],
  ["kimi", /kimi|moonshot/i, "Kimi"],
  ["qwen", /qwen|qwq/i, "Qwen"],
  ["gpt", /(^|[^a-z])(gpt|o[1-9](-|$)|chatgpt)/i, "GPT"],
  ["claude", /claude|(^|[^a-z])(?:opus|sonnet|haiku)(?=$|[^a-z])/i, "Claude"],
  ["gemini", /gemini/i, "Gemini"],
  ["ernie", /ernie|wenxin/i, "ERNIE"],
  ["hunyuan", /hunyuan|(^|[^a-z])hy\d/i, "Hunyuan"],
  ["step", /(^|[^a-z])step/i, "Step"],
];

// 模型 ID → 家族。去掉「[特价]」之类的方括号标注、「供应商/」前缀与「:」后缀后匹配；
// 未知家族取首个字母段（小写）。
export function familyOf(model) {
  const raw = String(model || "");
  const cleaned = raw
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/^.*\//, "")
    .replace(/:.*$/, "")
    .trim();
  for (const [key, re, label] of FAMILY_RULES) {
    if (re.test(cleaned)) return { key, label };
  }
  for (const [key, re, label] of FAMILY_RULES) {
    if (re.test(raw)) return { key, label };
  }
  const m = cleaned.match(/[a-z]+/i);
  const key = m ? m[0].toLowerCase().slice(0, 40) : "unknown";
  return { key, label: m ? m[0] : "Unknown" };
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// days: summary.days（[{ date, total, byModel: [{ model, total }] }]）
export function familyMetrics(days) {
  const list = Array.isArray(days) ? days : [];
  const base = median(list.map((d) => positiveCount(d && d.total)).filter((value) => value > 0));
  const families = new Map();
  for (const day of list) {
    if (!day || !Array.isArray(day.byModel)) continue;
    const perFamily = new Map();
    for (const m of day.byModel) {
      const total = positiveCount(m && m.total);
      if (total <= 0) continue;
      const fam = familyOf(m.model);
      let f = families.get(fam.key);
      if (!f) {
        f = { key: fam.key, label: fam.label, total: 0, activeDays: 0, models: new Set() };
        families.set(fam.key, f);
      }
      f.total = addMetric(f.total, total);
      f.models.add(String(m.model));
      perFamily.set(fam.key, addMetric(perFamily.get(fam.key) || 0, total));
    }
    for (const [key, total] of perFamily) {
      if (base > 0 && total >= base * ACTIVE_DAY_FLOOR) families.get(key).activeDays += 1;
    }
  }
  const out = [...families.values()].map((f) => ({
    key: f.key,
    label: f.label,
    total: f.total,
    activeDays: f.activeDays,
    equivDays: base > 0 ? f.total / base : 0,
    models: [...f.models].sort(),
  }));
  out.sort((a, b) => b.total - a.total);
  return { base, families: out };
}

export function tierIndex(code) {
  const i = TIER_CODES.indexOf(code);
  return i < 0 ? 0 : i;
}

export function meets(metrics, index) {
  const t = THRESHOLDS[index];
  if (!t || !metrics) return false;
  return metrics.activeDays >= t.days && metrics.equivDays >= t.equiv;
}

// 当前数据下有资格到达的最高等级（仅用于展示「可升到」，不写状态）
export function eligibleIndex(metrics) {
  let i = 0;
  while (i + 1 < THRESHOLDS.length && meets(metrics, i + 1)) i += 1;
  return i;
}

// 手动升级校验：只允许 current+1，且条件满足
export function checkUpgrade(currentCode, targetCode, metrics) {
  const cur = tierIndex(currentCode);
  const target = TIER_CODES.indexOf(targetCode);
  if (target < 0) return { ok: false, reason: "unknown-tier" };
  if (target <= cur) return { ok: false, reason: "already" };
  if (target !== cur + 1) return { ok: false, reason: "skip" };
  if (!meets(metrics, target)) return { ok: false, reason: "not-eligible" };
  return { ok: true };
}

export function emptyCardState() {
  return { algorithm: ALGORITHM, revision: 0, families: Object.create(null) };
}

// 读盘结果的防御性规整：未知字段丢弃，等级码非法回退 N
export function normalizeCardState(raw) {
  const state = emptyCardState();
  if (!raw || typeof raw !== "object" || !raw.families || typeof raw.families !== "object") return state;
  state.revision = Number.isSafeInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0;
  for (const [key, v] of Object.entries(raw.families)) {
    if (!v || typeof v !== "object" || !/^[a-z0-9_-]{1,40}$/.test(key)) continue;
    const tier = TIER_CODES.includes(v.tier) ? v.tier : "N";
    const history = Array.isArray(v.history)
      ? v.history
          .filter((h) => h && TIER_CODES.includes(h.tier) && Number.isFinite(Number(h.at)))
          .map((h) => ({ tier: h.tier, at: Number(h.at) }))
      : [];
    state.families[key] = { tier, history };
  }
  return state;
}

// 兼容两代旧归类：逐规则同时匹配 raw/cleaned，以及别名扩充前的 cleaned 优先。
function previousFamilyKeys(model) {
  const raw = String(model || "");
  const cleaned = raw
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/^.*\//, "")
    .replace(/:.*$/, "")
    .trim();
  let legacyKey, modelKey;
  for (const [key, re] of FAMILY_RULES) {
    const previousRe = key === "claude" ? /claude/i : re;
    if (!legacyKey && (previousRe.test(cleaned) || previousRe.test(raw))) legacyKey = key;
    if (!modelKey && previousRe.test(cleaned)) modelKey = key;
  }
  const match = cleaned.match(/[a-z]+/i);
  const fallback = match ? match[0].toLowerCase().slice(0, 40) : "unknown";
  return [legacyKey || fallback, modelKey || legacyKey || fallback];
}

// 模型重新归类时，把旧家族已经手动获得的最高等级带到新家族，避免历史进度因命名规则变化而降回 N。
// 原家族记录保留；只有当前数据里出现发生过重分类的模型，才应用这份兼容映射。
export function preserveReclassifiedCardTiers(days, rawState) {
  const state = normalizeCardState(rawState);
  const families = familyMetrics(days).families;
  for (const family of families) {
    const previousKeys = new Set(family.models
      .flatMap(previousFamilyKeys)
      .filter((key) => key !== family.key && Object.hasOwn(state.families, key)));
    if (previousKeys.size === 0) continue;

    const current = state.families[family.key] || null;
    const sources = [...previousKeys].map((key) => state.families[key]);
    const records = current ? [current, ...sources] : sources;
    const highest = Math.max(...records.map((record) => tierIndex(record.tier)));
    const history = [...new Map(records.flatMap((record) => record.history)
      .map((entry) => [`${entry.tier}:${entry.at}`, entry])).values()]
      .sort((a, b) => a.at - b.at);
    state.families[family.key] = { tier: TIER_CODES[highest], history };
  }
  return state;
}

// 卡册视图：家族指标 + 已升等级 + 下一级进度
export function buildCards(days, state) {
  const { base, families } = familyMetrics(days);
  const s = preserveReclassifiedCardTiers(days, state);
  const cards = families.map((f) => {
    const saved = Object.hasOwn(s.families, f.key) ? s.families[f.key] : null;
    const tier = saved ? saved.tier : "N";
    const cur = tierIndex(tier);
    const next = cur + 1 < THRESHOLDS.length ? THRESHOLDS[cur + 1] : null;
    return {
      ...f,
      tier,
      artwork: ARTWORK_FAMILIES.has(f.key),
      eligible: TIER_CODES[eligibleIndex(f)],
      next: next
        ? { tier: next.code, days: next.days, equiv: next.equiv, ready: meets(f, cur + 1) }
        : null,
    };
  });
  return { algorithm: ALGORITHM, revision: s.revision || 0, base, thresholds: THRESHOLDS, cards };
}
