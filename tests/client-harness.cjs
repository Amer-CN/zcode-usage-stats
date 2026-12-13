/* UI 行为测试用的「假 React」渲染器 + 确定性 fixtures。
 *
 * 为什么不用真 React：面板没装 react-dom，测试也不想引入运行时依赖。
 * 这里只实现这个客户端真正用到的 hook 子集（useState / useMemo / useCallback /
 * useRef / useEffect），但语义按 React 来：
 *   · deps 数组按元素比较，相等就不重跑（否则 effect 里发请求会无限循环）
 *   · useCallback 的返回值在 deps 不变时保持同一个函数（客户端用 [load] 做 effect 依赖）
 *   · effect 的 cleanup 在 deps 变化 / 卸载前执行
 *
 * 与 tests/harness.cjs 的分工：
 *   harness.cjs   = 出整页预览 HTML，给几何断言/对比度/验收脚本用（默认视图，几何输出不能动）
 *   client-harness.cjs = 可交互的渲染器，记录 fetch、编程响应、按 aria-label/可见文字点击、
 *                        按 onChange 输入，给「下钻流程」这类行为测试用
 *
 * 每次 createHarness() 都是全新的 vm 沙箱和全新的 fixtures，测试之间零共享状态。
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");

// 产物必须与源码同步：先跑 assemble，再读 build/client.new.js
let ASSEMBLED = false;
function assembleOnce() {
  if (ASSEMBLED) return;
  execFileSync(process.execPath, [path.join(ROOT, "build", "assemble.cjs")], { stdio: "pipe" });
  ASSEMBLED = true;
}

// ── 确定性 fixtures ─────────────────────────────────────────
// 8 个模型 → 环形图必然折成「前 5 + 其他 3 个模型」；3 天固定日期 → 不用依赖「今天」。
const ALPHA = "c:\\work\\alpha\\app";
const BETA = "c:\\work\\beta\\app";
const LEGACY_APP = "c:\\work\\legacy-app";
const UNAVAILABLE = "\u0000unavailable";
const LEGACY = "\u0000legacy";
const LEGACY_LABEL = "归属不可用（仅历史汇总）";
const UNAVAILABLE_LABEL = "工作目录不可用";
const SESSION_TITLES = {
  "sess-2": "重构明细接口：稳定会话标题",
  "sess-f49": "第二页会话标题",
};

function buildFixtures() {
  const models = ["model-a", "model-b", "model-c", "model-d", "model-e", "model-f", "model-g", "model-h"];
  const colors = ["#C62828", "#C77800", "#2F7D4F", "#1D5FD0", "#6D4AC4", "#0E7C86", "#C62828", "#C77800"];
  const dates = ["2026-11-20", "2026-11-21", "2026-11-22"];
  // 每天都有全部 8 个模型（任意窗口都能看到 8 条 → 折叠行稳定存在），用量随天递增
  const days = dates.map((date, di) => {
    const byModel = models.map((model, mi) => {
      const total = (models.length - mi) * 100 * (di + 1);
      const input = Math.round(total * 0.2);
      const output = Math.round(total * 0.1);
      const cacheRead = Math.round(total * 0.6);
      const cacheWrite = total - input - output - cacheRead;
      return { model, color: colors[mi], input, output, cacheRead, cacheWrite, total };
    });
    return { date, total: byModel.reduce((a, b) => a + b.total, 0), turns: 3, byModel };
  });
  const agg = new Map();
  for (const day of days) {
    for (const entry of day.byModel) {
      const row = agg.get(entry.model) || { model: entry.model, color: entry.color, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
      row.input += entry.input; row.output += entry.output; row.cacheRead += entry.cacheRead;
      row.cacheWrite += entry.cacheWrite; row.total += entry.total;
      agg.set(entry.model, row);
    }
  }
  const totals = [...agg.values()].sort((a, b) => b.total - a.total);
  const grandTotal = totals.reduce((a, b) => a + b.total, 0);
  const peakDay = days.reduce((mx, d) => Math.max(mx, d.total), 0);
  const top = totals[0];
  const summary = {
    ok: true,
    generation: "gen-1",
    generatedAt: Date.UTC(2026, 10, 22, 9, 0),
    sessionCount: 12,
    messageCount: 345,
    dayCount: days.length,
    currentStreak: 2,
    summary: {
      totalTokens: grandTotal,
      peakDayTokens: peakDay,
      longestSessionMs: 5400000,
      currentStreak: 2,
      longestStreak: 5,
    },
    grandTotal,
    topModel: top ? { name: top.model, color: top.color, tokens: top.total, percent: 100 } : null,
    totals,
    days,
    warnings: [],
  };
  // 项目行：同名不同路径（app × 2）、不可用工作目录、仅历史汇总
  const projects = [
    { key: ALPHA, label: "app", cwd: "C:\\work\\alpha\\app", total: 5000, input: 1000, output: 500, cacheRead: 3000, cacheWrite: 500, sessionCount: 3 },
    { key: BETA, label: "app", cwd: "C:\\work\\beta\\app", total: 3000, input: 600, output: 300, cacheRead: 1900, cacheWrite: 200, sessionCount: 1 },
    { key: LEGACY_APP, label: "legacy-app", cwd: "C:\\work\\legacy-app", total: 1200, input: 240, output: 120, cacheRead: 720, cacheWrite: 120, sessionCount: 2 },
    { key: UNAVAILABLE, label: UNAVAILABLE_LABEL, cwd: null, total: 800, input: 160, output: 80, cacheRead: 480, cacheWrite: 80, sessionCount: 2 },
    { key: LEGACY, label: LEGACY_LABEL, cwd: null, total: 400, input: 80, output: 40, cacheRead: 240, cacheWrite: 40, sessionCount: null, legacy: true },
  ];
  const filler = (i) => ({ id: "sess-f" + String(i + 1).padStart(2, "0"), label: null, last: 0, total: 100 - i, input: 100 - i, output: 0, cacheRead: 0, cacheWrite: 0 });
  // alpha：第一页 50 条（sess-2 2400 / sess-1 460 打头），第二页 1 条 → nextOffset: 50
  const alpha = [
    { id: "sess-2", label: "重构明细接口", last: Date.UTC(2026, 10, 22, 6, 30), total: 2400, input: 400, output: 200, cacheRead: 1600, cacheWrite: 200 },
    { id: "sess-1", label: null, last: Date.UTC(2026, 10, 21, 22, 5), total: 460, input: 100, output: 20, cacheRead: 300, cacheWrite: 40 },
    ...Array.from({ length: 49 }, (_, i) => filler(i)),
  ];
  const beta = [
    { id: "sess-b1", label: "beta 会话", last: Date.UTC(2026, 10, 20, 3, 15), total: 3000, input: 600, output: 300, cacheRead: 1900, cacheWrite: 200 },
  ];
  const unavailable = [
    { id: "sess-u1", label: null, last: 0, total: 500, input: 100, output: 100, cacheRead: 250, cacheWrite: 50 },
    { id: "sess-u2", label: "无目录会话", last: Date.UTC(2026, 10, 20, 1, 0), total: 300, input: 60, output: 40, cacheRead: 180, cacheWrite: 20 },
  ];
  const sessions = {};
  sessions[ALPHA] = alpha;
  sessions[BETA] = beta;
  sessions[LEGACY_APP] = [{ id: "sess-l1", label: "旧项目会话", last: 0, total: 1200, input: 240, output: 120, cacheRead: 720, cacheWrite: 120 }];
  sessions[UNAVAILABLE] = unavailable;
  sessions[LEGACY] = []; // 归属不可用：没有会话身份，服务器回空页
  return { models, dates, summary, projects, sessions, keys: { ALPHA, BETA, LEGACY_APP, UNAVAILABLE, LEGACY } };
}

const VERSION_INFO = {
  ok: true,
  current: "0.2.0",
  latest: "0.2.0",
  updateAvailable: false,
  checkedAt: Date.UTC(2026, 10, 22, 9, 0),
  repo: "Amer-CN/zcode-usage-stats",
  url: "https://github.com/Amer-CN/zcode-usage-stats",
  prompt: "",
};

// ── 假 React ─────────────────────────────────────────────────
const FRAG = Symbol("Fragment");
const VOID = new Set(["br", "img", "input", "hr", "meta", "link"]);
const ATTR = {
  className: "class", viewBox: "viewBox", preserveAspectRatio: "preserveAspectRatio",
  strokeWidth: "stroke-width", strokeLinecap: "stroke-linecap", strokeLinejoin: "stroke-linejoin",
  strokeDasharray: "stroke-dasharray", strokeDashoffset: "stroke-dashoffset",
  textAnchor: "text-anchor", fillOpacity: "fill-opacity", strokeOpacity: "stroke-opacity",
  tabIndex: "tabindex", htmlFor: "for",
};

function depsChanged(a, b) {
  if (a === undefined || b === undefined) return true;
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return true;
  return false;
}

class Renderer {
  constructor({ panelWidth }) {
    this.panelWidth = panelWidth;
    this.stores = new Map();
    this.activeStores = new Set();
    this.current = null;
    this.pending = [];
    this.pendingLayout = [];
    this.dirty = false;
    this.unmounted = false;
    this.postUnmountStateUpdates = 0;
    this.react = this.makeReact();
  }

  makeReact() {
    const self = this;
    return {
      createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
      Fragment: FRAG,
      useState(init) {
        const inst = self.current, i = inst.idx++;
        const slots = inst.store.slots;
        if (slots.length <= i) slots[i] = { value: typeof init === "function" ? init() : init };
        const slot = slots[i];
        const set = (next) => {
          if (self.unmounted) {
            self.postUnmountStateUpdates++;
            return;
          }
          const value = typeof next === "function" ? next(slot.value) : next;
          if (Object.is(value, slot.value)) return;
          slot.value = value;
          self.dirty = true;
        };
        return [slot.value, set];
      },
      useMemo(fn, deps) {
        const inst = self.current, i = inst.idx++;
        const slots = inst.store.slots;
        const slot = slots[i];
        if (!slot) {
          slots[i] = { deps: deps === undefined ? undefined : deps.slice(), value: fn() };
          return slots[i].value;
        }
        if (deps === undefined || depsChanged(slot.deps, deps)) {
          slot.deps = deps === undefined ? undefined : deps.slice();
          slot.value = fn();
        }
        return slot.value;
      },
      useCallback(fn, deps) {
        const inst = self.current, i = inst.idx++;
        const slots = inst.store.slots;
        const slot = slots[i];
        if (!slot) {
          slots[i] = { deps: deps === undefined ? undefined : deps.slice(), value: fn };
          return slots[i].value;
        }
        // React 语义：deps 不变时返回同一个函数（客户端用 [load] 当 effect 依赖）
        if (deps === undefined || depsChanged(slot.deps, deps)) {
          slot.deps = deps === undefined ? undefined : deps.slice();
          slot.value = fn;
        }
        return slot.value;
      },
      useRef(init) {
        const inst = self.current, i = inst.idx++;
        const slots = inst.store.slots;
        if (!slots[i]) slots[i] = { ref: { current: init === undefined ? null : init } };
        return slots[i].ref;
      },
      useEffect(fn, deps) {
        const inst = self.current, i = inst.idx++;
        self.pending.push({ store: inst.store, idx: i, fn, deps });
      },
      useLayoutEffect(fn, deps) {
        const inst = self.current, i = inst.idx++;
        self.pendingLayout.push({ store: inst.store, idx: i, fn, deps });
      },
    };
  }

  storeAt(key) {
    let store = this.stores.get(key);
    if (!store) { store = { slots: [], effects: [] }; this.stores.set(key, store); }
    return store;
  }

  renderNode(node, at) {
    if (node === null || node === undefined || node === false || node === true) return null;
    if (Array.isArray(node)) {
      const out = [];
      node.forEach((child, i) => {
        const r = this.renderNode(child, at + "/" + i);
        if (Array.isArray(r)) out.push(...r);
        else if (r !== null && r !== undefined) out.push(r);
      });
      return out;
    }
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (typeof node.type === "function") {
      const key = at + "#" + (node.type.displayName || node.type.name || "anonymous");
      const store = this.storeAt(key);
      this.activeStores.add(key);
      const prev = this.current;
      this.current = { store, idx: 0 };
      let rendered;
      try {
        rendered = node.type({ ...node.props, children: node.children });
      } finally {
        this.current = prev;
      }
      return this.renderNode(rendered, at + "!");
    }
    if (node.type === FRAG) return this.renderNode(node.children, at);
    const props = { ...node.props };
    const children = [];
    const flat = node.children.flat(Infinity);
    flat.forEach((child, i) => {
      const r = this.renderNode(child, at + "/" + i);
      if (r === null || r === undefined) return;
      if (Array.isArray(r)) children.push(...r);
      else children.push(r);
    });
    // 量宽度：客户端用 useRef + getBoundingClientRect 实测容器宽，这里给一个固定宽
    const ref = props.ref;
    if (ref && typeof ref === "object" && ref.current === null) {
      const renderer = this;
      ref.current = {
        className: props.className || "",
        focus() { renderer.focusedClassName = props.className || ""; },
        querySelectorAll() { return []; },
        getBoundingClientRect: () => ({ width: this.panelWidth, height: 300 }),
        scrollLeft: 0,
        scrollWidth: 0,
      };
    }
    delete props.ref;
    return { host: node.type, props, children };
  }

  unmount() {
    if (this.unmounted) return;
    this.unmounted = true;
    this.pending = [];
    for (const store of this.stores.values()) {
      for (const slot of store.effects) {
        if (slot && slot.mounted && typeof slot.cleanup === "function") {
          try { slot.cleanup(); } catch { /* 清理失败不影响测试推进 */ }
        }
      }
    }
    this.stores.clear();
    this.activeStores.clear();
    this.root = null;
    this.nodeList = [];
  }

  cleanupUnmounted() {
    for (const [key, store] of this.stores) {
      if (this.activeStores.has(key)) continue;
      for (const slot of store.effects) {
        if (slot && slot.mounted && typeof slot.cleanup === "function") {
          try { slot.cleanup(); } catch { /* 清理失败不影响测试推进 */ }
        }
      }
      this.stores.delete(key);
    }
  }

  build(View) {
    this.pending = [];
    this.pendingLayout = [];
    this.activeStores = new Set();
    const tree = this.renderNode(this.react.createElement(View, {}), "root");
    this.cleanupUnmounted();
    this.root = tree;
    this.nodeList = [];
    this.collect(tree, this.nodeList);
    return tree;
  }

  collect(node, out) {
    if (node === null || node === undefined) return;
    if (typeof node === "string") return;
    if (Array.isArray(node)) { node.forEach((n) => this.collect(n, out)); return; }
    out.push(node);
    node.children.forEach((c) => this.collect(c, out));
  }

  commitEffects() {
    this.commitEffectList(this.pending);
    this.pending = [];
  }

  commitLayoutEffects() {
    this.commitEffectList(this.pendingLayout);
    this.pendingLayout = [];
  }

  commitEffectList(list) {
    for (const item of list) {
      const store = item.store;
      const slot = store.effects[item.idx] || (store.effects[item.idx] = { deps: undefined, cleanup: null, mounted: false });
      const deps = item.deps === undefined ? undefined : item.deps.slice();
      if (slot.mounted && item.deps !== undefined && !depsChanged(slot.deps, deps)) continue;
      if (typeof slot.cleanup === "function") {
        try { slot.cleanup(); } catch { /* 清理失败不影响测试推进 */ }
      }
      slot.deps = deps;
      slot.mounted = true;
      const cleanup = item.fn();
      slot.cleanup = typeof cleanup === "function" ? cleanup : null;
    }
  }

  textOf(node) {
    if (node === null || node === undefined || node === false) return "";
    if (typeof node === "string") return node;
    if (Array.isArray(node)) return node.map((n) => this.textOf(n)).join("");
    if (node.host) return node.children.map((c) => this.textOf(c)).join("");
    return "";
  }

  serialize(node) {
    if (node === null || node === undefined) return "";
    if (typeof node === "string") return node.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    if (Array.isArray(node)) return node.map((n) => this.serialize(n)).join("");
    const attrs = [];
    for (const [key, value] of Object.entries(node.props || {})) {
      if (key === "children" || key === "key") continue;
      if (typeof value === "function") continue;
      if (value === null || value === undefined || value === false) continue;
      if (key === "style" && typeof value === "object") {
        attrs.push("style=\"" + Object.entries(value).map(([k, v]) => k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase()) + ":" + v).join(";") + "\"");
        continue;
      }
      const name = ATTR[key] || (key.indexOf("-") >= 0 ? key : key.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase()));
      attrs.push(name + "=\"" + String(value === true ? "" : value).replace(/"/g, "&quot;") + "\"");
    }
    const children = node.children.map((c) => this.serialize(c)).join("");
    return "<" + node.host + (attrs.length ? " " + attrs.join(" ") : "") + ">" + (VOID.has(node.host) ? "" : children) + (VOID.has(node.host) ? "" : "</" + node.host + ">");
  }
}

