// dsh-usage-stats —— 使用统计(客户端)
// 排版：固定 px 字阶、WCAG 对比度达标、4 的倍数间距阶梯
// 图表：日历点阵 / 发丝折线 / 刻度环，配色与排版自研
// 关键：按实测容器宽度 1:1 出图，不做 viewBox 缩放（缩放会让小字号变成看不见）
window.__ModuleLoader__.load({
	id: "zcode-usage-stats",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		const react = require("react");
		const element = react.createElement;

		const inject = ["slots"];

		// 侧栏入口 id 与 main 整页 key 必须同名（DSH 的全局面板契约）
		const PLUGIN_ID = "dsh-usage-stats";
		const REPO = "Amer-CN/zcode-usage-stats";
		const REPO_URL = "https://github.com/" + REPO;

		// ---------- 格式化 ----------
		function fmtLarge(n) {
			n = Number(n) || 0;
			if (n >= 1e8) return (n / 1e8).toFixed(2) + "亿";
			if (n >= 1e4) return (n / 1e4).toFixed(1) + "万";
			return String(Math.round(n));
		}
		function fmtFull(n) {
			return (Number(n) || 0).toLocaleString("zh-CN");
		}
		function fmtDuration(ms) {
			const totalMin = Math.floor((Number(ms) || 0) / 60000);
			if (totalMin <= 0) return "0 分";
			const d = Math.floor(totalMin / 1440);
			const h = Math.floor((totalMin % 1440) / 60);
			const m = totalMin % 60;
			if (d > 0) return d + " 天 " + h + " 时";
			if (h > 0) return h + " 时 " + m + " 分";
			return m + " 分";
		}
		function fmtClock(ms) {
			const n = Number(ms);
			if (!n) return "";
			const d = new Date(n);
			return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
		}
		function fmtDayLabel(dateStr) {
			const p = String(dateStr || "").split("-");
			if (p.length !== 3) return dateStr;
			return Number(p[1]) + " 月 " + Number(p[2]) + " 日";
		}
		function dateKey(d) {
			return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
		}
		// 明细里的「最近活动」：日期 + 时分，按本机时区（与日期键同一套本地时间语义）
		function fmtDateTime(ms) {
			const n = Number(ms);
			if (!Number.isFinite(n) || n <= 0) return "";
			const d = new Date(n);
			return dateKey(d) + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
		}
		function addDays(key, n) {
			const p = key.split("-").map(Number);
			const d = new Date(p[0], p[1] - 1, p[2]);
			d.setDate(d.getDate() + n);
			return dateKey(d);
		}
		function rangeKeyOf(y, m, d) {
			return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
		}

		// ---------- 容器宽度实测：图表 1:1 出图，不缩放 ----------
		function useMeasure() {
			const ref = react.useRef(null);
			const [w, setW] = react.useState(0);
			react.useEffect(() => {
				const el = ref.current;
				if (!el) return;
				const read = () => {
					const next = Math.round(el.getBoundingClientRect().width);
					setW((cur) => (Math.abs(cur - next) >= 2 ? next : cur));
				};
				read();
				if (typeof ResizeObserver !== "undefined") {
					const ro = new ResizeObserver(read);
					ro.observe(el);
					return () => ro.disconnect();
				}
				window.addEventListener("resize", read);
				return () => window.removeEventListener("resize", read);
			}, []);
			return [ref, w];
		}

		// ---------- 颜色 ----------
		// 类目色（色相 = 模型身份）：用于趋势线、环形刻度、图例、模型列表
		// 色相只在 6 个之间循环，超出时颜色不重复承担识别——列表里始终带模型名
		const CATN = 6;
		const cF = (i) => "ust-cf" + (i % CATN);
		const cS = (i) => "ust-cs" + (i % CATN);
		const cB = (i) => "ust-cb" + (i % CATN);
		const cVar = (i) => "var(--c" + (i % CATN) + ")";
		// 序数色（明度 = 用量大小）：只用于热力图，单色相蓝阶
		// 档位：0 无用量（quiet）/ 1 少量 / 2 中等 / 3 最多
		const HEAT_LEVELS = 3;
		// 分位阈值：把"有量的点"按用量从低到高均分三档。
		// 不用 v/max 线性阈值——真实数据里单日峰值常常是次高日的 10 倍以上，
		// 线性阈值会把除峰值外的所有天都压成同一档（热力图看起来几乎全空）。
		const quantileThresholds = (values) => {
			const active = (values || []).filter((v) => v > 0).sort((a, b) => a - b);
			if (active.length === 0) return [Infinity, Infinity];
			const at = (p) => active[Math.min(active.length - 1, Math.max(0, Math.floor(p * active.length)))];
			return [at(1 / 3), at(2 / 3)];
		};
		const qLevel = (v, thresholds) => {
			if (!(v > 0)) return 0;
			if (!thresholds || !Number.isFinite(thresholds[0])) return 1;
			return v > thresholds[1] ? HEAT_LEVELS : v > thresholds[0] ? 2 : 1;
		};
		const qF = (lv) => "ust-qf" + lv;
		const qB = (lv) => "ust-qb" + lv;
		const rnd = (i, k) => Math.abs(((i * 73856093) ^ (k * 19349663)) % 1000) / 1000;

		// ---------- 时间范围 ----------
		const RANGE_STORAGE_KEY = "zcode-usage-stats:range:v1";
		const RANGES = [
			{ id: "today", label: "今天", build: (now) => [rangeKeyOf(now.getFullYear(), now.getMonth() + 1, now.getDate())] },
			{ id: "yesterday", label: "昨天", build: (now) => { const d = new Date(now); d.setDate(now.getDate() - 1); return [rangeKeyOf(d.getFullYear(), d.getMonth() + 1, d.getDate())]; } },
			{ id: "last7", label: "近 7 天", build: (now) => { const a = []; for (let i = 6; i >= 0; i--) { const d = new Date(now); d.setDate(now.getDate() - i); a.push(rangeKeyOf(d.getFullYear(), d.getMonth() + 1, d.getDate())); } return a; } },
			{ id: "last30", label: "近 30 天", build: (now) => { const a = []; for (let i = 29; i >= 0; i--) { const d = new Date(now); d.setDate(now.getDate() - i); a.push(rangeKeyOf(d.getFullYear(), d.getMonth() + 1, d.getDate())); } return a; } },
			{ id: "month", label: "本月", build: (now) => { const y = now.getFullYear(), m = now.getMonth() + 1; const last = new Date(y, m, 0).getDate(); const to = Math.min(last, now.getDate()); const a = []; for (let i = 1; i <= to; i++) a.push(rangeKeyOf(y, m, i)); return a; } },
			{ id: "prevMonth", label: "上月", build: (now) => { const p = new Date(now.getFullYear(), now.getMonth() - 1, 1); const y = p.getFullYear(), m = p.getMonth() + 1; const last = new Date(y, m, 0).getDate(); const a = []; for (let i = 1; i <= last; i++) a.push(rangeKeyOf(y, m, i)); return a; } },
			{ id: "all", label: "全部", build: () => [] },
		];

		function isValidDateKey(key) {
			if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
			const [y, m, d] = key.split("-").map(Number);
			const date = new Date(y, m - 1, d);
			return !Number.isNaN(date.getTime()) && dateKey(date) === key;
		}
		function validateRange(range) {
			const value = typeof range === "string" ? { id: range } : range;
			if (!value || typeof value !== "object" || Array.isArray(value)) return null;
			if (value.id === "custom") {
				if (!isValidDateKey(value.from) || !isValidDateKey(value.to) || value.from > value.to) return null;
				return { id: "custom", from: value.from, to: value.to };
			}
			return RANGES.some((item) => item.id === value.id) ? { id: value.id } : null;
		}
		function readStoredRange() {
			try {
				if (typeof localStorage === "undefined") return { id: "today" };
				const stored = localStorage.getItem(RANGE_STORAGE_KEY);
				return stored ? (validateRange(JSON.parse(stored)) || { id: "today" }) : { id: "today" };
			} catch {
				return { id: "today" };
			}
		}
		function storeRange(range) {
			const value = validateRange(range);
			if (!value) return;
			try {
				if (typeof localStorage !== "undefined") localStorage.setItem(RANGE_STORAGE_KEY, JSON.stringify(value));
			} catch {
				// 隐私模式 / 存储配额拒绝时静默降级：本次切换仍然有效。
			}
		}

		function customKeys(from, to) {
			const a = [];
			if (!from || !to || from > to) return a;
			let k = from, guard = 0;
			while (k <= to && guard < 3660) { a.push(k); k = addDays(k, 1); guard++; }
			return a;
		}
		function resolveWindow(range, now = new Date()) {
			const r = typeof range === "string" ? { id: range } : (range || {});
			if (r.id === "custom") {
				const dateKeys = customKeys(r.from, r.to);
				return { id: "custom", label: r.from || r.to ? (r.from + " 至 " + r.to) : "自定义", dateKeys };
			}
			const def = RANGES.find((x) => x.id === r.id) || RANGES[3];
			return { id: def.id, label: def.label, dateKeys: def.build(now) };
		}
		function fillDays(days, wnd) {
			const map = new Map();
			(days || []).forEach((d) => map.set(d.date, d));
			return (wnd.dateKeys || []).map((k) => map.get(k) || { date: k, total: 0, turns: 0, byModel: [] });
		}

		// ---------- 图标（1.5 描边，随字色） ----------
		function icon(paths) {
			return element("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
				paths.map((d, i) => element("path", { key: i, d })));
		}
		const IconToken = () => icon(["M12 2L2 7l10 5 10-5-10-5z", "M2 17l10 5 10-5", "M2 12l10 5 10-5"]);
		const IconBolt = () => icon(["M13 2L3 14h9l-1 8 10-12h-9l1-8z"]);
		const IconChat = () => icon(["M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"]);
		const IconCalendar = () => icon(["M3 4h18v18H3z", "M16 2v4", "M8 2v4", "M3 10h18"]);
		const IconTrend = () => icon(["M23 6l-9.5 9.5-5-5L1 18", "M17 6h6v6"]);
		const IconMail = () => icon(["M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z", "M22 6l-10 7L2 6"]);
		const IconRefresh = () => icon(["M23 4v6h-6", "M1 20v-6h6", "M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"]);
		const IconArrowLeft = () => icon(["M19 12H5", "M12 19l-7-7 7-7"]);

		// ---------- 版本信息（宿主 /api/usage-stats/version，6 小时缓存） ----------
		// 侧栏图标和面板页脚共用一次请求：模块级缓存 + 同一个 in-flight promise。
		let versionCache = null;
		let versionPromise = null;
		function readVersion(force) {
			if (!force && versionCache) return Promise.resolve(versionCache);
			if (!versionPromise) {
				versionPromise = fetch("/api/usage-stats/version" + (force ? "?refresh=1" : ""), { credentials: "same-origin" })
					.then((res) => (res && res.ok ? res.json() : null))
					.catch(() => null)
					.then((json) => {
						versionPromise = null;
						if (json && typeof json.current === "string" && json.current) versionCache = json;
						return versionCache;
					});
			}
			return versionPromise;
		}
		function useVersionInfo() {
			const [info, setInfo] = react.useState(versionCache);
			react.useEffect(() => {
				let live = true;
				readVersion(false).then((next) => { if (live && next) setInfo(next); });
				return () => { live = false; };
			}, []);
			return info;
		}

		// 侧栏图标：整组柱形 + 有新版本时右上角一个实心圆点（画在 viewBox 内，不会被裁掉）
		function SidebarIcon() {
			const info = useVersionInfo();
			const badge = Boolean(info && info.updateAvailable);
			return element("svg", {
				viewBox: "0 0 24 24", width: 18, height: 18, fill: "none",
				stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round",
				"aria-hidden": "true", focusable: "false",
			},
				element("path", { key: 0, d: "M5 20v-8" }),
				element("path", { key: 1, d: "M11 20V6" }),
				element("path", { key: 2, d: "M17 20v-5" }),
				element("path", { key: 3, d: "M3 20h18" }),
				badge ? element("circle", { key: "badge", className: "ust-nav-badge", cx: 20, cy: 4, r: 3.2, stroke: "none" }) : null,
			);
		}

		const CSS = `/* ═══════════════════════════════════════════════════════════════
   使用统计 · 设置面板样式
   排版：固定字阶 / 对比度达标 / 间距阶梯（详见下）
     · 固定 px 字阶（产品界面不用 fluid type），1.125–1.2 级差
     · 正文对比度 ≥ 4.5:1，次要文字 ≥ 3:1
     · 行高：正文 1.5 / 标题 1.25 / 说明 1.4
     · 间距取自 4 的倍数阶梯：4 8 12 16 24 32
     · 数字统一 tabular-nums 对齐
   图表配色：类目色 = 模型身份（跨色相），序数色 = 用量深浅（单色相明度阶）
   容器宽度自适应：图表按实测宽度 1:1 出图，不做缩放
   ═══════════════════════════════════════════════════════════════ */

.ust-root {
	/* 浅色（默认） */
	--bg: #F5F6F8;
	--ink: #14161B;
	--muted: #5F6672;
	--faint: #7A828E;
	--rule: #C9D0DA;
	--surface: #FFFFFF;
	--card: #FFFFFF;
	--hover: #ECEEF2;
	--l0: #14161B; --l1: #3B3F47; --l2: #565B64; --l3: #737985;
	--l4: #8E949E; --l5: #A7ADB6;
	--quiet: #C9D0DA;
	--tip-bg: #191918; --tip-fg: #F7F6F3;
	/* 类目色：6 个跨色相，承载模型身份；两两色距 >=60 保证一眼可分 */
	--c0: #C62828; --c1: #C77800; --c2: #2F7D4F; --c3: #1D5FD0; --c4: #6D4AC4; --c5: #0E7C86;
	/* 序数色：单色相蓝阶，明度 = 用量大小（浅→深） */
	--q1: #6E9BCB; --q2: #4A7BB5; --q3: #2C5F9E; --q4: #123C74;

	display: flex; flex-direction: column; gap: 32px;
	padding: 0; color: var(--ink);
	font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
	font-size: 13.5px; line-height: 1.5;
	font-variant-numeric: tabular-nums;
	-webkit-font-smoothing: antialiased;
}
body[data-ds-dark-theme] .ust-root {
	--bg: #0B0D10;
	--ink: #E8EAED;
	--muted: #9BA1AB;
	--faint: #6E7480;
	--rule: #2E343E;
	--surface: #14171C;
	--card: #14171C;
	--hover: #1B1F26;
	--l0: #E8EAED; --l1: #C9CDD3; --l2: #A9AFB8; --l3: #8A909A;
	--l4: #6B717C; --l5: #4C525C;
	--quiet: #2E343E;
	--tip-bg: #F2F1ED; --tip-fg: #191918;
	/* 类目色（暗色主题）：同 6 色相提亮，暗底对比 >=3:1 */
	--c0: #FF6B6B; --c1: #FFA53D; --c2: #52C77A; --c3: #5B9DFF; --c4: #A78BFA; --c5: #2DD4BF;
	/* 序数色（暗色主题）：越亮 = 用量越大 */
	--q1: #3F6EA8; --q2: #5B8FD4; --q3: #7FB2E6; --q4: #B8D8F5;
}
.ust-root *, .ust-root *::before, .ust-root *::after { box-sizing: border-box; }
.ust-root svg text { font-family: inherit; font-variant-numeric: tabular-nums; }

/* ── 整页容器（左侧栏入口 → main 全局面板）────────────────
   main 座位只给位置、不给滚动容器（同 free-search 的 .dshfs-page）：占位方自己
   撑满高度并在内部滚动，否则「全部」这类长内容会被直接裁掉、页面滚不动。
   横向仍按 1240 的版心居中：padding 用 max(28px, (100% - 1184px) / 2)，
   这样滚动条留在窗口右边缘，而不是漂在版心边上。 */
.ust-page {
	height: 100%; min-height: 0; overflow-y: auto;
	padding: 24px max(28px, calc((100% - 1184px) / 2)) 44px;
}

/* ── 侧栏图标上的更新圆点（画在 viewBox 内，不依赖外层定位） ── */
.ust-nav-badge { fill: #E5484D; }
body[data-ds-dark-theme] .ust-nav-badge { fill: #FF6B6B; }

/* ── 排版层级 ────────────────────────────────────────────── */
.ust-page-title { margin: 0; font-size: 18px; font-weight: 700; line-height: 1.25; letter-spacing: -.01em; color: var(--ink); }
.ust-h2 { margin: 0; font-size: 15px; font-weight: 650; line-height: 1.3; letter-spacing: -.005em; color: var(--ink); }
.ust-sub { margin: 3px 0 0; font-size: 12px; line-height: 1.45; color: var(--muted); }
.ust-src { margin: 12px 0 0; font-size: 10px; font-weight: 600; line-height: 1.4; letter-spacing: .08em; text-transform: uppercase; color: var(--faint); }

/* ── 顶部：标题 + 时间范围 ───────────────────────────────── */
.ust-header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 12px 16px; }
.ust-rangebox { position: relative; }
.ust-tabs { display: flex; flex-wrap: wrap; gap: 2px 4px; }
.ust-tab {
	padding: 4px 9px; font-size: 12px; font-weight: 600; line-height: 1.4;
	color: var(--muted); border-radius: 6px; cursor: pointer;
	transition: background-color .15s ease, color .15s ease;
}
.ust-tab:hover { background: var(--hover); color: var(--ink); }
.ust-tab.active { background: var(--ink); color: var(--surface); }
body[data-ds-dark-theme] .ust-tab.active { background: var(--ink); color: #191918; }
.ust-tab:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }

/* ── 指标组 ─────────────────────────────────────────────── */
.ust-metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(112px, 1fr)); gap: 16px 20px; }
.ust-metric { border-top: 1px solid var(--rule); padding-top: 10px; min-width: 0; }
.ust-metric-label {
	display: flex; align-items: center; gap: 5px;
	font-size: 11px; font-weight: 600; line-height: 1.4; letter-spacing: .02em;
	color: var(--muted); text-transform: none;
}
.ust-metric-label svg { width: 11px; height: 11px; flex: none; opacity: .85; }
.ust-metric-value { margin-top: 6px; font-size: 25px; font-weight: 700; line-height: 1.15; letter-spacing: -.02em; color: var(--ink); overflow-wrap: anywhere; }
.ust-metric-value.is-text { font-size: 15px; font-weight: 650; line-height: 1.35; letter-spacing: 0; overflow-wrap: anywhere; hyphens: auto; }
.ust-metric-sub { margin-top: 4px; font-size: 12px; line-height: 1.4; color: var(--muted); }

/* ── 图表区块 ───────────────────────────────────────────── */
.ust-block { display: flex; flex-direction: column; min-width: 0; }
.ust-block-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px 16px; margin-bottom: 14px; }
.ust-block-head .ust-tabs { gap: 2px; }

/* 图表容器：等实测宽度后 1:1 出图 */
.ust-plot { width: 100%; }
.ust-plot svg { display: block; width: 100%; height: auto; }
.ust-plot.is-scroll { overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; scrollbar-color: var(--rule) transparent; cursor: pointer; }
.ust-plot.is-scroll svg { width: auto; max-width: none; }
.ust-plot.is-scroll::-webkit-scrollbar { height: 6px; }
.ust-plot.is-scroll::-webkit-scrollbar-track { background: transparent; }
.ust-plot.is-scroll::-webkit-scrollbar-thumb { background: var(--rule); border-radius: 3px; }
.ust-plot.is-scroll::-webkit-scrollbar-thumb:hover { background: var(--faint); }

/* ── 图表内的图形语法 ───────────────────────────────────── */
.ust-hitcell { fill: transparent; cursor: pointer; }
.ust-hitband { fill: transparent; cursor: pointer; }
.ust-axis { font-size: 11px; font-weight: 500; fill: var(--muted); }
.ust-axis-strong { font-size: 11px; font-weight: 650; fill: var(--ink); }
.ust-grid { stroke: var(--rule); stroke-width: 1; }
.ust-baseline { stroke: var(--faint); stroke-width: 1; }
.ust-floor-tick { stroke: var(--rule); stroke-width: 1; }
.ust-hair { fill: none; stroke-width: 2.7; stroke-linejoin: round; stroke-linecap: round; }
.ust-dot { stroke: none; }
.ust-dot-quiet { fill: var(--quiet); }
.ust-cursor { stroke: var(--faint); stroke-width: 1; stroke-dasharray: 3 3; pointer-events: none; }
.ust-hit { fill: transparent; cursor: crosshair; }
.ust-callout { font-size: 11px; font-weight: 700; fill: var(--ink); paint-order: stroke; stroke: var(--surface); stroke-width: 3px; }
.ust-peak-ring { fill: none; stroke: var(--ink); stroke-width: 1; stroke-dasharray: 2 3; }
.ust-tick { stroke-width: 3.6; stroke-linecap: round; pointer-events: none; }
.ust-tickmark { fill: var(--faint); }
.ust-caption { font-size: 10px; font-weight: 600; letter-spacing: .06em; fill: var(--faint); text-transform: uppercase; }

/* 类目色（模型身份）：填充 / 描边 / 圆点三套，色相区分模型 */
.ust-cf0 { fill: var(--c0); } .ust-cf1 { fill: var(--c1); } .ust-cf2 { fill: var(--c2); }
.ust-cf3 { fill: var(--c3); } .ust-cf4 { fill: var(--c4); } .ust-cf5 { fill: var(--c5); }
.ust-cs0 { stroke: var(--c0); } .ust-cs1 { stroke: var(--c1); } .ust-cs2 { stroke: var(--c2); }
.ust-cs3 { stroke: var(--c3); } .ust-cs4 { stroke: var(--c4); } .ust-cs5 { stroke: var(--c5); }
.ust-cb0 { background: var(--c0); } .ust-cb1 { background: var(--c1); } .ust-cb2 { background: var(--c2); }
.ust-cb3 { background: var(--c3); } .ust-cb4 { background: var(--c4); } .ust-cb5 { background: var(--c5); }

/* 序数色（用量深浅）：单色相，明度即数值 */
.ust-qf1 { fill: var(--q1); } .ust-qf2 { fill: var(--q2); } .ust-qf3 { fill: var(--q3); } .ust-qf4 { fill: var(--q4); }
.ust-qs1 { stroke: var(--q1); } .ust-qs2 { stroke: var(--q2); } .ust-qs3 { stroke: var(--q3); } .ust-qs4 { stroke: var(--q4); }
.ust-qb1 { background: var(--q1); } .ust-qb2 { background: var(--q2); } .ust-qb3 { background: var(--q3); } .ust-qb4 { background: var(--q4); }

/* 明度阶梯（明度即数据：最重要 = 对比度最高） */
.ust-f0 { fill: var(--l0); } .ust-f1 { fill: var(--l1); } .ust-f2 { fill: var(--l2); }
.ust-f3 { fill: var(--l3); } .ust-f4 { fill: var(--l4); } .ust-f5 { fill: var(--l5); }
.ust-s0 { stroke: var(--l0); } .ust-s1 { stroke: var(--l1); } .ust-s2 { stroke: var(--l2); }
.ust-s3 { stroke: var(--l3); } .ust-s4 { stroke: var(--l4); } .ust-s5 { stroke: var(--l5); }
.ust-b0 { background: var(--l0); } .ust-b1 { background: var(--l1); } .ust-b2 { background: var(--l2); }
.ust-b3 { background: var(--l3); } .ust-b4 { background: var(--l4); } .ust-b5 { background: var(--l5); }

/* ── 色阶图例（热力图：少 → 多） ───────────────────────── */
.ust-scale { display: flex; align-items: center; gap: 5px; margin-top: 6px; }
.ust-scale-lab { font-size: 11px; font-weight: 600; color: var(--muted); }
.ust-scale-sw { width: 9px; height: 9px; border-radius: 50%; }

/* ── 模型列表 ───────────────────────────────────────────── */
.ust-models { list-style: none; margin: 0; padding: 0; }
.ust-model {
	display: flex; align-items: center; justify-content: space-between; gap: 12px;
	padding: 9px 0; border-bottom: 1px solid var(--rule); cursor: default;
}
.ust-model:last-child { border-bottom: 0; }
.ust-model-name { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 13px; font-weight: 600; color: var(--ink); }
.ust-model-name span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ust-model-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.ust-model-val { flex: none; font-size: 13px; font-weight: 650; color: var(--ink); }
.ust-model-sub { flex: none; font-size: 12px; color: var(--muted); }
.ust-model-row { display: flex; align-items: baseline; gap: 10px; }

/* ── 图表下方的图例（可点击显隐） ───────────────────────── */
.ust-legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-top: 12px; }
.ust-legend-item {
	display: flex; align-items: center; gap: 7px;
	font-size: 12px; font-weight: 550; line-height: 1.5; color: var(--muted);
	cursor: pointer; transition: color .15s ease, opacity .15s ease;
}
.ust-legend-item:hover { color: var(--ink); }
.ust-legend-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }

/* ── 环形图 ─────────────────────────────────────────────── */
.ust-donut-wrap { display: flex; flex-direction: column; gap: 16px; }
/* 整页宽度够时：环在左、模型清单在右，避免一条 168px 的环孤零零占满整行 */
.ust-donut-wrap.is-wide { flex-direction: row; align-items: flex-start; gap: 40px; }
.ust-donut-wrap.is-wide .ust-donut { margin: 4px 0 0; }
.ust-donut-wrap.is-wide .ust-models { flex: 1; min-width: 0; }
.ust-donut { position: relative; width: 168px; height: 168px; margin: 4px auto 0; flex: none; }
.ust-donut svg { display: block; width: 100%; height: 100%; overflow: visible; }
.ust-donut-center {
	position: absolute; inset: 0; display: flex; flex-direction: column;
	align-items: center; justify-content: center; pointer-events: none;
}
.ust-donut-center .num { font-size: 22px; font-weight: 700; line-height: 1.1; letter-spacing: -.02em; color: var(--ink); }
.ust-donut-center .lab { margin-top: 2px; font-size: 10px; font-weight: 600; letter-spacing: .1em; color: var(--muted); }

/* ── 提示条 ─────────────────────────────────────────────── */
.ust-warn {
	padding: 10px 14px; font-size: 12px; line-height: 1.5; color: var(--ink);
	background: var(--surface); border: 1px solid var(--rule); border-radius: 8px;
}

/* ── 更新提示条 ─────────────────────────────────────────── */
.ust-update {
	display: flex; align-items: center; justify-content: space-between; gap: 16px;
	padding: 12px 14px;
	background: var(--surface); border: 1px solid var(--rule); border-radius: 10px;
}
.ust-update-body { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.ust-update-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; font-size: 13px; }
.ust-update-head strong { font-size: 13px; font-weight: 700; line-height: 1.4; color: var(--ink); }
.ust-update-sub { font-size: 12px; line-height: 1.45; color: var(--muted); }
.ust-update-prompt {
	display: block; padding: 6px 9px;
	font-family: ui-monospace, SFMono-Regular, "Cascadia Code", Consolas, monospace;
	font-size: 11.5px; line-height: 1.55; color: var(--muted);
	background: var(--hover); border-radius: 6px;
	white-space: normal; overflow-wrap: anywhere;
}
.ust-update-link {
	align-self: flex-start; font-size: 12px; line-height: 1.4; color: var(--muted);
	text-decoration: none; border-bottom: 1px solid var(--rule);
}
.ust-update-link:hover { color: var(--ink); border-bottom-color: var(--faint); }
.ust-update .ust-btn { flex: none; }
@media (max-width: 560px) {
	.ust-update { flex-direction: column; align-items: stretch; }
	.ust-update .ust-btn { justify-content: center; }
}

/* ── 底部：页脚 + 按钮 ─────────────────────────────────── */
.ust-footer {
	display: flex; align-items: center; justify-content: space-between; gap: 16px;
	margin-top: 4px; padding-top: 16px; border-top: 1px solid var(--rule);
}
.ust-meta { font-size: 12px; line-height: 1.5; color: var(--muted); font-variant-numeric: tabular-nums; }
.ust-ver {
	display: inline-block; margin-left: 10px; padding: 1px 6px;
	font-size: 11px; font-weight: 600; line-height: 1.5; letter-spacing: .02em;
	color: var(--faint); border: 1px solid var(--rule); border-radius: 5px;
}
.ust-actions { display: flex; justify-content: flex-end; }
.ust-btn {
	display: inline-flex; align-items: center; gap: 7px;
	padding: 7px 14px; font-family: inherit; font-size: 12.5px; font-weight: 600; line-height: 1.4;
	letter-spacing: .01em; color: var(--ink);
	background: var(--surface); border: 1px solid var(--rule);
	border-radius: 8px; cursor: pointer;
	transition: background-color .15s ease, border-color .15s ease, color .15s ease;
}
.ust-btn:hover:not(:disabled) { background: var(--hover); border-color: var(--faint); }
.ust-btn:active:not(:disabled) { background: var(--rule); }
.ust-btn:disabled { opacity: .55; cursor: progress; }
.ust-btn:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
.ust-btn--primary { background: var(--ink); border-color: var(--ink); color: var(--surface); }
body[data-ds-dark-theme] .ust-btn--primary { color: #191918; }
.ust-btn--primary:hover:not(:disabled) { background: var(--ink); border-color: var(--faint); }
.ust-btn--ghost { background: transparent; border-color: transparent; color: var(--muted); }
.ust-btn--ghost:hover:not(:disabled) { background: var(--hover); border-color: var(--rule); color: var(--ink); }
.ust-btn-ico { display: inline-flex; width: 13px; height: 13px; }
.ust-btn-ico svg { width: 13px; height: 13px; }
.ust-btn-ico.is-spin { animation: ustSpin 900ms linear infinite; }
@keyframes ustSpin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ust-btn-ico.is-spin { animation: none; } }

/* ── 自定义区间面板 ─────────────────────────────────────── */
.ust-custom {
	position: absolute; top: calc(100% + 8px); right: 0; z-index: 60;
	display: flex; flex-direction: column; gap: 10px;
	min-width: 272px; padding: 14px;
	background: var(--surface); border: 1px solid var(--rule); border-radius: 12px;
}
.ust-custom-row { display: flex; align-items: center; gap: 8px; }
.ust-custom-sep { font-size: 12px; color: var(--muted); }
.ust-custom-actions { display: flex; justify-content: flex-end; gap: 8px; }
.ust-date {
	flex: 1; min-width: 0; padding: 6px 10px;
	font-family: inherit; font-size: 12px; color: var(--ink);
	background: transparent; border: 1px solid var(--rule); border-radius: 8px;
}
.ust-date:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; border-color: transparent; }
.ust-date::-webkit-calendar-picker-indicator { filter: none; opacity: .6; cursor: pointer; }
body[data-ds-dark-theme] .ust-date::-webkit-calendar-picker-indicator { filter: invert(1); opacity: .7; }

/* ── 自动刷新状态气泡（固定右下角，不拦截指针）────────────── */
.ust-refresh-bubble {
	position: fixed; right: 16px; bottom: 16px; z-index: 80;
	display: flex; align-items: center; gap: 12px;
	width: max-content; max-width: min(320px, calc(100vw - 32px));
	padding: 12px 16px; color: var(--ink); background: var(--surface);
	border: 1px solid var(--rule); border-radius: 12px;
	box-shadow: 0 8px 24px color-mix(in srgb, var(--ink) 16%, transparent);
	pointer-events: none;
}
.ust-refresh-spinner {
	flex: none; width: 16px; height: 16px;
	border: 2px solid var(--rule); border-top-color: var(--accent);
	border-radius: 50%; animation: ustSpin 900ms linear infinite;
}
.ust-refresh-copy { min-width: 0; }
.ust-refresh-title { font-size: 12.5px; font-weight: 650; line-height: 1.4; }
.ust-refresh-sub { margin-top: 2px; font-size: 11px; line-height: 1.4; color: var(--muted); }
@media (prefers-reduced-motion: reduce) { .ust-refresh-spinner { animation: none; } }

/* ── 浮动提示 ───────────────────────────────────────────── */
.ust-tip {
	position: fixed; z-index: 10000; pointer-events: none;
	max-width: 260px; padding: 9px 12px;
	font-size: 12px; line-height: 1.45;
	color: var(--tip-fg); background: var(--tip-bg);
	border-radius: 8px;
}
.ust-tip-title { font-weight: 700; }
.ust-tip-body { margin-top: 2px; opacity: .75; }
.ust-tip-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-top: 5px; }
.ust-tip-row:first-of-type { margin-top: 7px; }
.ust-tip-key { display: flex; align-items: center; gap: 7px; min-width: 0; }
.ust-tip-key span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ust-tip-swatch { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.ust-tip-val { flex: none; opacity: .75; }

/* ── 载入 / 空态 ────────────────────────────────────────── */
.ust-placeholder { padding: 32px 0; font-size: 13px; line-height: 1.5; color: var(--muted); text-align: center; }
.ust-skeleton {
	height: 12px; margin-top: 10px; border-radius: 6px;
	background: var(--hover); animation: ustPulse 1.4s ease-in-out infinite;
}
@keyframes ustPulse { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }

/* ── 动画（150–250ms，只表达状态，不做装饰） ────────────── */
.ust-fade { animation: ustFade .24s ease-out both; }
@keyframes ustFade { from { opacity: 0; } }
.ust-draw { stroke-dasharray: 1; stroke-dashoffset: 1; animation: ustDraw .5s ease-out both; }
@keyframes ustDraw { to { stroke-dashoffset: 0; } }
.ust-pop { transform-box: fill-box; transform-origin: center; animation: ustPop .22s ease-out both; }
@keyframes ustPop { from { opacity: 0; transform: scale(.6); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
	.ust-fade, .ust-draw, .ust-pop, .ust-skeleton { animation: none; }
	.ust-draw { stroke-dasharray: none; stroke-dashoffset: 0; }
}

/* ═══════════════════════════════════════════════════════════════
   下钻：模型 → 项目 → 会话
   列表是入口（role=button），明细只读：会话行没有打开原会话的动作。
   窄面板（320px 内容宽 264px）时路径截断、四桶两列、搜索独占一行，不横向溢出。
   ═══════════════════════════════════════════════════════════════ */

/* 模型列表：可点选（键盘 Enter/Space 等价点击）；折起的「其他」只展开子模型 */
.ust-model.is-pickable { cursor: pointer; border-radius: 6px; }
.ust-model.is-pickable:hover { background: var(--hover); }
.ust-model.is-pickable:focus-visible { outline: 2px solid var(--ink); outline-offset: -2px; }
.ust-model.is-selected { background: var(--hover); }
.ust-model.is-selected .ust-model-name { color: var(--ink); }
.ust-model-kids { border-bottom: 1px solid var(--rule); }
.ust-model-kids:last-child { border-bottom: 0; }
.ust-model-children { list-style: none; margin: 0; padding: 2px 0 2px 18px; }
.ust-model-child {
	display: flex; align-items: center; gap: 8px;
	padding: 6px 0; border-radius: 6px; cursor: pointer;
	font-size: 12.5px; font-weight: 550; color: var(--muted);
}
.ust-model-child:hover { background: var(--hover); color: var(--ink); }
.ust-model-child:focus-visible { outline: 2px solid var(--ink); outline-offset: -2px; }
.ust-model-child-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ust-model-child-val { flex: none; font-variant-numeric: tabular-nums; }

/* 下钻面板 */
.ust-drill { gap: 14px; }
.ust-drill-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; min-width: 0; }
.ust-drill-back {
	display: inline-flex; align-items: center; gap: 6px; flex: none;
	padding: 4px 0; font: inherit; font-size: 12px; font-weight: 600; line-height: 1.4; color: var(--muted);
	background: transparent; border: 0; border-radius: 4px; cursor: pointer;
	transition: color .15s ease;
}
.ust-drill-back svg { width: 16px; height: 16px; flex: none; }
.ust-drill-back:hover { color: var(--accent); }
.ust-drill-back:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ust-drill-crumb {
	display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px;
	min-width: 0; font-size: 12px; line-height: 1.45; color: var(--muted);
}
.ust-crumb { min-width: 0; overflow-wrap: anywhere; }
.ust-crumb.is-strong { color: var(--ink); font-weight: 650; }
.ust-crumb-sep { color: var(--faint); }
.ust-drill .ust-block-head { margin-bottom: 0; align-items: flex-end; gap: 10px 16px; }
.ust-drill-search { flex: 0 1 280px; min-width: 0; max-width: 100%; }
.ust-search {
	width: 100%; padding: 6px 10px;
	font-family: inherit; font-size: 12.5px; line-height: 1.4; color: var(--ink);
	background: transparent; border: 1px solid var(--rule); border-radius: 8px;
}
.ust-search::placeholder { color: var(--faint); }
.ust-search:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; border-color: transparent; }

/* 项目行：文件夹名 + 完整路径（次要行，省略号，title 里有全文） */
.ust-drill-list { list-style: none; margin: 0; padding: 0; }
.ust-proj { border-bottom: 1px solid var(--rule); }
.ust-proj:last-child { border-bottom: 0; }
.ust-drill-row {
	display: flex; align-items: center; justify-content: space-between; gap: 10px 16px;
	width: 100%; padding: 10px 2px;
	font: inherit; color: inherit; text-align: left;
	background: transparent; border: 0; border-radius: 8px; cursor: pointer;
	transition: background-color .15s ease;
}
.ust-drill-row:hover { background: var(--hover); }
.ust-drill-row:focus-visible { outline: 2px solid var(--ink); outline-offset: 1px; }
.ust-drill-row-main { display: flex; flex-direction: column; gap: 2px; flex: 1 1 auto; min-width: 0; }
.ust-drill-label { font-size: 13px; font-weight: 650; line-height: 1.4; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ust-drill-path { font-size: 11.5px; line-height: 1.4; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ust-drill-nums { display: flex; align-items: baseline; gap: 10px; flex: none; }
.ust-drill-total { font-size: 13px; font-weight: 650; line-height: 1.4; color: var(--ink); white-space: nowrap; font-variant-numeric: tabular-nums; }
.ust-drill-count { font-size: 11.5px; line-height: 1.4; color: var(--muted); white-space: nowrap; }

/* 会话行：只读（可展开四桶，但没有打开原会话的入口） */
.ust-sess { display: flex; flex-direction: column; gap: 8px; padding: 10px 2px; border-bottom: 1px solid var(--rule); }
.ust-sess:last-child { border-bottom: 0; }
.ust-sess-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 14px; min-width: 0; }
.ust-sess-name { position: relative; display: flex; align-items: baseline; flex: 1 1 140px; min-width: 0; }
/* 提示与名称之间的 8px 间隙也属于悬停区，避免移入提示时关闭。 */
.ust-sess-name.is-open::before { content: ""; position: absolute; top: 100%; left: 0; width: 100%; height: 8px; }
.ust-sess-label {
	flex: 1 1 auto; min-width: 0; padding: 0;
	font: inherit; font-size: 13px; font-weight: 650; line-height: 1.4; color: var(--ink);
	text-align: left; background: transparent; border: 0; border-radius: 4px;
	overflow-wrap: anywhere; cursor: pointer; transition: color .15s ease;
}
.ust-sess-label:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
.ust-sess-label:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
/* 状态槽固定占位：出现「已复制」时不推动标题、总额或明细按钮。 */
.ust-sess-copy-status { flex: 0 0 3.25em; min-height: 1.4em; text-align: right; font-size: 11px; line-height: 1.4; color: var(--accent); }
.ust-sess-copied { white-space: nowrap; }
.ust-sess-tip {
	position: absolute; top: calc(100% + 8px); left: 0; z-index: 10001;
	width: max-content; max-width: 320px; padding: 10px 12px;
	font-size: 12px; line-height: 1.45; color: var(--ink); background: var(--surface);
	border: 1px solid var(--rule); border-radius: 12px;
	box-shadow: 0 8px 24px color-mix(in srgb, var(--ink) 16%, transparent);
	overflow-wrap: anywhere; pointer-events: auto;
}
.ust-sess-tip-title { display: block; font-weight: 650; }
.ust-sess-tip-id {
	display: block; margin-top: 4px; font-size: 11px; color: var(--muted);
	font-family: ui-monospace, SFMono-Regular, "Cascadia Code", Consolas, monospace;
}
@media (prefers-reduced-motion: reduce) { .ust-sess-label { transition: none; } }
.ust-sess-total { flex: none; font-size: 12.5px; font-weight: 650; color: var(--ink); white-space: nowrap; font-variant-numeric: tabular-nums; }
.ust-sess-last { flex: none; font-size: 11.5px; color: var(--muted); white-space: nowrap; }
.ust-sess-exp { flex: none; margin-left: auto; padding: 4px 10px; font-size: 11.5px; }

/* 四个 token 桶 + DSH 口径缓存命中率（全量数字 / 两位小数百分比） */
.ust-buckets {
	display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px;
	padding: 10px 12px;
	background: var(--surface); border: 1px solid var(--rule); border-radius: 8px;
}
.ust-bucket { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ust-bucket-lab { font-size: 10.5px; font-weight: 600; line-height: 1.4; letter-spacing: .04em; color: var(--muted); }
.ust-bucket-val { font-size: 13px; font-weight: 650; line-height: 1.4; color: var(--ink); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }

/* 状态 / 分页 */
.ust-drill-state {
	display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
	padding: 18px 2px; font-size: 12.5px; line-height: 1.5; color: var(--muted);
}
.ust-drill-state.is-error { color: var(--ink); }
.ust-drill-retry { flex: none; padding: 4px 12px; font-size: 12px; }
.ust-drill-foot { display: flex; justify-content: center; padding-top: 12px; }
.ust-drill-more { min-width: 120px; justify-content: center; }

@media (max-width: 560px) {
	.ust-drill-search { flex-basis: 100%; }
	.ust-buckets { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.ust-drill-nums { gap: 8px; }
	.ust-sess-exp { margin-left: 0; }
	.ust-sess-tip { max-width: calc(100vw - 64px); }
	.ust-drill-row { align-items: flex-start; }
}

/* ═══════════════════════════════════════════════════════════════
   2026-11 视觉改版：现代工作台（卡片 + 钴蓝强调）+ 编辑部字阶
   仅外观：数据口径、交互、无障碍要求均不变。
   ═══════════════════════════════════════════════════════════════ */
.ust-root { --accent: #2F5FD0; background: var(--bg); }
body[data-ds-dark-theme] .ust-root { --accent: #6E8BFF; }

.ust-page {
	padding: 32px max(24px, calc((100% - 1200px) / 2)) 48px;
	display: flex; flex-direction: column; gap: 20px;
	background: var(--bg);
}
/* 固定高度面板里，区块一律不许被 flex 压缩：内容超高就滚动。
   窗口指标卡带 overflow:hidden，少了这条会被压成 0 高（只剩一条边线）。 */
.ust-page > * { flex: 0 0 auto; }

/* —— 页头：标题先行，范围选择器做成控件 —— */
.ust-header.ust-hero {
	display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between;
	gap: 18px 28px; padding: 2px 0 4px;
}
.ust-hero-copy { min-width: 0; }
.ust-page-title {
	font-family: "Segoe UI Variable Display", "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
	font-size: 32px; font-weight: 680; line-height: 1.08; letter-spacing: -.028em;
}
.ust-hero-sub { margin-top: 9px; font-size: 13px; line-height: 1.5; color: var(--muted); }
.ust-rangebox { padding: 4px; border: 1px solid var(--rule); border-radius: 11px; background: var(--surface); }
.ust-tabs { gap: 2px; }
.ust-tab { padding: 6px 12px; border-radius: 7px; font-size: 12px; font-weight: 600; }
.ust-tab.active { background: var(--ink); color: var(--surface); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .08); }
body[data-ds-dark-theme] .ust-tab.active { background: #2A2F38; color: #FFFFFF; }
.ust-custom { margin-top: 10px; }

/* —— 顶部指标：累计 Token 是主角，占两格；其余四张做辅助读数 —— */
.ust-kpis { grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; }
.ust-kpis .ust-metric {
	position: relative; min-width: 0;
	border: 1px solid var(--rule); border-radius: 14px;
	background: var(--surface); padding: 16px 18px;
}
.ust-kpis .ust-metric:first-child { grid-column: span 2; padding: 18px 22px; }
.ust-kpis .ust-metric:first-child .ust-metric-value { margin-top: 12px; font-size: 38px; }
.ust-kpis .ust-metric-label { font-size: 11.5px; letter-spacing: .01em; color: var(--muted); }
.ust-kpis .ust-metric-value { margin-top: 10px; font-size: 27px; font-weight: 660; letter-spacing: -.02em; }
.ust-kpis .ust-metric-value.is-text { font-size: 18px; }
.ust-kpis .ust-metric-sub { margin-top: 5px; font-size: 11.5px; color: var(--faint); }

/* —— 窗口指标：一张卡里的六格读数 —— */
.ust-window {
	grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 0;
	padding: 0; border: 1px solid var(--rule); border-radius: 14px;
	background: var(--surface); overflow: hidden;
}
.ust-window .ust-metric { border-top: 0; border-right: 1px solid var(--rule); padding: 13px 18px; background: transparent; }
.ust-window .ust-metric:last-child { border-right: 0; }
.ust-window .ust-metric-label { font-size: 11.5px; color: var(--muted); }
.ust-window .ust-metric-value { margin-top: 4px; font-size: 18px; }
.ust-window .ust-metric-value.is-text { font-size: 14px; }
.ust-window .ust-metric-sub { font-size: 11px; color: var(--faint); }

/* —— 图表卡 —— */
.ust-block {
	background: var(--card); border: 1px solid var(--rule); border-radius: 16px;
	padding: 22px 24px; gap: 0;
}
/* 日历热力图不做卡片：做成两条细线之间的“日历带”，和下面的卡片区分开 */
.ust-block.ust-calendar {
	background: transparent; border: 0;
	border-top: 1px solid var(--rule); border-bottom: 1px solid var(--rule);
	border-radius: 0; padding: 22px 2px;
}
.ust-block-head { margin-bottom: 14px; }
.ust-h2 { font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
.ust-block .ust-sub { font-size: 12px; line-height: 1.5; color: var(--faint); }
.ust-plot svg { border-radius: 8px; }
.ust-warn {
	border: 1px solid var(--rule); border-radius: 12px; background: var(--surface);
	padding: 12px 16px;
}

/* —— 图例与模型清单 —— */
.ust-legend { margin-top: 10px; }
.ust-legend-item { padding: 2px 4px; border-radius: 6px; font-size: 12px; color: var(--muted); }
.ust-legend-item:hover { background: var(--hover); color: var(--ink); }
.ust-models { gap: 2px; margin-top: 4px; }
.ust-model { padding: 9px 10px; border-bottom: 0; border-radius: 8px; position: relative; overflow: hidden; }
.ust-model:hover { background: var(--hover); }
.ust-model.is-selected { background: var(--hover); box-shadow: inset 2px 0 0 var(--accent); }
.ust-model.is-pickable { border-radius: 8px; }
.ust-model-bar { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 0; opacity: .07; pointer-events: none; }
body[data-ds-dark-theme] .ust-model-bar { opacity: .13; }
.ust-model-name, .ust-model-row { position: relative; z-index: 1; }
.ust-model-name { font-size: 12.5px; }
.ust-model-sub, .ust-model-val { font-size: 12px; color: var(--muted); }
.ust-model-val { color: var(--ink); }
.ust-donut-center .num { font-size: 24px; }

/* —— 下钻明细 —— */
.ust-drill { gap: 12px; }
.ust-drill-head { gap: 10px 14px; }
.ust-drill-back { min-height: 32px; }
.ust-search {
	background: var(--bg); border: 1px solid var(--rule); border-radius: 9px;
	padding: 7px 12px; font-size: 12px; color: var(--ink);
}
.ust-search:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.ust-drill-row { padding: 12px; margin: 0 -12px; border-bottom: 1px solid var(--rule); border-radius: 10px; }
.ust-drill-row:hover { background: var(--hover); }
.ust-drill-row:last-child { border-bottom: 0; }
.ust-buckets { gap: 10px; }
.ust-bucket { background: var(--bg); border: 1px solid var(--rule); border-radius: 10px; padding: 10px 12px; }

/* —— 更新条与页脚 —— */
.ust-update { border-radius: 14px; padding: 18px 20px; }
.ust-footer { border-top: 1px solid var(--rule); padding-top: 14px; margin-top: 4px; }
.ust-placeholder { padding: 28px 0; }

@media (max-width: 980px) {
	.ust-page { padding: 26px 24px 40px; }
	.ust-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.ust-kpis .ust-metric:first-child { grid-column: span 2; }
	.ust-kpis .ust-metric:first-child .ust-metric-value { font-size: 34px; }
	.ust-window { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; background: var(--surface); padding: 0; }
	.ust-window .ust-metric { border: 0; border-right: 1px solid var(--rule); border-bottom: 1px solid var(--rule); background: transparent; }
	.ust-window .ust-metric:nth-child(3n) { border-right: 0; }
	.ust-window .ust-metric:nth-child(n+4) { border-bottom: 0; }
}

@media (max-width: 680px) {
	.ust-page { padding: 22px 18px 34px; gap: 16px; }
	.ust-page-title { font-size: 28px; }
	.ust-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
	.ust-kpis .ust-metric { padding: 14px; }
	.ust-kpis .ust-metric:first-child { padding: 16px; }
	.ust-kpis .ust-metric:first-child .ust-metric-value { font-size: 30px; }
	.ust-kpis .ust-metric-value { font-size: 23px; }
	.ust-window { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.ust-window .ust-metric { border-right: 1px solid var(--rule); border-bottom: 1px solid var(--rule); }
	.ust-window .ust-metric:nth-child(3n) { border-right: 1px solid var(--rule); }
	.ust-window .ust-metric:nth-child(2n) { border-right: 0; }
	.ust-window .ust-metric:nth-child(n+4) { border-bottom: 1px solid var(--rule); }
	.ust-window .ust-metric:nth-child(n+5) { border-bottom: 0; }
	.ust-block { padding: 16px; border-radius: 14px; }
	.ust-block.ust-calendar { padding: 18px 0; border-radius: 0; }
	.ust-header.ust-hero { align-items: flex-start; }
	.ust-rangebox { width: 100%; }
	.ust-drill-back { min-height: 44px; padding: 10px 0; }
	.ust-search { flex-basis: 100%; }
}

@media (max-width: 420px) {
	.ust-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
	.ust-window { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.ust-kpis .ust-metric { padding: 12px; }
	.ust-kpis .ust-metric:first-child .ust-metric-value { font-size: 28px; }
	.ust-kpis .ust-metric-value { font-size: 21px; }
	.ust-kpis .ust-metric-value.is-text { font-size: 14px; }
	.ust-kpis .ust-metric-sub { font-size: 10px; }
	.ust-page { padding: 18px 14px 28px; }
	.ust-page-title { font-size: 23px; }
	.ust-hero-sub { font-size: 11.5px; }
}

`;

		// ---------- 数据辅助 ----------
		const totalOf = (d) => (d ? d.total : 0);
		const turnsOf = (d) => (d ? d.turns : 0);
		function calcStats(days, wnd) {
			const list = fillDays(days, wnd);
			const total = list.reduce((s, d) => s + totalOf(d), 0);
			const turns = list.reduce((s, d) => s + turnsOf(d), 0);
			const activeDays = list.filter((d) => totalOf(d) > 0).length;
			return { total, turns, activeDays };
		}
		// 尾部模型并入「其他」：颜色才能落在阶梯上，且图例不爆
		function foldModels(list, n = 4) {
			const sorted = [...list].sort((a, b) => b.total - a.total);
			if (sorted.length <= n + 1) return sorted.map((m, i) => ({ ...m, rank: i }));
			const head = sorted.slice(0, n).map((m, i) => ({ ...m, rank: i }));
			const tail = sorted.slice(n);
			head.push({
				model: "其他 " + tail.length + " 个模型",
				total: tail.reduce((s, m) => s + m.total, 0),
				children: tail,
				rank: n,
			});
			return head;
		}
		function modelTotalsIn(days, wnd) {
			const m = new Map();
			fillDays(days, wnd).forEach((d) => (d.byModel || []).forEach((x) => m.set(x.model, (m.get(x.model) || 0) + x.total)));
			return [...m.entries()].map(([model, total]) => ({ model, total }));
		}

		// ---------- 指标 ----------
		function Metric({ icon, label, value, sub, text }) {
			return element("div", { className: "ust-metric" },
				element("div", { className: "ust-metric-label" }, icon, element("span", null, label)),
				element("div", { className: "ust-metric-value" + (text ? " is-text" : "") }, value),
				sub ? element("div", { className: "ust-metric-sub" }, sub) : null,
			);
		}

		function SummaryMetrics({ summary }) {
			const s = summary || {};
			return element("div", { className: "ust-metrics ust-kpis" },
				element(Metric, { icon: element(IconToken), label: "累计 Token", value: fmtLarge(s.totalTokens), sub: fmtFull(s.totalTokens || 0) }),
				element(Metric, { icon: element(IconBolt), label: "单日峰值", value: fmtLarge(s.peakDayTokens), sub: "历史最高一天" }),
				element(Metric, { icon: element(IconChat), label: "最长会话", value: fmtDuration(s.longestSessionMs), sub: "单个会话持续最久", text: true }),
				element(Metric, { icon: element(IconCalendar), label: "当前连续", value: String(s.currentStreak || 0) + " 天", sub: "有用量的连续天" }),
				element(Metric, { icon: element(IconTrend), label: "最长连续", value: String(s.longestStreak || 0) + " 天", sub: "历史最长连续" }),
			);
		}

		// ---------- 提示框（跟随鼠标，边界内翻转） ----------
		function useTip() {
			const [tip, setTip] = react.useState(null);
			const place = (e, node) => {
				const W = 260, H = 150;
				let x = e.clientX + 14, y = e.clientY + 14;
				if (x + W > window.innerWidth) x = e.clientX - W - 14;
				if (y + H > window.innerHeight) y = e.clientY - H - 14;
				if (x < 8) x = 8;
				if (y < 8) y = 8;
				setTip({ node, x, y });
			};
			const clear = () => setTip(null);
			const el = tip ? element("div", { className: "ust-tip", style: { left: tip.x + "px", top: tip.y + "px" } }, tip.node) : null;
			return [place, clear, el];
		}

		// ---------- 1) 活跃分布 ----------
		// 日历点阵：一格一天，点面积 = 当天用量（sqrt 换算，面积才与数值成正比）
		const HEAT_MODES = [
			{ id: "daily", label: "每日" },
			{ id: "weekly", label: "每周" },
			{ id: "cumulative", label: "累计" },
		];
		const WD = ["日", "一", "二", "三", "四", "五", "六"];

		function Heatmap({ days, window: wnd }) {
			const [mode, setMode] = react.useState("daily");
			const [boxRef, boxW] = useMeasure();
			const [placeTip, clearTip, tipEl] = useTip();
			const scrollRef = react.useRef(null);

			// 视窗：数据首日到今天，最少 30 天，最多 365 天
			const model = react.useMemo(() => {
				const map = new Map();
				(days || []).forEach((d) => map.set(d.date, d));
				const today = new Date();
				today.setHours(0, 0, 0, 0);
				let start = new Date(today);
				start.setDate(start.getDate() - 29);
				const keys = ((wnd && wnd.dateKeys) || []).filter(Boolean).sort();
				if (keys.length) {
					const first = new Date(keys[0] + "T00:00:00");
					if (!Number.isNaN(first.getTime()) && first < start) start = first;
				}
				const floorDate = new Date(today);
				floorDate.setDate(floorDate.getDate() - 364);
				if (start < floorDate) start = floorDate;
				// 首列对齐周日
				const gridStart = new Date(start);
				gridStart.setDate(gridStart.getDate() - gridStart.getDay());

				const cumMap = new Map();
				let cum = 0;
				(days || []).forEach((d) => { cum += totalOf(d); cumMap.set(d.date, cum); });

				const cells = [];
				const weeks = new Map();
				let maxDay = 0, maxCum = 0, peak = null;
				for (let cur = new Date(gridStart); cur <= today; cur.setDate(cur.getDate() + 1)) {
					const key = dateKey(cur);
					const day = map.get(key);
					const total = totalOf(day);
					if (cumMap.has(key)) cum = cumMap.get(key);
					const col = Math.round((cur - gridStart) / 86400000 / 7);
					const cell = { key, col, row: cur.getDay(), total, cum, turns: turnsOf(day), month: cur.getMonth() + 1, dom: cur.getDate(), idx: cells.length };
					cells.push(cell);
					if (total > maxDay) { maxDay = total; peak = cell; }
					if (cum > maxCum) maxCum = cum;
					// 每周档：同一「周列」(col 相同) 即同一周，按列号分桶
					const wk = col;
					let bucket = weeks.get(wk);
					if (!bucket) { bucket = { col, total: 0, first: key, last: key }; weeks.set(wk, bucket); }
					bucket.total += total;
					bucket.last = key;
					if (cur.getDate() === 1) bucket.mark = cur.getMonth() + 1;
				}
				const weekCells = [...weeks.values()];
				let maxWeek = 0;
				weekCells.forEach((w) => { if (w.total > maxWeek) maxWeek = w.total; });
				const cols = Math.max(1, ...cells.map((c) => c.col + 1), ...weekCells.map((w) => w.col + 1));
				const dayLevels = quantileThresholds(cells.map((c) => c.total));
				const cumLevels = quantileThresholds(cells.map((c) => c.cum));
				const weekLevels = quantileThresholds(weekCells.map((w) => w.total));
				return { cells, cols, maxDay, maxCum, weekCells, maxWeek, peak, today, dayLevels, cumLevels, weekLevels };
			}, [days, wnd]);

			const isWeekly = mode === "weekly";
			const isCum = mode === "cumulative";
			const maxVal = isCum ? model.maxCum : model.maxDay;
			const maxWk = model.maxWeek;

			// 窗口 ≤ 70 天：单行点阵（窄面板里最省空间、点最大）；
			// 更长：7 行日历（列 = 周，行 = 星期），列多时横向滚动。
			const singleRow = !isWeekly && model.cells.length <= 70;
			const rows = (isWeekly || singleRow) ? 1 : 7;
			const nCols = isWeekly ? model.weekCells.length : (singleRow ? model.cells.length : model.cols);
			const PAD_L = rows === 1 ? 6 : 26, PAD_T = 26, PAD_B = 30;
			const avail = Math.max(180, boxW - PAD_L - 6);
			const cap = rows === 1 ? (isWeekly ? 26 : 34) : 17;
			const floor = rows === 1 ? 9 : 11; // 单行档可压到 9px，优先一屏放下
			const pitch = Math.max(floor, Math.min(cap, avail / Math.max(1, nCols)));
			const gridW = nCols * pitch;
			const W = Math.max(boxW, PAD_L + gridW + 6);
			const H = PAD_T + rows * pitch + PAD_B;
			const scrolls = W > boxW + 2;
			// 整页很宽时点阵按上限撑到 34px 后居中，不贴着左边留一大片空白
			const offsetX = scrolls ? 0 : Math.max(0, Math.round((W - PAD_L - gridW - 6) / 2));
			// 单行档：点按序号排；7 行档：点按周列 × 星期行
			const colOf = (c) => (isWeekly ? c.col : (singleRow ? c.idx : c.col));
			const rowOf = (c) => (isWeekly || singleRow ? 0 : c.row);

			react.useEffect(() => {
				const el = scrollRef.current;
				if (el && scrolls) requestAnimationFrame(() => { el.scrollLeft = el.scrollWidth; });
			}, [mode, scrolls, model]);

			// 交互命中格：每格一个透明矩形铺满 pitch×pitch。
			// 圆点半径受 pitch 限制做不到 ≥7px 又不互相重叠，矩形可无缝铺满 = 无死角、零重叠
			const hitCell = (col, row, key, title, body) => element("rect", {
				key, className: "ust-hitcell",
				x: PAD_L + offsetX + col * pitch, y: PAD_T + row * pitch, width: pitch, height: pitch,
				onMouseEnter: (e) => placeTip(e, element("div", null,
					element("div", { className: "ust-tip-title" }, title),
					element("div", { className: "ust-tip-body" }, body),
				)),
				onMouseLeave: clearTip,
			});
			// 半径上限 = 间距的 42%：相邻点直径不超过间距，永不重叠
			const rMax = pitch * 0.42;
			// 最小可见半径：在命中格面积 ≥ 最小点 4 倍的前提下尽量放大（窄面板自动收小）
			const rMin = Math.max(2.4, Math.min(3.2, pitch * 0.27));
			const rOf = (v, max) => (v > 0 && max > 0 ? Math.max(Math.min(rMin, rMax), Math.sqrt(v / max) * rMax) : 0);
			const cx = (col) => PAD_L + offsetX + col * pitch + pitch / 2;
			const cy = (row) => PAD_T + row * pitch + pitch / 2;

			const marks = [];
			if (isWeekly) {
				model.weekCells.forEach((w, i) => {
					const x = cx(i), y = cy(0);
					const title = fmtDayLabel(w.first) + " 至 " + fmtDayLabel(w.last);
					if (!(w.total > 0)) {
						marks.push(element("circle", { key: "q" + i, className: "ust-dot-quiet", cx: x, cy: y, r: 1.4 }));
					} else {
						marks.push(element("circle", { key: "w" + i, className: qF(qLevel(w.total, model.weekLevels)), cx: x, cy: y, r: rOf(w.total, maxWk) }));
					}
					marks.push(hitCell(i, 0, "h" + i, title, w.total > 0 ? fmtFull(w.total) + " tokens" : "当周无用量"));
					// 日期标签放在点带下方，不与点重叠
					if (i % 4 === 0) marks.push(element("text", { key: "wl" + i, className: "ust-axis", x: x, y: cy(0) + rMax + 13, textAnchor: "middle" }, fmtDayLabel(w.first).replace(" ", "")));
				});
			} else {
				model.cells.forEach((c, i) => {
					const x = cx(colOf(c)), y = cy(rowOf(c));
					const v = isCum ? c.cum : c.total;
					if (v > 0) {
						marks.push(element("circle", { key: "d" + i, className: qF(qLevel(v, isCum ? model.cumLevels : model.dayLevels)), cx: x, cy: y, r: rOf(v, maxVal) }));
					} else {
						marks.push(element("circle", { key: "q" + i, className: "ust-dot-quiet", cx: x, cy: y, r: 1.4 }));
					}
					// 视觉点不绑事件，交互统一交给命中格
					const body = isCum
						? "累计 " + fmtFull(c.cum) + " tokens"
						: (v > 0 ? fmtFull(c.total) + " tokens · " + c.turns + " 轮" : "当日无用量");
					marks.push(hitCell(colOf(c), rowOf(c), "h" + i, fmtDayLabel(c.key), body));
				});
			}

			// 星期轴（周日在上）
			const wdAxis = (isWeekly || singleRow) ? null : WD.map((lab, k) =>
				k % 2 === 0 ? element("text", { key: "wd" + k, className: "ust-axis", x: PAD_L - 8, y: cy(k) + 4, textAnchor: "end" }, lab) : null);

			// 月份标（该列含 1 号）
			const marks2 = (isWeekly ? model.weekCells : model.cells)
				.filter((c) => (isWeekly ? c.mark : (singleRow ? (c.dom === 1 || c.idx % 5 === 0) : c.dom === 1)))
				.map((c, i) => {
					const x = cx(isWeekly ? c.col : (singleRow ? c.idx : c.col));
					return element("g", { key: "m" + i },
						element("text", { className: "ust-axis", x: x, y: PAD_T - 9, textAnchor: "middle" }, singleRow ? (c.dom === 1 ? c.month + "月" : c.dom + "日") : (c.mark || c.month) + "月"),
						element("line", { className: "ust-floor-tick", x1: x, y1: PAD_T - 5, x2: x, y2: PAD_T - 2 }),
					);
				});

			// 峰值标注（仅每日档，且不与月份标冲突）
			// 峰值标注：默认放点的下方（上方是日期轴）；贴底时改放上方
			const peakMark = (!isWeekly && !isCum && model.peak && model.peak.total > 0)
				? (() => {
					const x = cx(colOf(model.peak)), y = cy(rowOf(model.peak)), r = rOf(model.peak.total, maxVal);
					const below = y + r + 16 <= H - 4;
					const ty = below ? y + r + 13 : y - r - 8;
					return element("g", null,
						element("circle", { className: "ust-peak-ring", cx: x, cy: y, r: r + 4 }),
						element("text", {
							className: "ust-callout", x: x, y: ty,
							textAnchor: x > W - 60 ? "end" : x < 60 ? "start" : "middle",
						}, "峰值 " + fmtLarge(model.peak.total)),
					);
				})()
				: null;

			const caption = isWeekly
				? "一点 = 一周，点面积 = 当周 Token，小点 = 当周无用量"
				: isCum
					? "一点 = 一天，点面积 = 累计 Token，小点 = 当日无用量"
					: "一点 = 一天，点面积 = 当日 Token，小点 = 当日无用量";

			return element("div", { className: "ust-block ust-calendar" },
				element("div", { className: "ust-block-head" },
					element("div", null,
						element("h2", { className: "ust-h2" }, "活跃分布"),
						element("div", { className: "ust-sub" }, caption),
						element("div", { className: "ust-scale" },
							element("span", { className: "ust-scale-lab" }, "少"),
							element("span", { className: "ust-scale-sw ust-qb1" }),
							element("span", { className: "ust-scale-sw ust-qb2" }),
							element("span", { className: "ust-scale-sw ust-qb3" }),
							element("span", { className: "ust-scale-lab" }, "多"),
						),
					),
					element("div", { className: "ust-tabs", role: "tablist" },
						HEAT_MODES.map((m) => element("span", {
							key: m.id, role: "tab", "aria-selected": mode === m.id,
							className: "ust-tab" + (mode === m.id ? " active" : ""),
							onClick: () => setMode(m.id),
						}, m.label)),
					),
				),
				element("div", { ref: boxRef },
					element("div", { className: "ust-plot" + (scrolls ? " is-scroll" : ""), ref: scrollRef },
						boxW > 0 ? element("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "活跃分布热力图" },
							wdAxis, marks2, marks, peakMark,
						) : null,
					),
				),
				scrolls ? element("div", { className: "ust-src", style: { marginTop: 8 } }, "← 左右滑动查看完整时间轴") : null,
				tipEl,
			);
		}

		// ---------- 2) 用量趋势 ----------
		// 一条线 = 一个模型，圆点 = 当天用量，峰值直接标数
		function Trend({ days, window: wnd }) {
			const [boxRef, boxW] = useMeasure();
			const [hidden, setHidden] = react.useState({});
			const [hover, setHover] = react.useState(null);
			const [placeTip, clearTip, tipEl] = useTip();
			const scrollRef = react.useRef(null);

			const isHour = (wnd.dateKeys || []).length === 1;
			const singleDate = isHour ? wnd.dateKeys[0] : null;
			const dayList = fillDays(days, wnd);
			const singleDay = dayList[0] || null;
			const hourMap = new Map((isHour && singleDay && Array.isArray(singleDay.hours) ? singleDay.hours : []).map((h) => [h.hour, h]));
			const xData = isHour
				? Array.from({ length: 24 }, (_, h) => hourMap.get(h) || { hour: h, total: 0, byModel: [] })
				: dayList;
			const xLabel = (d) => (isHour ? String(d.hour).padStart(2, "0") + ":00" : fmtDayLabel(d.date));

			// 窄面板里线太多会糊成一团：按宽度决定显示几条
			const series = react.useMemo(() => foldModels(modelTotalsIn(days, wnd), (boxW || 400) < 520 ? 4 : 5), [days, wnd, boxW]);
			const values = react.useMemo(() => xData.map((d) => {
				const by = d.byModel || [];
				const vals = series.map((s) => {
					if (s.children) return s.children.reduce((acc, c) => acc + ((by.find((x) => x.model === c.model) || {}).total || 0), 0);
					return (by.find((x) => x.model === s.model) || {}).total || 0;
				});
				return { total: vals.reduce((a, b) => a + b, 0), vals };
			}), [xData, series]);

			const visible = series.map((s) => !hidden[s.model]);
			const visTotals = values.map((v) => v.vals.reduce((a, b, i) => a + (visible[i] ? b : 0), 0));
			const peakTotal = Math.max(1, ...visTotals);

			const N = xData.length || 1;
			// 极窄容器压缩左右留白，保证 svg 不超容器宽（避免横向溢出）
			const narrow = (boxW || 400) < 380;
			const PAD_L = narrow ? 30 : 40, PAD_R = narrow ? 6 : 10, PAD_T = 20, PAD_B = 34;
			const avail = Math.max(120, boxW - PAD_L - PAD_R);
			const step = N > 1 ? avail / (N - 1) : 0;
			// 单点太挤时横向滚动，保证点间距不小于 9px
			const minStep = isHour ? 14 : (narrow ? 7.5 : 9);
			const needScroll = step > 0 && step < minStep;
			let plotW = needScroll ? (N - 1) * minStep : avail;
			// 不滚动时必须严丝合缝落在容器内（避免 1–2px 溢出触发横向滚动条）
			if (!needScroll) plotW = Math.max(80, Math.min(plotW, (boxW || 400) - PAD_L - PAD_R));
			const W = PAD_L + plotW + PAD_R;
			const H = (boxW || 400) < 520 ? 168 : 200;
			const baseY = H - PAD_B;
			const topY = PAD_T;
			const x = (i) => PAD_L + (needScroll ? i * minStep : i * (plotW / Math.max(1, N - 1)));
			const y = (v) => baseY - (v / peakTotal) * (baseY - topY);

			// Y 轴：0 与峰值两档刻度，避免密集小字
			const grid = [
				element("line", { key: "g0", className: "ust-grid", x1: PAD_L, y1: topY, x2: PAD_L + plotW, y2: topY }),
				element("line", { key: "g1", className: "ust-baseline", x1: PAD_L, y1: baseY, x2: PAD_L + plotW, y2: baseY }),
				element("text", { key: "t0", className: "ust-axis", x: PAD_L - 7, y: topY + 4, textAnchor: "end" }, fmtLarge(peakTotal)),
				element("text", { key: "t1", className: "ust-axis", x: PAD_L - 7, y: baseY + 4, textAnchor: "end" }, "0"),
			];

			// X 轴标签：首、尾、中间均匀 3 个，共 5 个
			const labelEvery = narrow ? Math.max(1, Math.ceil(N / 3)) : Math.max(1, Math.ceil(N / 5));
			const labelIdx = N <= 1 ? [0] : (() => {
				const set = new Set([0, N - 1]);
				for (let i = labelEvery; i < N - 1; i += labelEvery) set.add(i);
				return [...set].sort((a, b) => a - b);
			})();
			const xAxis = labelIdx.map((i) => element("text", {
				key: "x" + i, className: "ust-axis", x: x(i), y: baseY + 20, textAnchor: i === 0 ? "start" : i === N - 1 ? "end" : "middle",
			}, xLabel(xData[i])));

			// 峰值点
			let peakIdx = 0, peakVal = -1;
			visTotals.forEach((v, i) => { if (v > peakVal) { peakVal = v; peakIdx = i; } });

			const lines = series.map((s, k) => {
				if (!visible[k]) return null;
				const pts = values.map((v, i) => x(i) + " " + y(v.vals[k]));
				const dotR = (boxW || 400) < 520 ? 3 : 2.6;
				const dots = values.map((v, i) => (v.vals[k] > 0
					? element("circle", { key: "d" + i, className: cF(s.rank) + " ust-dot", cx: x(i), cy: y(v.vals[k]), r: dotR })
					: null));
				return element("g", { key: s.model },
					element("path", { className: cS(s.rank) + " ust-hair", d: "M" + pts.join(" L ") }),
					dots,
				);
			});

			// 峰值标注：优先放点下方（避开顶部 Y 轴刻度），贴底则放上方
			const peakMark = peakVal > 0 ? (() => {
				const py = y(peakVal);
				const below = py + 20 <= baseY - 2;
				return element("g", null,
					element("circle", { className: "ust-peak-ring", cx: x(peakIdx), cy: py, r: 6 }),
					element("text", {
						className: "ust-callout", x: x(peakIdx), y: below ? py + 20 : py - 11,
						textAnchor: peakIdx === 0 ? "start" : peakIdx === N - 1 ? "end" : "middle",
					}, fmtLarge(peakVal)),
				);
			})() : null;

			const onMove = (e) => {
				if (!boxW) return;
				const rect = e.currentTarget.getBoundingClientRect();
				const sc = scrollRef.current ? scrollRef.current.scrollLeft : 0;
				const local = e.clientX - rect.left + sc;
				const i = needScroll
					? Math.max(0, Math.min(N - 1, Math.round((local - PAD_L) / minStep)))
					: Math.max(0, Math.min(N - 1, Math.round(((local - PAD_L) / plotW) * (N - 1))));
				setHover(i);
				const rows = series.map((s, k) => visible[k]
					? element("div", { key: s.model, className: "ust-tip-row" },
						element("span", { className: "ust-tip-key" },
							element("span", { className: "ust-tip-swatch", style: { background: cVar(s.rank) } }),
							element("span", null, s.model)),
						element("span", { className: "ust-tip-val" }, fmtFull(values[i].vals[k])))
					: null);
				placeTip(e, element("div", null,
					element("div", { className: "ust-tip-title" }, (isHour ? fmtDayLabel(singleDate) + " " : "") + xLabel(xData[i])),
					element("div", { className: "ust-tip-body" }, fmtFull(visTotals[i]) + " tokens · " + fmtLarge(visTotals[i])),
					rows,
				));
			};

			return element("div", { className: "ust-block" },
				element("div", { className: "ust-block-head" },
					element("div", null,
						element("h2", { className: "ust-h2" }, isHour ? "按小时的用量分布" : "用量趋势"),
						element("div", { className: "ust-sub" }, "一条线 = 一个模型，圆点 = 当期用量，颜色 = 模型"),
					),
					element("div", { className: "ust-sub" }, wnd.label),
				),
				element("div", { ref: boxRef },
					element("div", { className: "ust-plot" + (needScroll ? " is-scroll" : ""), ref: scrollRef },
						boxW > 0 ? element("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "用量趋势折线图" },
							grid, xAxis, lines, peakMark,
							hover !== null && element("line", { className: "ust-cursor", x1: x(hover), y1: topY, x2: x(hover), y2: baseY }),
							element("rect", { className: "ust-hit", x: 0, y: 0, width: W, height: H, onMouseMove: onMove, onMouseLeave: () => { setHover(null); clearTip(); } }),
						) : null,
					),
				),
				element("div", { className: "ust-legend" },
					series.map((s) => element("span", {
						key: s.model,
						className: "ust-legend-item",
						style: { opacity: hidden[s.model] ? 0.4 : 1 },
						onClick: () => setHidden((h) => ({ ...h, [s.model]: !h[s.model] })),
						role: "button", tabIndex: 0,
					},
						element("span", { className: "ust-legend-dot " + cB(s.rank) }),
						element("span", null, s.model),
					)),
				),
				tipEl,
			);
		}

		// ---------- 3) 模型用量 ----------
		// 一刻度 = 1%，段内刻度同色，段名与数值由下方列表承担（窄容器不放外圈标签）
		// 列表是下钻入口：点一行 = 用这个「精确模型 ID」看项目明细。
		// 折叠行「其他 N 个模型」本身不是模型，点它只展开子模型选择器，绝不拿折叠标签去查明细。
		function Donut({ days, window: wnd, wide, onSelectModel, selectedModel }) {
			const [boxRef, boxW] = useMeasure();
			const [active, setActive] = react.useState(null);
			const [otherOpen, setOtherOpen] = react.useState(false);
			const [placeTip, clearTip, tipEl] = useTip();

			const pick = (model) => {
				if (typeof onSelectModel === "function" && model) onSelectModel(model);
			};
			const keyActivate = (fn) => (e) => {
				if (!e) return;
				if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") { e.preventDefault(); fn(); }
			};

			const list = modelTotalsIn(days, wnd);
			const sum = list.reduce((s, m) => s + m.total, 0);
			const segs = foldModels(list, 5);
			const TICKS = 100;
			let used = 0;
			const counts = segs.map((m) => {
				const t = sum > 0 ? Math.round((m.total / sum) * TICKS) : 0;
				used += t;
				return t;
			});
			if (sum > 0 && counts.length) counts[0] += TICKS - used;

			const SIZE = Math.max(140, Math.min(176, boxW || 168));
			const CX = SIZE / 2, CY = SIZE / 2;
			const R = SIZE / 2 - 20;
			const C = SIZE / 2;

			// 极坐标：0° 指向 12 点，顺时针
			const pol = (r, deg) => {
				const a = (deg - 90) * Math.PI / 180;
				return [CX + r * Math.cos(a), CY + r * Math.sin(a)];
			};
			// 环形扇区：内外两段弧 + 两条径向边
			const annulus = (d0, d1, r0, r1) => {
				const [ax0, ay0] = pol(r0, d0), [ax1, ay1] = pol(r0, d1);
				const [bx1, by1] = pol(r1, d1), [bx0, by0] = pol(r1, d0);
				const big = d1 - d0 > 180 ? 1 : 0;
				return "M" + ax0 + " " + ay0 + " A" + r0 + " " + r0 + " 0 " + big + " 1 " + ax1 + " " + ay1 +
					" L" + bx1 + " " + by1 + " A" + r1 + " " + r1 + " 0 " + big + " 0 " + bx0 + " " + by0 + " Z";
			};
			const TIP_MAX = 15; // 刻度最长 9 + 6
			const ticks = [];
			const hitBands = [];
			let acc = 0;
			segs.forEach((s, si) => {
				const n = counts[si];
				for (let k = 0; k < n; k++) {
					const idx = acc + k;
					const a = (idx * 3.6 - 90) * Math.PI / 180;
					const len = 9 + rnd(idx + 1, si + 2) * 6;
					// 视觉刻度不绑事件：缝隙处会丢命中，统一交给下面的扇区
					ticks.push(element("line", {
						key: "t" + idx,
						className: cS(s.rank) + " ust-tick",
						x1: CX + R * Math.cos(a), y1: CY + R * Math.sin(a),
						x2: CX + (R + len) * Math.cos(a), y2: CY + (R + len) * Math.sin(a),
					}));
					if (idx % 10 === 0) {
						ticks.push(element("circle", { key: "m" + idx, className: "ust-tickmark", cx: CX + (R - 6) * Math.cos(a), cy: CY + (R - 6) * Math.sin(a), r: 1.2 }));
					}
				}
				if (n > 0) {
					// 命中扇区：从本段第一刻中心到末刻中心，左右各扩半格 = 整圈无缝
					const tip = element("div", null,
						element("div", { className: "ust-tip-title" }, s.model),
						element("div", { className: "ust-tip-body" }, fmtFull(s.total) + " tokens · " + (sum > 0 ? (s.total / sum * 100).toFixed(1) : "0") + "%"),
						s.children ? element("div", { className: "ust-tip-body" }, "含 " + s.children.map((c) => c.model).join("、")) : null,
					);
					const show = (e) => { setActive(s.model); placeTip(e, tip); };
					hitBands.push(element("path", {
						key: "hb" + si, className: "ust-hitband",
						d: annulus((acc - 0.5) * 3.6, (acc + n - 0.5) * 3.6, R - 5, R + TIP_MAX + 6),
						onMouseEnter: show, onMouseMove: show,
						onMouseLeave: () => { setActive(null); clearTip(); },
					}));
				}
				acc += n;
			});

			return element("div", { className: "ust-block" },
				element("div", { className: "ust-block-head" },
					element("div", null,
						element("h2", { className: "ust-h2" }, "模型用量"),
						element("div", { className: "ust-sub" }, "一刻度 = 1%，每 10 刻一枚锚点，颜色 = 模型"),
					),
					element("div", { className: "ust-sub" }, wnd.label),
				),
				element("div", { ref: boxRef },
					element("div", { className: "ust-donut-wrap" + (wide ? " is-wide" : "") },
						element("div", { className: "ust-donut", style: { width: SIZE + "px", height: SIZE + "px" } },
							element("svg", { viewBox: "0 0 " + SIZE + " " + SIZE, role: "img", "aria-label": "模型用量刻度环" }, ticks, hitBands),
							element("div", { className: "ust-donut-center" },
								element("div", { className: "num" }, fmtLarge(sum)),
								element("div", { className: "lab" }, "tokens"),
							),
						),
						element("ul", { className: "ust-models" },
							segs.flatMap((s) => {
								const folded = Array.isArray(s.children) && s.children.length > 0;
								const selected = !folded && selectedModel === s.model;
								const pct = sum > 0 ? Math.round((s.total / sum) * 100) : 0;
								const row = element("li", {
									key: s.model,
									className: "ust-model is-pickable" + (folded ? " is-fold" : "") + (selected ? " is-selected" : ""),
									style: { opacity: active && active !== s.model ? 0.45 : 1 },
									role: "button",
									tabIndex: 0,
									"aria-label": folded ? "展开其他 " + s.children.length + " 个模型" : "选择模型 " + s.model,
									"aria-expanded": folded ? (otherOpen ? "true" : "false") : undefined,
									"aria-current": selected ? "true" : undefined,
									onClick: () => (folded ? setOtherOpen((v) => !v) : pick(s.model)),
									onKeyDown: keyActivate(() => (folded ? setOtherOpen((v) => !v) : pick(s.model))),
									onMouseEnter: () => setActive(s.model),
									onMouseLeave: () => setActive(null),
								},
									element("span", { className: "ust-model-name" },
										element("span", { className: "ust-model-dot " + cB(s.rank) }),
										element("span", { title: s.children ? s.children.map((c) => c.model).join("、") : s.model }, s.model)),
									element("span", { className: "ust-model-row" },
										element("span", { className: "ust-model-sub" }, fmtLarge(s.total)),
										element("span", { className: "ust-model-val" }, pct + "%")),
									element("span", {
										className: "ust-model-bar " + cB(s.rank),
										style: { width: Math.max(0, Math.min(100, pct)) + "%" },
										"aria-hidden": "true",
									}),
								);
								if (!folded || !otherOpen) return [row];
								// 子模型：每个都是一个独立按钮，选中的是它自己的 ID
								const kids = element("li", { key: s.model + "-children", className: "ust-model-kids" },
									element("ul", { className: "ust-model-children" },
										s.children.map((c) => element("li", {
											key: c.model,
											className: "ust-model-child",
											role: "button",
											tabIndex: 0,
											"aria-label": "选择模型 " + c.model,
											onClick: () => pick(c.model),
											onKeyDown: keyActivate(() => pick(c.model)),
										},
											element("span", { className: "ust-model-child-name" }, c.model),
											element("span", { className: "ust-model-child-val" }, fmtLarge(c.total))))));
								return [row, kids];
							}),
						),
					),
				),
				tipEl,
			);
		}

		// ---------- 4) 明细下钻：模型 → 项目 → 会话 ----------
		// 明细永远按「已发布快照」取：generation 与 summary 同源，409 就先重取 summary 再重试一次。
		// 会话列表只读：没有打开/跳转原会话的入口（本功能是本地统计，不是会话导航器）。
		const DETAIL_PROJECTS = "/api/usage-stats/detail";
		const DETAIL_SESSIONS = "/api/usage-stats/detail/sessions";
		const BUCKET_FIELDS = [["输入", "input"], ["输出", "output"], ["缓存读", "cacheRead"], ["缓存写", "cacheWrite"]];
		// 与 DSH 0.2.2-rc.5「统计」页一致：缓存读 ÷（输入 + 缓存读 + 缓存写）。
		// 分母为 0 时未知，不把「没有提示词 token」误报成 0% 命中。
		function cacheHitPercent(row) {
			const input = Number(row && row.input) || 0;
			const read = Number(row && row.cacheRead) || 0;
			const write = Number(row && row.cacheWrite) || 0;
			const prompt = input + read + write;
			if (!(prompt > 0)) return "—";
			return (Math.min(1, read / prompt) * 100).toFixed(2) + "%";
		}
		const emptyDrill = () => ({ level: "models", model: null, projectKey: null, projectQuery: "", sessionQuery: "", offset: 0, expandedSessionId: null });
		const emptyProjects = () => ({ loading: false, rows: [], error: null });
		const emptySessions = () => ({ loading: false, loadingMore: false, rows: [], error: null, nextOffset: null, generation: null });
		// 会话行的稳定身份：翻页追加时用它去重，同一行绝不出现在列表里两次
		function sessionRowKeyOf(row) {
			if (!row || typeof row !== "object") return "";
			if (typeof row.id === "string" && row.id) return row.id;
			if (typeof row.label === "string" && row.label) return row.label;
			return "";
		}
		function mergeSessionRows(prev, next) {
			const seen = new Map();
			const out = [];
			for (const row of (Array.isArray(prev) ? prev : []).concat(Array.isArray(next) ? next : [])) {
				const key = sessionRowKeyOf(row);
				if (key) {
					if (seen.has(key)) {
						const at = seen.get(key);
						if (!out[at].title && row.title) out[at] = { ...out[at], title: row.title };
						continue;
					}
					seen.set(key, out.length);
				}
				out.push(row);
			}
			return out;
		}
		function applySessionTitles(rows, titles) {
			const map = titles && typeof titles === "object" ? titles : {};
			return rows.map((row) => {
				if (!row || typeof row !== "object") return row;
				const title = map[row.id];
				if (typeof title !== "string" || !title.trim()) return row;
				return { ...row, title: title.trim() };
			});
		}
		async function copyText(text) {
			if (typeof text !== "string" || !text) return false;
			try {
				if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
					await navigator.clipboard.writeText(text);
					return true;
				}
			} catch {
				// API 不可用或被拒绝：继续走已有的 textarea 回退，失败时仍返回 false。
			}
			let area = null;
			try {
				if (typeof document === "undefined" || !document.body || typeof document.createElement !== "function") return false;
				area = document.createElement("textarea");
				area.value = text;
				area.setAttribute("readonly", "");
				area.setAttribute("aria-hidden", "true");
				area.style.position = "fixed";
				area.style.left = "-9999px";
				area.style.top = "0";
				area.style.opacity = "0";
				document.body.appendChild(area);
				area.select();
				return typeof document.execCommand === "function" && document.execCommand("copy") === true;
			} catch {
				return false;
			} finally {
				if (area) { try { area.remove(); } catch { /* 清理失败不改变复制结果 */ } }
			}
		}
		function SessionName({ row }) {
			const [tipOpen, setTipOpen] = react.useState(false);
			const [copied, setCopied] = react.useState(false);
			const copyTimer = react.useRef(null);
			const mounted = react.useRef(false);
			const copySeq = react.useRef(0);
			const id = row && typeof row.id === "string" ? row.id : "";
			const display = row.title || row.label || id || "未知会话";
			const tipId = "ust-sess-tip-" + (sessionRowKeyOf(row) || "unknown").replace(/[^a-zA-Z0-9_-]/g, "-");
			react.useEffect(() => {
				mounted.current = true;
				return () => {
					mounted.current = false;
					copySeq.current += 1;
					if (copyTimer.current) clearTimeout(copyTimer.current);
					copyTimer.current = null;
				};
			}, []);
			const copy = async () => {
				const request = ++copySeq.current;
				if (copyTimer.current) clearTimeout(copyTimer.current);
				copyTimer.current = null;
				setCopied(false);
				const ok = await copyText(id);
				if (!mounted.current || request !== copySeq.current || !ok) return;
				setTipOpen(false);
				setCopied(true);
				if (copyTimer.current) clearTimeout(copyTimer.current);
				copyTimer.current = setTimeout(() => {
					copyTimer.current = null;
					if (mounted.current && request === copySeq.current) setCopied(false);
				}, 1600);
			};
			return element("span", {
				className: "ust-sess-name" + (tipOpen ? " is-open" : ""),
				onMouseEnter: () => setTipOpen(true),
				onMouseLeave: () => setTipOpen(false),
			},
				element("button", {
					type: "button", className: "ust-sess-label",
					"aria-label": "复制会话 ID " + (id || display),
					"aria-describedby": tipOpen ? tipId : undefined,
					onClick: copy,
					onFocus: () => setTipOpen(true),
					onBlur: () => setTipOpen(false),
					onKeyDown: (e) => {
						if (e && e.key === "Escape") {
							e.preventDefault();
							setTipOpen(false);
						}
					},
				}, display),
				element("span", { className: "ust-sess-copy-status" },
					copied ? element("span", { className: "ust-sess-copied", role: "status" }, "已复制") : null),
				tipOpen ? element("span", { className: "ust-sess-tip", id: tipId, role: "tooltip" },
					element("span", { className: "ust-sess-tip-title" }, display),
					element("span", { className: "ust-sess-tip-id" }, id || "未知 ID")) : null,
			);
		}

		function Drilldown(props) {
			const p = props;
			const atSessions = p.level === "sessions";
			const view = atSessions ? p.sessions : p.projects;
			const crumbProject = atSessions ? (p.projectLabel || "") : "";
			const loadingText = atSessions ? "正在加载会话明细…" : "正在加载项目明细…";

			const search = element("input", {
				className: "ust-search", type: "search",
				"aria-label": atSessions ? "搜索会话" : "搜索项目",
				placeholder: atSessions ? "搜索会话标签或 ID" : "搜索项目名或完整路径",
				value: atSessions ? p.sessionQuery : p.projectQuery,
				onChange: (e) => (atSessions ? p.onSessionQuery(e.target.value) : p.onProjectQuery(e.target.value)),
			});

			let body;
			if (view.loading && !view.rows.length) {
				body = element("div", { className: "ust-drill-state", role: "status" }, loadingText);
			} else if (view.error) {
				body = element("div", { className: "ust-drill-state is-error", role: "alert" },
					element("span", null, "加载失败：" + view.error),
					element("button", { className: "ust-btn ust-drill-retry", type: "button", onClick: p.onRetry }, "重试"),
				);
			} else if (!view.rows.length) {
				body = element("div", { className: "ust-drill-state", role: "status" },
					atSessions
						? (p.legacyProject ? "该分组只保留历史汇总，没有可展开的会话明细" : "没有匹配的会话")
						: "没有匹配的项目");
			} else if (atSessions) {
				body = element("ul", { className: "ust-drill-list" }, view.rows.map((row) => {
					const sessionKey = row.id || row.label || "";
					const display = row.label || row.id || "未知会话";
					const expanded = p.expandedSessionId !== null && p.expandedSessionId !== undefined && p.expandedSessionId === sessionKey;
					return element("li", { key: sessionKey, className: "ust-sess" },
						element("div", { className: "ust-sess-row" },
							element(SessionName, { row }),
							element("span", { className: "ust-sess-total", title: fmtFull(row.total) + " tokens" }, fmtLarge(row.total) + " tokens"),
							row.last > 0 ? element("span", { className: "ust-sess-last" }, "最近活动 " + fmtDateTime(row.last)) : null,
							element("button", {
								type: "button", className: "ust-btn ust-btn--ghost ust-sess-exp",
								"aria-expanded": expanded ? "true" : "false",
								"aria-label": (expanded ? "收起会话 " : "展开会话 ") + display,
								onClick: () => p.onToggleSession(sessionKey),
							}, expanded ? "收起明细" : "查看明细"),
						),
						expanded ? element("div", { className: "ust-buckets" },
							BUCKET_FIELDS.map(([label, field]) => element("div", { key: field, className: "ust-bucket" },
								element("span", { className: "ust-bucket-lab" }, label),
								element("span", { className: "ust-bucket-val" }, fmtFull(row[field])),
							)),
							element("div", { key: "cacheHit", className: "ust-bucket" },
								element("span", { className: "ust-bucket-lab", title: "缓存读 ÷（输入 + 缓存读 + 缓存写）" }, "缓存命中"),
								element("span", { className: "ust-bucket-val" }, cacheHitPercent(row)),
							),
						) : null,
					);
				}));
			} else {
				body = element("ul", { className: "ust-drill-list" }, view.rows.map((row) => element("li", { key: String(row.key), className: "ust-proj" },
					element("button", {
						type: "button", className: "ust-drill-row",
						"aria-label": "查看项目 " + (row.cwd || row.label),
						onClick: () => p.onOpenProject(row),
					},
						element("span", { className: "ust-drill-row-main" },
							element("span", { className: "ust-drill-label" }, row.label),
							row.cwd ? element("span", { className: "ust-drill-path", title: row.cwd }, row.cwd) : null,
						),
						element("span", { className: "ust-drill-nums" },
							element("span", { className: "ust-drill-total", title: fmtFull(row.total) + " tokens" }, fmtLarge(row.total) + " tokens"),
							typeof row.sessionCount === "number" ? element("span", { className: "ust-drill-count" }, "会话数 " + fmtFull(row.sessionCount)) : null,
						),
					),
				)));
			}

			const more = atSessions && !view.loading && !view.error && view.nextOffset !== null && view.nextOffset !== undefined
				? element("div", { className: "ust-drill-foot" },
					element("button", { type: "button", className: "ust-btn ust-drill-more", disabled: !!view.loadingMore, onClick: p.onLoadMore },
						view.loadingMore ? "加载中…" : "加载更多"))
				: null;

			return element("section", { className: "ust-block ust-drill", "aria-label": "模型明细" },
				element("div", { className: "ust-drill-head" },
					element("button", {
						type: "button", className: "ust-drill-back",
						"aria-label": atSessions ? "返回项目列表" : "返回模型列表",
						onClick: p.onBack,
					}, element(IconArrowLeft), atSessions ? "返回项目" : "返回模型"),
					element("div", { className: "ust-drill-crumb" },
						element("span", { className: "ust-crumb" }, "模型"),
						element("span", { className: "ust-crumb-sep" }, "/"),
						element("span", { className: "ust-crumb is-strong" }, p.model || ""),
						crumbProject ? element("span", { className: "ust-crumb-sep" }, "/") : null,
						crumbProject ? element("span", { className: "ust-crumb is-strong" }, crumbProject) : null,
					),
				),
				element("div", { className: "ust-block-head" },
					element("div", null,
						element("h2", { className: "ust-h2" }, atSessions ? "会话明细" : "项目明细"),
						element("div", { className: "ust-sub" }, (atSessions ? "会话按 " : "项目按 ") + (p.model || "") + " 在该窗口的 Token 降序"),
					),
					element("div", { className: "ust-drill-search" }, search),
				),
				body,
				more,
			);
		}

		// ---------- 更新提示条 ----------
		// 不提供一键更新（装法因机器而异）：给一句可复制的话，用户丢给自己的 DSH AI 执行。
		function UpdateBar({ info }) {
			const [copied, setCopied] = react.useState(false);
			const text = info.prompt || "";
			const copy = async () => {
				try {
					if (navigator.clipboard && navigator.clipboard.writeText) {
						await navigator.clipboard.writeText(text);
					} else {
						const area = document.createElement("textarea");
						area.value = text;
						area.setAttribute("readonly", "");
						area.style.position = "fixed";
						area.style.opacity = "0";
						document.body.appendChild(area);
						area.select();
						document.execCommand("copy");
						area.remove();
					}
					setCopied(true);
				} catch {
					setCopied(false);
				}
			};
			return element("div", { className: "ust-update", role: "status" },
				element("div", { className: "ust-update-body" },
					element("div", { className: "ust-update-head" },
						element("strong", null, "v" + info.latest + " 可用"),
						element("span", { className: "ust-update-sub" }, "当前 v" + info.current + " · 复制这句丢给 DSH 里的 AI 就能更新"),
					),
					element("code", { className: "ust-update-prompt" }, text),
					element("a", { className: "ust-update-link", href: info.url || REPO_URL, target: "_blank", rel: "noopener noreferrer" }, "查看仓库"),
				),
				element("button", { className: "ust-btn ust-btn--primary", type: "button", onClick: copy, title: "复制更新指令" },
					copied ? "已复制" : "复制更新指令"),
			);
		}

		// ---------- 自动刷新状态：旧快照可见，但不遮挡任何交互 ----------
		function RefreshBubble() {
			return element("div", { className: "ust-refresh-bubble", role: "status" },
				element("span", { className: "ust-refresh-spinner", "aria-hidden": "true" }),
				element("div", { className: "ust-refresh-copy" },
					element("div", { className: "ust-refresh-title" }, "正在获取最新统计数据…"),
					element("div", { className: "ust-refresh-sub" }, "当前显示上次结果")));
		}

		// ---------- 主视图 ----------
		function UsageStatsView() {
			const [data, setData] = react.useState(null);
			const [error, setError] = react.useState(null);
			const [loading, setLoading] = react.useState(true);
			const [range, setRange] = react.useState(readStoredRange);
			const [showCustom, setShowCustom] = react.useState(range.id === "custom");
			const [from, setFrom] = react.useState(range.id === "custom" ? range.from : "");
			const [to, setTo] = react.useState(range.id === "custom" ? range.to : "");
			const [progress, setProgress] = react.useState(null);
			// 下钻状态（契约）：level 决定用哪一层数据；搜索/展开只改本层，不动日期与模型
			const [detail, setDetail] = react.useState(emptyDrill);
			const [projectsState, setProjectsState] = react.useState(emptyProjects);
			const [sessionsState, setSessionsState] = react.useState(emptySessions);
			// 重试计数：让「重试」按钮能重发同一签名的请求
			const [detailSeq, setDetailSeq] = react.useState(0);
			// 手动刷新计数：刷新出新一代快照后，明细要跟着重取（否则会混代显示）
			const [refreshSeq, setRefreshSeq] = react.useState(0);
			const projectsSigRef = react.useRef(null);
			const sessionsSigRef = react.useRef(null);
			const projectsGenRef = react.useRef(null);
			const sessionsGenRef = react.useRef(null);
			const publishedGenerationRef = react.useRef(null);
			const summaryRequestSeqRef = react.useRef(0);
			const forcedLoadSeqRef = react.useRef(0);
			const activeForcedLoadRef = react.useRef(null);
			const viewAbortRef = react.useRef(null);
			// 整页宽度实测：≥900px 时趋势图与模型环图左右并排（窄窗口上下堆叠）
			const [pageRef, pageW] = useMeasure();
			const version = useVersionInfo();

			// 新快照发布时同步作废两层明细签名与分页，确保下一轮 effect 不会混用旧代次。
			const invalidateDetails = react.useCallback((refetch = true) => {
				projectsSigRef.current = null;
				sessionsSigRef.current = null;
				projectsGenRef.current = null;
				sessionsGenRef.current = null;
				setProjectsState(emptyProjects());
				setSessionsState(emptySessions());
				setDetail((d) => (d.level === "sessions" ? { ...d, offset: 0, expandedSessionId: null } : d));
				// 仍存活的 409 owner 会自己重试；已取消的 owner 必须调度一次 refetch。
				if (refetch) setRefreshSeq((n) => n + 1);
			}, []);

			// 返回解析后的 JSON：detail 命中 409 时要读重载 summary 的新 generation
			const load = react.useCallback(async (force, detailOwner, signal) => {
				const cancelled = () => !!signal && signal.aborted;
				if (cancelled()) return null;
				// loading 只属于挂载/手动强制刷新；409 的 detail 恢复不能提前结束它。
				const forcedSeq = force ? ++forcedLoadSeqRef.current : 0;
				if (force) {
					activeForcedLoadRef.current = forcedSeq;
					setLoading(true);
				}
				let json = null;
				let requestSeq = 0;
				let pollTimer = null;
				const waitForPoll = () => new Promise((resolve) => {
					const finish = () => {
						if (pollTimer !== null) clearTimeout(pollTimer);
						pollTimer = null;
						if (signal) signal.removeEventListener("abort", finish);
						resolve();
					};
					if (cancelled()) { finish(); return; }
					if (signal) signal.addEventListener("abort", finish, { once: true });
					pollTimer = setTimeout(finish, 1200);
				});
				try {
					let path = "/api/usage-stats" + (force ? "?refresh=1" : "");
					for (let attempt = 0; ; attempt++) {
						requestSeq = ++summaryRequestSeqRef.current;
						const res = await fetch(path, { credentials: "same-origin", signal });
						if (cancelled()) { json = null; break; }
						if (!res.ok) throw new Error("HTTP " + res.status);
						json = await res.json();
						if (cancelled()) { json = null; break; }
						if (!json || (json.ok === false && json.pending !== true)) throw new Error((json && json.error) || "响应异常");
						const latest = requestSeq === summaryRequestSeqRef.current;
						// SWR：refreshing 也先发布手里的旧快照；气泡负责说明数据尚未更新。
						// 后发出的 summary 已发布时，迟到的旧响应只能结束自己的轮询，不能覆盖数据。
						if (latest && json.pending !== true) {
							const generation = typeof json.generation === "string" ? json.generation : "";
							if (publishedGenerationRef.current !== null && publishedGenerationRef.current !== generation) invalidateDetails(!detailOwner || detailOwner.live === false);
							publishedGenerationRef.current = generation;
							setData(json);
							setProgress(null);
							setError(null);
						}
						// 服务端首次扫描/强制刷新改成「先回 pending + 进度」，这里轮询等结果，
						// 首屏不再干等整轮扫描（冷扫描 20s+ 时尤其明显）
						const waiting = json.pending === true || (force && json.refreshing === true);
						if (!waiting) break;
						if (latest && json.progress && json.progress.total) setProgress(json.progress);
						if (attempt > 400) throw new Error("扫描耗时过长，请稍后点刷新重试");
						await waitForPoll();
						if (cancelled()) { json = null; break; }
						path = "/api/usage-stats";
					}
					if (!force && requestSeq !== summaryRequestSeqRef.current) json = null;
				} catch (e) {
					if (!cancelled() && requestSeq === summaryRequestSeqRef.current) setError(String((e && e.message) || e));
					json = null;
				} finally {
					if (pollTimer !== null) clearTimeout(pollTimer);
					pollTimer = null;
					if (force && activeForcedLoadRef.current === forcedSeq) {
						activeForcedLoadRef.current = null;
						if (!cancelled()) setLoading(false);
					}
				}
				return json;
			}, [invalidateDetails]);

			react.useEffect(() => {
				const controller = new AbortController();
				viewAbortRef.current = controller.signal;
				load(true, null, controller.signal);
				return () => {
					controller.abort();
					viewAbortRef.current = null;
				};
			}, [load]);

			const days = (data && data.days) || [];
			const hasData = days.length > 0;
			const wnd = react.useMemo(() => {
				if ((typeof range === "string" ? range : range.id) === "all") {
					return { id: "all", label: "全部", dateKeys: days.map((d) => d.date).sort() };
				}
				return resolveWindow(range);
			}, [range, days]);

			// 明细窗口 = 仪表盘已选窗口的首尾日期键（含端点），不重算「今天」/时区
			const dateKeys = wnd.dateKeys || [];
			const fromKey = dateKeys.length ? dateKeys[0] : "";
			const toKey = dateKeys.length ? dateKeys[dateKeys.length - 1] : "";

			// 明细请求：同源凭据 + 409（快照代次过期）→ 重取 summary 一次 → 用新代次重试一次。
			// 第二次 409 直接报错，交给界面上的「重试」，绝不自己循环。
			const loadDetail = react.useCallback(async (path, params, generation) => {
				const makeUrl = (gen) =>
					path + "?generation=" + encodeURIComponent(gen)
					+ "&model=" + encodeURIComponent(params.model)
					+ "&from=" + encodeURIComponent(params.from)
					+ "&to=" + encodeURIComponent(params.to)
					+ (params.projectKey !== undefined ? "&project=" + encodeURIComponent(params.projectKey) : "")
					+ "&q=" + encodeURIComponent(params.query || "")
					+ (params.offset !== undefined ? "&offset=" + encodeURIComponent(String(params.offset)) : "");
				let res = await fetch(makeUrl(generation), { credentials: "same-origin" });
				if (res.status === 409) {
					const fresh = await load(false, params.owner, viewAbortRef.current);
					const next = fresh && typeof fresh.generation === "string" ? fresh.generation : "";
					if (!next) throw new Error("数据已过期，请点刷新后重试");
					res = await fetch(makeUrl(next), { credentials: "same-origin" });
					if (res.status === 409) throw new Error("数据正在更新，请稍后重试");
				}
				if (!res.ok) throw new Error("HTTP " + res.status);
				const json = await res.json();
				if (!json || json.ok === false) throw new Error((json && json.error) || "响应异常");
				return json;
			}, [load]);

			const loadProjects = (opts) => loadDetail(DETAIL_PROJECTS, opts, opts.generation);
			const loadSessions = (opts) => loadDetail(DETAIL_SESSIONS, opts, opts.generation);

			// 项目层：选择精确模型后加载；搜索/切窗口只按签名重发，不重复请求同一份数据
			react.useEffect(() => {
				if (detail.level !== "projects" || !detail.model || !fromKey || !toKey) return;
				const sig = [detailSeq, refreshSeq, "projects", detail.model, fromKey, toKey, detail.projectQuery].join("\u0001");
				if (projectsSigRef.current === sig) return;
				projectsSigRef.current = sig;
				const generation = data && typeof data.generation === "string" ? data.generation : "";
				if (!generation) {
					setProjectsState({ loading: false, rows: [], error: "数据快照不可用，请刷新后重试" });
					return;
				}
				let live = true;
				const owner = { live: true };
				setProjectsState((s) => ({ ...s, loading: true, error: null }));
				loadProjects({ generation, model: detail.model, from: fromKey, to: toKey, query: detail.projectQuery, owner })
					.then((json) => {
						if (!live) return;
						const gen = json && typeof json.generation === "string" ? json.generation : generation;
						projectsGenRef.current = gen;
						// 上一层数据来自另一代快照：清掉，避免混代显示（返回时按需重取）
						if (sessionsGenRef.current && sessionsGenRef.current !== gen) {
							sessionsSigRef.current = null;
							sessionsGenRef.current = null;
							setSessionsState(emptySessions());
						}
						setProjectsState({ loading: false, rows: Array.isArray(json.projects) ? json.projects : [], error: null });
					})
					.catch((e) => {
						if (!live) return;
						setProjectsState({ loading: false, rows: [], error: String((e && e.message) || e) });
					});
				return () => { live = false; owner.live = false; };
			}, [detail.level, detail.model, detail.projectQuery, fromKey, toKey, detailSeq, refreshSeq]);

			// 会话层：同一快照/模型/窗口/项目；offset > 0 = 追加下一页
			// 关键：只有「保留的行与本次请求同属一代快照」才允许追加；刷新 / 换代次 / 重试一律回第一页
			react.useEffect(() => {
				if (detail.level !== "sessions" || !detail.model || !detail.projectKey || !fromKey || !toKey) return;
				const generation = data && typeof data.generation === "string" ? data.generation : "";
				const retainedGeneration = sessionsState && sessionsState.generation;
				if (detail.offset > 0 && retainedGeneration && retainedGeneration !== generation) {
					// 手里的行是上一代快照的：不能接着翻页，回到第一页重取
					sessionsSigRef.current = null;
					setDetail((d) => ({ ...d, offset: 0, expandedSessionId: null }));
					return;
				}
				const sig = [detailSeq, refreshSeq, "sessions", detail.model, fromKey, toKey, detail.projectKey, detail.sessionQuery, detail.offset].join("\u0001");
				if (sessionsSigRef.current === sig) return;
				sessionsSigRef.current = sig;
				const paging = detail.offset > 0;
				if (!generation) {
					setSessionsState({ ...emptySessions(), error: "数据快照不可用，请刷新后重试" });
					return;
				}
				let live = true;
				const owner = { live: true };
				setSessionsState((s) => (paging ? { ...s, loadingMore: true, error: null } : { ...emptySessions(), loading: true }));
				loadSessions({
					generation, model: detail.model, from: fromKey, to: toKey,
					projectKey: detail.projectKey, query: detail.sessionQuery, offset: paging ? detail.offset : 0, owner,
				})
					.then((json) => {
						if (!live) return;
						const gen = json && typeof json.generation === "string" ? json.generation : generation;
						// 请求途中 409 重试换了代次：这一页不能拼到上一代的行上，丢弃并从第一页重取
						if (paging && gen !== generation) {
							sessionsSigRef.current = null;
							sessionsGenRef.current = gen;
							if (projectsGenRef.current && projectsGenRef.current !== gen) {
								projectsSigRef.current = null;
								projectsGenRef.current = null;
								setProjectsState(emptyProjects());
							}
							setSessionsState(emptySessions());
							setDetail((d) => ({ ...d, offset: 0, expandedSessionId: null }));
							return;
						}
						sessionsGenRef.current = gen;
						if (projectsGenRef.current && projectsGenRef.current !== gen) {
							projectsSigRef.current = null;
							projectsGenRef.current = null;
							setProjectsState(emptyProjects());
						}
						const rows = applySessionTitles(Array.isArray(json.sessions) ? json.sessions : [], json.titles);
						const nextOffset = typeof json.nextOffset === "number" ? json.nextOffset : null;
						setSessionsState((s) => ({
							loading: false, loadingMore: false,
							rows: paging ? mergeSessionRows(s.rows, rows) : rows,
							generation: gen,
							nextOffset,
							error: null,
						}));
					})
					.catch((e) => {
						if (!live) return;
						setSessionsState((s) => ({ ...s, loading: false, loadingMore: false, error: String((e && e.message) || e) }));
					});
				return () => { live = false; owner.live = false; };
			}, [detail.level, detail.model, detail.projectKey, detail.sessionQuery, detail.offset, fromKey, toKey, detailSeq, refreshSeq]);

			// 换日期范围（含自定义应用）：下钻回到 models 并清掉选择/搜索，日期与模型不互相污染
			const changeRange = (next) => {
				const value = validateRange(next);
				if (!value) return;
				storeRange(value);
				projectsSigRef.current = null;
				sessionsSigRef.current = null;
				projectsGenRef.current = null;
				sessionsGenRef.current = null;
				setRange(value);
				setShowCustom(false);
				setDetail(emptyDrill());
				setProjectsState(emptyProjects());
				setSessionsState(emptySessions());
			};
			const selectModel = (modelId) => {
				if (!modelId || !dateKeys.length) return; // 空窗口不开始下钻
				projectsSigRef.current = null;
				sessionsSigRef.current = null;
				setProjectsState(emptyProjects());
				setSessionsState(emptySessions());
				setDetail({ level: "projects", model: modelId, projectKey: null, projectQuery: "", sessionQuery: "", offset: 0, expandedSessionId: null });
			};
			const openProject = (row) => {
				sessionsSigRef.current = null;
				setSessionsState(emptySessions());
				setDetail((d) => ({ ...d, level: "sessions", projectKey: row.key, sessionQuery: "", offset: 0, expandedSessionId: null }));
			};
			const backDetail = () => {
				if (detail.level === "sessions") {
					setDetail((d) => ({ ...d, level: "projects", projectKey: null, sessionQuery: "", offset: 0, expandedSessionId: null }));
					return;
				}
				setDetail((d) => ({ ...d, level: "models", projectKey: null, projectQuery: "", sessionQuery: "", offset: 0, expandedSessionId: null }));
			};
			const changeProjectQuery = (value) => setDetail((d) => ({ ...d, projectQuery: value }));
			const changeSessionQuery = (value) => setDetail((d) => ({ ...d, sessionQuery: value, offset: 0, expandedSessionId: null }));
			const toggleSession = (sessionKey) => setDetail((d) => ({ ...d, expandedSessionId: d.expandedSessionId === sessionKey ? null : sessionKey }));
			const loadMoreSessions = () => {
				const next = sessionsState.nextOffset;
				if (next === null || next === undefined) return;
				setDetail((d) => ({ ...d, offset: next }));
			};
			const retryDetail = () => {
				if (detail.level === "sessions" && detail.offset > 0) {
					// 分页中途重试：回到第一页重取（旧页可能来自上一代快照）
					sessionsSigRef.current = null;
					setSessionsState(emptySessions());
					setDetail((d) => ({ ...d, offset: 0, expandedSessionId: null }));
				}
				setDetailSeq((n) => n + 1);
			};
			// 手动刷新即使仍发布同一代次，也重取当前明细；真正换代时由 load 同步作废缓存。
			const refreshAll = () => {
				const before = publishedGenerationRef.current;
				load(true, null, viewAbortRef.current).then((json) => {
					if (!json) return;
					const after = typeof json.generation === "string" ? json.generation : "";
					if (before === after) invalidateDetails();
				});
			};

			if (loading && !data) {
				const label = progress && progress.total > 0
					? "正在扫描会话 " + progress.done + "/" + progress.total
					: (progress ? "正在准备扫描会话…" : "统计加载中");
				return element("div", { className: "ust-root ust-page", ref: pageRef },
					element("div", { className: "ust-skeleton", style: { width: "40%" } }),
					element("div", { className: "ust-skeleton", style: { width: "100%", height: 96 } }),
					element("div", { className: "ust-placeholder" }, label),
				);
			}
			if (error && !data) {
				return element("div", { className: "ust-root ust-page", ref: pageRef },
					element("div", { className: "ust-warn" }, "加载失败：" + error),
					element("div", { className: "ust-actions", style: { marginTop: 16 } },
						element("button", { className: "ust-btn", onClick: refreshAll }, "重试")),
				);
			}

			const stats = calcStats(days, wnd);
			const winList = modelTotalsIn(days, wnd);
			const winTop = winList.length ? [...winList].sort((a, b) => b.total - a.total)[0] : null;
			const topName = winTop ? winTop.model : ((data.topModel && data.topModel.name) || "无");
			const topSub = winTop && stats.total > 0
				? "占本窗口 " + Math.round((winTop.total / stats.total) * 100) + "%"
				: "";
			const avgPerActive = stats.activeDays > 0 ? stats.total / stats.activeDays : 0;
			const invalidDate = !!((from && !isValidDateKey(from)) || (to && !isValidDateKey(to)));
			const reversed = !!(from && to && !invalidDate && from > to);
			const invalid = invalidDate || reversed;
			// 会话层用来判断 legacy 分组（只有汇总、没有会话身份）
			const currentProject = detail.projectKey === null
				? null
				: (projectsState.rows.find((row) => row.key === detail.projectKey) || null);

			return element("div", { className: "ust-root ust-page", ref: pageRef },
				loading && data ? element(RefreshBubble) : null,
				element("div", { className: "ust-header ust-hero" },
					element("div", { className: "ust-hero-copy" },
						element("h1", { className: "ust-page-title" }, "使用统计"),
						element("div", { className: "ust-hero-sub" }, "数据来自本机会话日志，不上传。"),
					),
					element("div", { className: "ust-rangebox" },
						element("div", { className: "ust-tabs", role: "tablist" },
							RANGES.map((r) => element("span", {
								key: r.id, role: "tab", "aria-selected": range.id === r.id,
								className: "ust-tab" + (range.id === r.id ? " active" : ""),
								onClick: () => changeRange({ id: r.id }),
							}, r.label)),
							element("span", {
								role: "tab", "aria-selected": range.id === "custom",
								className: "ust-tab" + (range.id === "custom" ? " active" : ""),
								onClick: () => setShowCustom((v) => !v),
							}, "自定义"),
						),
						showCustom ? element("div", { className: "ust-custom" },
							element("div", { className: "ust-custom-row" },
								element("input", { className: "ust-date", type: "date", value: from, max: to || undefined, "aria-label": "开始日期", onChange: (e) => setFrom(e.target.value) }),
								element("span", { className: "ust-custom-sep" }, "至"),
								element("input", { className: "ust-date", type: "date", value: to, min: from || undefined, "aria-label": "结束日期", onChange: (e) => setTo(e.target.value) }),
							),
							invalidDate ? element("div", { className: "ust-warn" }, "请输入有效日期") : null,
							reversed ? element("div", { className: "ust-warn" }, "结束日期不能早于开始日期") : null,
							element("div", { className: "ust-custom-actions" },
								element("button", { className: "ust-btn ust-btn--ghost", onClick: () => { setShowCustom(false); setFrom(""); setTo(""); } }, "取消"),
								element("button", {
									className: "ust-btn ust-btn--primary",
									disabled: !(from && to) || invalid,
									onClick: () => changeRange({ id: "custom", from, to }),
								}, "应用"),
							),
						) : null,
					),
				),
				element(SummaryMetrics, { summary: data.summary }),
				element("div", { className: "ust-metrics ust-window" },
					element(Metric, { icon: element(IconToken), label: "窗口 Token", value: fmtLarge(stats.total), sub: fmtFull(stats.total) }),
					element(Metric, { icon: element(IconCalendar), label: "活跃天数", value: String(stats.activeDays) + " 天", sub: "有用量的天" }),
					element(Metric, { icon: element(IconTrend), label: "日均", value: fmtLarge(avgPerActive), sub: "按活跃天平均" }),
					element(Metric, { icon: element(IconChat), label: "会话累计", value: fmtFull((data && data.sessionCount) || 0), sub: "全部历史" }),
					element(Metric, { icon: element(IconMail), label: "消息累计", value: fmtFull((data && data.messageCount) || 0), sub: "全部历史" }),
					element(Metric, { icon: element(IconBolt), label: "最常用模型", value: topName, sub: topSub, text: true }),
				),
				wnd.dateKeys.length === 0 ? element("div", { className: "ust-warn" }, "当前时间范围没有数据") : null,
				data.warnings && data.warnings.length > 0 ? element("div", { className: "ust-warn" }, data.warnings.join("；")) : null,
				hasData ? element(Heatmap, { days, window: wnd }) : null,
				hasData && wnd.dateKeys.length > 0 ? element(Trend, { days, window: wnd }) : null,
				hasData && wnd.dateKeys.length > 0 ? element(Donut, {
					days, window: wnd, wide: (pageW || 0) >= 980,
					onSelectModel: selectModel,
					selectedModel: detail.model,
				}) : null,
				detail.level !== "models" ? element(Drilldown, {
					level: detail.level,
					model: detail.model,
					projectLabel: currentProject ? currentProject.label : "",
					legacyProject: !!(currentProject && currentProject.legacy),
					projectQuery: detail.projectQuery,
					sessionQuery: detail.sessionQuery,
					expandedSessionId: detail.expandedSessionId,
					projects: projectsState,
					sessions: sessionsState,
					onBack: backDetail,
					onProjectQuery: changeProjectQuery,
					onSessionQuery: changeSessionQuery,
					onOpenProject: openProject,
					onToggleSession: toggleSession,
					onRetry: retryDetail,
					onLoadMore: loadMoreSessions,
				}) : null,
				version && version.updateAvailable && version.latest ? element(UpdateBar, { info: version }) : null,
				element("div", { className: "ust-footer" },
					element("div", { className: "ust-meta" },
						loading ? "正在重新扫描全部会话…" : (data.generatedAt ? "数据更新于 " + fmtClock(data.generatedAt) : ""),
						version && version.current
							? element("span", { className: "ust-ver", title: "当前版本 zcode-usage-stats v" + version.current }, "v" + version.current)
							: null,
					),
					element("button", {
						className: "ust-btn", disabled: loading, onClick: refreshAll,
						title: "重新扫描本机全部会话记录",
					},
						element("span", { className: "ust-btn-ico" + (loading ? " is-spin" : "") }, element(IconRefresh)),
						loading ? "刷新中" : "刷新",
					),
				),
			);
		}

		function apply(ctx) {
			ctx.effect(() => {
				const style = document.createElement("style");
				style.dataset.plugin = "dsh-usage-stats";
				style.textContent = CSS;
				document.head.appendChild(style);
				return () => { style.remove(); };
			});
			// 0.2.0 起从设置面板搬到左侧栏：
			//   sidebar.panellist = 侧栏一行（图标 + 名字）
			//   main              = 同 id 的整页面板（占满对话区，图表才有地方铺开）
			// 两个座位分别由 DSH 的 sidebar / layout 包提供；更老的版本没有座位时回调不执行，
			// 插件安静地不出现，不会抛错。
			ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
				name: "sidebar.panellist",
				id: PLUGIN_ID,
				order: 40,
				label: () => "使用统计",
			}, SidebarIcon));
			ctx.slots.inject("main", () => ctx.slots.register({
				name: "main",
				key: PLUGIN_ID,
			}, UsageStatsView));
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