// ── 测试 harness ─────────────────────────────────────────────
function clone(value) { return JSON.parse(JSON.stringify(value)); }

class MemoryStorage {
  constructor() {
    this.values = new Map();
  }
  get length() { return this.values.size; }
  key(index) { return [...this.values.keys()][index] ?? null; }
  getItem(key) {
    key = String(key);
    return this.values.has(key) ? this.values.get(key) : null;
  }
  setItem(key, value) { this.values.set(String(key), String(value)); }
  removeItem(key) { this.values.delete(String(key)); }
  clear() { this.values.clear(); }
}

function createHarness(options = {}) {
  const fixtures = buildFixtures();
  const state = { generation: "gen-1" };
  const fetches = [];
  const copiedText = [];
  const scheduledTimers = [];
  const pollTimers = [];
  let clock = 0;
  let inflight = 0;
  let customResponder = null;
  let selectedText = "";
  let renderer = null;
  let respond = null;
  let View = null;
  const storage = new MemoryStorage();
  if (options.storageError) {
    const fail = () => {
      throw options.storageError instanceof Error ? options.storageError : new Error(String(options.storageError));
    };
    storage.getItem = fail;
    storage.setItem = fail;
    storage.removeItem = fail;
    storage.clear = fail;
  }

  const self = {
    fixtures,
    data: fixtures,
    state,
    fetches,
    copiedText,
    scheduledTimers,
    pollTimers,
    storage,
    get inflight() { return inflight; },
    panelWidth: options.panelWidth || 844,
  };

  function parseFetch(raw) {
    const q = raw.indexOf("?");
    const path = q >= 0 ? raw.slice(0, q) : raw;
    const params = new Map();
    if (q >= 0) {
      for (const part of raw.slice(q + 1).split("&")) {
        if (!part) continue;
        const eq = part.indexOf("=");
        const key = eq >= 0 ? part.slice(0, eq) : part;
        const value = eq >= 0 ? part.slice(eq + 1) : "";
        try { params.set(decodeURIComponent(key), decodeURIComponent(value)); }
        catch { params.set(key, value); }
      }
    }
    return { url: raw, path, params };
  }

  function summaryBody(generation) {
    const body = clone(fixtures.summary);
    if (typeof generation === "string" && generation) body.generation = generation;
    return body;
  }

  function projectsBody(req, generation) {
    const gen = generation || req.params.get("generation") || state.generation;
    const needle = String(req.params.get("q") || "").trim().toLowerCase();
    const rows = fixtures.projects.filter((row) => {
      if (!needle) return true;
      return (String(row.label) + "\n" + String(row.cwd || "")).toLowerCase().indexOf(needle) >= 0;
    });
    return {
      ok: true,
      generation: gen,
      model: req.params.get("model") || "",
      from: req.params.get("from") || "",
      to: req.params.get("to") || "",
      projects: rows.map((row) => ({ ...row })),
    };
  }

  function sessionsBody(req, generation) {
    const gen = generation || req.params.get("generation") || state.generation;
    const key = req.params.get("project") || "";
    const needle = String(req.params.get("q") || "").trim().toLowerCase();
    const offset = Math.max(0, Number(req.params.get("offset") || 0) || 0);
    const all = (fixtures.sessions[key] || [])
      .filter((row) => {
        if (!needle) return true;
        return (String(row.label || "") + "\n" + String(row.id || "")).toLowerCase().indexOf(needle) >= 0;
      })
      .slice()
      .sort((a, b) => (b.total - a.total) || String(a.id).localeCompare(String(b.id)));
    const page = all.slice(offset, offset + 50);
    const nextOffset = offset + 50 < all.length ? offset + 50 : null;
    const titles = {};
    for (const row of page) {
      if (SESSION_TITLES[row.id]) titles[row.id] = SESSION_TITLES[row.id];
    }
    return {
      ok: true,
      generation: gen,
      sessions: page.map((row) => ({ ...row, projectKey: key })),
      nextOffset,
      titles,
    };
  }

  function defaultResponder(req) {
    if (req.path === "/api/usage-stats/version") return { status: 200, body: clone(VERSION_INFO) };
    if (req.path === "/api/usage-stats") return { status: 200, body: summaryBody(state.generation) };
    if (req.path === "/api/usage-stats/detail") return { status: 200, body: projectsBody(req) };
    if (req.path === "/api/usage-stats/detail/sessions") return { status: 200, body: sessionsBody(req) };
    if (req.path === "/api/usage-stats/insights") {
      const generation = req.params.get("generation");
      const view = req.params.get("view");
      if (view === "projects") return { status: 200, body: projectsBody(req) };
      const query = (req.params.get("q") || "").toLowerCase();
      if (view === "models") {
        const models = fixtures.models.filter((id) => id.includes(query)).map((id, index) => ({
          key: id, label: id, total: 950 - index * 100, sessionCount: 1,
          input: 700 - index * 100, output: 250, cacheRead: 0, cacheWrite: 0,
        }));
        return { status: 200, body: { ok: true, generation, models } };
      }
      if (view === "sessions") {
        const ranked = fixtures.projects.flatMap((project) => fixtures.sessions[project.key].map((row) => ({
          ...row, key: "id:" + row.id, projectKey: project.key, cwd: project.cwd,
        }))).filter((row) => [row.id, row.label, row.cwd].join("\n").toLowerCase().includes(query))
          .sort((a, b) => b.total - a.total || a.id.localeCompare(b.id));
        const offset = Number(req.params.get("offset")) || 0;
        const sessions = ranked.slice(offset, offset + 5);
        const titles = Object.fromEntries(sessions.filter((s) => SESSION_TITLES[s.id]).map((s) => [s.id, SESSION_TITLES[s.id]]));
        return { status: 200, body: { ok: true, generation, sessions, titles, nextOffset: offset + 5 < ranked.length ? offset + 5 : null } };
      }
    }
    return { status: 404, body: { ok: false, error: "unknown path " + req.path } };
  }

  respond = (req) => defaultResponder(req);

  function fetchImpl(url, fetchOptions) {
    const req = parseFetch(String(url));
    req.options = fetchOptions || {};
    fetches.push(req);
    inflight++;
    return Promise.resolve()
      .then(() => respond(req))
      .then((out) => {
        const res = out || { status: 500, body: { ok: false, error: "no response" } };
        req.status = res.status;
        inflight--;
        return {
          ok: res.status >= 200 && res.status < 300,
          status: res.status,
          json: async () => res.body,
        };
      }, (err) => {
        inflight--;
        throw err;
      });
  }

  // 载入客户端产物（每次独立 vm 沙箱：版本缓存等模块级状态互不影响）
  assembleOnce();
  const src = fs.readFileSync(path.join(ROOT, "build", "client.new.js"), "utf8");
  let cap = null;
  const sandbox = {
    window: {
      __ModuleLoader__: { load: (def) => { cap = def; } },
      innerWidth: 1400, innerHeight: 900,
      addEventListener() {}, removeEventListener() {},
    },
    document: {
      createElement: () => ({
        dataset: {}, style: {}, value: "", remove() {}, setAttribute() {},
        select() { selectedText = this.value; },
      }),
      execCommand: (command) => {
        if (command !== "copy" || options.copyFallbackResult === false) return false;
        copiedText.push(selectedText);
        return true;
      },
      head: { appendChild() {} },
      body: { appendChild() {}, removeChild() {} },
    },
    fetch: fetchImpl,
    AbortController,
    URLSearchParams,
    localStorage: storage,
    setTimeout: (fn, ms) => {
      // 轮询使用虚拟时钟：测试无需真等 1200ms，也不会在断言旧快照时偷偷推进到新一代。
      if (ms === 1200) {
        const timer = { id: pollTimers.length + 1, ms, fn, due: clock + ms, cancelled: false };
        pollTimers.push(timer);
        scheduledTimers.push(timer);
        return timer.id;
      }
      const id = setTimeout(fn, ms);
      scheduledTimers.push({ id, ms });
      return id;
    },
    clearTimeout: (id) => {
      const timer = pollTimers.find((item) => item.id === id);
      if (timer) { timer.cancelled = true; return; }
      clearTimeout(id);
    },
    requestAnimationFrame: (fn) => fn(),
    ResizeObserver: class { constructor(cb) { this.cb = cb; } observe() { this.cb(); } disconnect() {} },
    navigator: {
      clipboard: options.clipboardAvailable === false ? undefined : {
        writeText: async (text) => {
          if (typeof options.clipboardWriteText === "function") {
            await options.clipboardWriteText(text);
            copiedText.push(text);
            return;
          }
          if (options.clipboardError) {
            throw options.clipboardError instanceof Error ? options.clipboardError : new Error(String(options.clipboardError));
          }
          copiedText.push(text);
        },
      },
    },
    console,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);

  renderer = new Renderer({ panelWidth: self.panelWidth });
  const mod = cap.factory((name) => {
    if (name === "react") return renderer.react;
    throw new Error("unknown module " + name);
  });
  mod.apply({
    effect: () => {},
    slots: {
      inject: (name, cb) => cb(),
      register: (spec, component) => { if (spec && spec.name === "main") View = component; },
    },
  });
  if (!View) throw new Error("客户端没有注册 main 槽位");

  async function settle() {
    // 客户端的请求链全是「已 resolve 的 promise → await → setState」，微任务在一个
    // timer tick 内排干；给几轮保险，让链式 await（409 → 重载 summary → 重试）也落定。
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 0));
      if (inflight === 0 && !renderer.dirty) return;
    }
  }

  async function flush(maxPasses = 40) {
    if (renderer.unmounted) {
      await settle();
      return self;
    }
    for (let pass = 0; pass < maxPasses; pass++) {
      renderer.dirty = false;
      renderer.build(View);
      renderer.commitLayoutEffects();
      if (typeof options.onLayoutCommit === "function") await options.onLayoutCommit(self);
      renderer.commitEffects();
      await settle();
      if (!renderer.dirty) return self;
    }
    renderer.build(View);
    return self;
  }

  function resolveClickable(target) {
    const nodes = renderer.nodeList;
    const byAria = nodes.find((n) => n.props["aria-label"] === target);
    if (byAria) return byAria;
    const clickable = nodes.filter((n) => typeof n.props.onClick === "function");
    const exact = clickable.filter((n) => renderer.textOf(n) === target);
    if (exact.length) return exact[exact.length - 1];
    const partial = clickable.filter((n) => renderer.textOf(n).indexOf(target) >= 0);
    if (partial.length) {
      partial.sort((a, b) => renderer.textOf(a).length - renderer.textOf(b).length);
      return partial[0];
    }
    return null;
  }

  function resolveEventTarget(target, eventName) {
    const anchor = resolveClickable(target);
    if (!anchor) return null;
    if (typeof anchor.props[eventName] === "function") return anchor;
    return renderer.nodeList.find((node) =>
      typeof node.props[eventName] === "function" && self.findIn(node, (child) => child === anchor)) || null;
  }

  Object.assign(self, {
    renderer,
    text() { return renderer.textOf(renderer.root); },
    html() { return renderer.serialize(renderer.root); },
    htmlOf(node) { return renderer.serialize(node); },
    textOf(node) { return renderer.textOf(node); },
    find(pred) { return renderer.nodeList.find(pred) || null; },
    findAll(pred) { return renderer.nodeList.filter(pred); },
    findIn(root, pred) {
      const nodes = [];
      const walk = (node) => {
        if (!node || typeof node === "string" || Array.isArray(node)) {
          if (Array.isArray(node)) node.forEach(walk);
          return;
        }
        nodes.push(node);
        (node.children || []).forEach(walk);
      };
      walk(root);
      return nodes.find((node) => node !== root && pred(node)) || null;
    },
    hasClass(node, cls) { return node && String(node.props.className || "").split(/\s+/).indexOf(cls) >= 0; },
    nodesOfClass(cls) { return renderer.nodeList.filter((n) => self.hasClass(n, cls)); },
    findByClass(cls) { return self.nodesOfClass(cls)[0] || null; },
    findByAria(label) { return renderer.nodeList.find((n) => n.props["aria-label"] === label) || null; },
    findByText(text) {
      const nodes = renderer.nodeList;
      const exact = nodes.filter((n) => renderer.textOf(n) === text);
      if (exact.length) return exact[exact.length - 1];
      const partial = nodes.filter((n) => renderer.textOf(n).indexOf(text) >= 0);
      partial.sort((a, b) => renderer.textOf(a).length - renderer.textOf(b).length);
      return partial[0] || null;
    },
    requests(pathname) { return fetches.filter((r) => r.path === pathname); },
    detailRequests(kind) {
      const target = kind === "sessions" ? "/api/usage-stats/detail/sessions" : "/api/usage-stats/detail";
      return fetches.filter((r) => r.path === target);
    },
    summaryBody,
    projectsBody,
    sessionsBody,
    setResponder(fn) {
      customResponder = fn;
      respond = (req) => {
        let out;
        try { out = customResponder(req); }
        catch (err) { return { status: 500, body: { ok: false, error: String((err && err.message) || err) } }; }
        if (out && typeof out.then === "function") return out.then((r) => r || defaultResponder(req));
        return out || defaultResponder(req);
      };
      return self;
    },
    resetResponder() { customResponder = null; respond = (req) => defaultResponder(req); return self; },
    setGeneration(generation) { state.generation = generation; return self; },
    async mount() { await flush(); return self; },
    unmount() { renderer.unmount(); },
    async advanceTime(ms) {
      clock += Math.max(0, Number(ms) || 0);
      const due = pollTimers.filter((timer) => !timer.cancelled && timer.due <= clock).sort((a, b) => a.due - b.due);
      for (const timer of due) {
        if (timer.cancelled || timer.due > clock) continue;
        timer.cancelled = true;
        timer.fn();
      }
      await flush();
      return self;
    },
    flush,
    async click(target) {
      const node = resolveClickable(target);
      if (!node) throw new Error("未找到可点击的「" + target + "」");
      if (typeof node.props.onClick !== "function") throw new Error("「" + target + "」没有 onClick");
      node.props.onClick({ preventDefault() {}, stopPropagation() {}, currentTarget: node, target: node });
      await flush();
      return self;
    },
    async hover(target) {
      const node = resolveEventTarget(target, "onMouseEnter");
      if (!node) throw new Error("未找到可悬停的「" + target + "」");
      node.props.onMouseEnter({ preventDefault() {}, stopPropagation() {}, currentTarget: node, target: node });
      await flush();
      return self;
    },
    async leave(target) {
      const node = resolveEventTarget(target, "onMouseLeave");
      if (!node) throw new Error("未找到可离开的「" + target + "」");
      node.props.onMouseLeave({ preventDefault() {}, stopPropagation() {}, currentTarget: node, target: node });
      await flush();
      return self;
    },
    async focus(target) {
      const node = resolveClickable(target);
      if (!node) throw new Error("未找到可聚焦的「" + target + "」");
      if (typeof node.props.onFocus !== "function") throw new Error("「" + target + "」没有 onFocus");
      node.props.onFocus({ preventDefault() {}, stopPropagation() {}, currentTarget: node, target: node });
      await flush();
      return self;
    },
    async blur(target) {
      const node = resolveClickable(target);
      if (!node) throw new Error("未找到可失焦的「" + target + "」");
      if (typeof node.props.onBlur !== "function") throw new Error("「" + target + "」没有 onBlur");
      node.props.onBlur({ preventDefault() {}, stopPropagation() {}, currentTarget: node, target: node });
      await flush();
      return self;
    },
    async key(target, keyName) {
      const node = renderer.nodeList.find((n) => n.props["aria-label"] === target)
        || resolveClickable(target);
      if (!node) throw new Error("未找到可按键的「" + target + "」");
      if (typeof node.props.onKeyDown !== "function") throw new Error("「" + target + "」没有 onKeyDown");
      node.props.onKeyDown({ key: keyName, preventDefault() {}, stopPropagation() {}, currentTarget: node });
      await flush();
      return self;
    },
    async type(label, value) {
      const input = renderer.nodeList.find((n) => n.host === "input" && (n.props["aria-label"] === label || n.props.placeholder === label));
      if (!input) throw new Error("未找到输入框「" + label + "」");
      if (typeof input.props.onChange !== "function") throw new Error("输入框「" + label + "」没有 onChange");
      input.props.onChange({ target: { value }, currentTarget: input });
      await flush();
      return self;
    },
  });

  Object.defineProperty(self, "root", { get: () => renderer.root });
  Object.defineProperty(self, "nodeList", { get: () => renderer.nodeList });
  Object.defineProperty(self, "unmounted", { get: () => renderer.unmounted });
  Object.defineProperty(self, "postUnmountStateUpdates", { get: () => renderer.postUnmountStateUpdates });

  return self;
}

module.exports = { createHarness, buildFixtures, paths: { ALPHA, BETA, LEGACY_APP, UNAVAILABLE, LEGACY, LEGACY_LABEL, UNAVAILABLE_LABEL } };
