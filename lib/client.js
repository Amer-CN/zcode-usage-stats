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
		function fmtTokens(value) {
			let n;
			try {
				n = Number(value);
			} catch {
				return "0";
			}
			if (!Number.isFinite(n) || n <= 0) return "0";
			if (n < 1) return "<1";
			if (n < 1e4) {
				const whole = Math.round(n);
				return whole < 1e4 ? whole.toLocaleString("zh-CN") : "1万";
			}

			let unit = 1e4;
			let label = "万";
			if (n >= 1e12) {
				unit = 1e12;
				label = "万亿";
			} else if (n >= 1e8) {
				unit = 1e8;
				label = "亿";
			}

			let scaled = Math.round(n / unit * 100) / 100;
			if (unit === 1e4 && scaled >= 1e4) {
				unit = 1e8;
				label = "亿";
				scaled = Math.round(n / unit * 100) / 100;
			} else if (unit === 1e8 && scaled >= 1e4) {
				unit = 1e12;
				label = "万亿";
				scaled = Math.round(n / unit * 100) / 100;
			}
			return String(scaled) + label;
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
.ust-sess-name { display: flex; align-items: baseline; flex: 1 1 140px; min-width: 0; }
.ust-sess-label {
	flex: 1 1 auto; min-width: 0; padding: 0;
	font: inherit; font-size: 13px; font-weight: 650; line-height: 1.4; color: var(--ink);
	text-align: left; background: transparent; border: 0; border-radius: 4px;
	overflow-wrap: anywhere; cursor: pointer; transition: color .15s ease;
}
.ust-sess-label:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
.ust-sess-label:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
/* 状态槽固定占位：出现「已复制会话ID」时不推动标题、总额或明细按钮。 */
.ust-sess-copy-status { flex: 0 0 6.5em; min-height: 1.4em; text-align: right; font-size: 11px; line-height: 1.4; color: var(--accent); }
.ust-sess-copied { white-space: nowrap; }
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

/* 模型卡册：卡面保留定版材质，外围沿用宿主工作台主题。 */
.ust-page-tabs { display: flex; gap: 4px; align-items: center; }
.ust-page-tabs .ust-tab { border: 1px solid var(--rule); min-height: 40px; padding: 8px 18px; cursor: pointer; font: inherit; }
.ust-page-tabs .ust-tab:not(.active) { background: var(--surface); color: var(--muted); }
.ust-stats-content { display: contents; }
.ust-album { min-width: 0; }
.ust-album-intro h2 { font-size: 22px; margin: 0 0 8px; }
.ust-album-intro p { color: var(--muted); margin: 6px 0; line-height: 1.7; }
.ust-album-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 24px; margin-top: 24px; align-items: start; }
.ust-album-item { min-width: 0; border: 1px solid var(--rule); border-radius: 16px; background: var(--surface); }
.ust-album-item:has(.is-popover) { position: relative; z-index: 70; }
.ust-card-face { min-width: 0; }
.ust-card-back { position: relative; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 16px; aspect-ratio: 340/476; width: calc(100% - 36px); max-width: 280px; margin: 24px auto 32px; border: 5px double var(--rule); border-radius: 16px; background: repeating-linear-gradient(45deg, transparent 0 14px, var(--hover) 14px 15px), var(--bg); color: var(--muted); }
.ust-card-back strong { color: var(--ink); font-size: 26px; overflow-wrap: anywhere; max-width: 90%; text-align: center; }
.ust-card-back small { font-size: 10px; letter-spacing: .15em; }
.ust-card-back-grade { position: absolute; top: 16px; right: 16px; font-weight: 700; }
.ust-card-info { padding: 0 20px 20px; }
.ust-card-info h3 { display: flex; justify-content: space-between; gap: 8px; font-size: 17px; margin: 0; }
.ust-card-info p { color: var(--muted); margin: 8px 0; }
.ust-card-tier { color: var(--accent); }
.ust-card-progress { border-top: 1px solid var(--rule); margin-top: 16px; padding-top: 8px; }
.ust-card-progress label { display: block; color: var(--muted); margin: 10px 0; font-size: 12px; }
.ust-card-progress progress { display: block; width: 100%; height: 6px; margin-top: 6px; accent-color: var(--accent); }
.ust-card-progress .ust-btn { width: 100%; margin-top: 8px; min-height: 40px; }
.ust-card-max { padding: 16px 0; }
.ust-album-rules { border-top: 1px solid var(--rule); padding-top: 20px; margin-top: 32px; color: var(--muted); line-height: 1.8; }
.ust-album-rules summary { cursor: pointer; color: var(--ink); }
.ust-album-rules a { color: var(--accent); }



@font-face{font-family:Rajdhani;src:url("/api/usage-stats/card-assets/Rajdhani-Bold.ttf") format("truetype");font-weight:700;font-style:normal;font-display:swap}
@font-face{font-family:CardCinzel;src:url("/api/usage-stats/card-assets/Cinzel.ttf") format("truetype");font-weight:400 900;font-style:normal;font-display:swap}
@font-face{font-family:ArchiveSong;src:url("/api/usage-stats/card-assets/noto-serif-sc-600.ttf") format("truetype");font-weight:600;font-style:normal;font-display:swap}
@scope (.ust-card-runtime) {


.holo-card {
  --rx: 0deg;
  --ry: 0deg;
  --mx: 50%;
  --my: 50%;
  --distance: 0;
  position: relative;
  width: 100%;
  height: 100%;
  
  perspective: 1200px;
  border-radius: 14px;
  isolation: isolate;
}
.holo-card__inner {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  overflow: hidden;
  transform: rotateX(var(--rx)) rotateY(var(--ry));
  transform-style: preserve-3d;
  transition: transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
}
.holo-card[data-holo-active] .holo-card__inner {
  
  transition: transform 0.1s linear;
}
.holo-card__image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
  -webkit-user-drag: none;
  user-select: none;
}
.holo-card__glare {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  
  background-image: radial-gradient(
    circle at var(--mx) var(--my),
    rgba(255, 255, 255, 0.55) 0%,
    rgba(255, 255, 255, 0.18) 16%,
    rgba(255, 255, 255, 0) 38%
  );
  
  mix-blend-mode: screen;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.4s ease;
}
.holo-card__sparkle {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  
  background-image:
    repeating-linear-gradient(
      100deg,
      rgba(255, 255, 255, 0) 0%,
      rgba(255, 255, 255, 0.09) 1.2%,
      rgba(255, 255, 255, 0) 2.6%
    ),
    linear-gradient(
      115deg,
      rgba(255, 110, 150, 0.5) 8%,
      rgba(255, 220, 120, 0.5) 24%,
      rgba(120, 255, 190, 0.5) 40%,
      rgba(120, 190, 255, 0.5) 56%,
      rgba(200, 130, 255, 0.5) 72%,
      rgba(255, 110, 150, 0.5) 88%
    );
  background-size: 160% 160%, 260% 260%;
  background-position: var(--mx) var(--my), calc(100% - var(--mx)) calc(100% - var(--my));
  background-blend-mode: overlay;
  filter: brightness(1.05) contrast(1.3) saturate(1.7);
  mix-blend-mode: color-dodge;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.4s ease;
}
.holo-card:hover .holo-card__glare,
.holo-card[data-holo-active] .holo-card__glare {
  opacity: 1;
}
.holo-card:hover .holo-card__sparkle,
.holo-card[data-holo-active] .holo-card__sparkle {
  opacity: calc(0.6 + var(--distance) * 0.35);
}


:scope{color-scheme:dark;--desk:#101925;--ink:#e7edf7;--muted:#a7b7cc;--rule:#33445a;--panel:#1c2a3c;--accent:#bed4f5;--body:"Segoe UI","Microsoft YaHei",sans-serif;--display:Rajdhani,"Segoe UI",sans-serif}

*{box-sizing:border-box}button,input{font:inherit}button,a,input{touch-action:manipulation;-webkit-tap-highlight-color:transparent}button{cursor:pointer}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid var(--accent);outline-offset:5px}::selection{background:var(--accent);color:var(--desk)}a{color:inherit;text-underline-offset:4px}.page{max-width:1120px;margin:auto;padding:30px 48px 20px}.page-header{display:flex;justify-content:space-between;align-items:center;gap:24px}.page-header h1{margin:0;font-size:25px;font-weight:550;letter-spacing:.025em}.page-header p{margin:8px 0 0;font-size:13px;line-height:1.7;color:var(--muted)}.button{min-height:44px;border:1px solid var(--rule);border-radius:8px;background:transparent;color:var(--ink);padding:10px 16px;font-size:12px;transition:background .16s ease,transform .12s ease}.button:active{transform:scale(.97)}.button:disabled{cursor:default;opacity:.6}.lab{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(230px,.8fr);gap:64px;align-items:center;margin-top:8px}.stage{position:relative;display:grid;place-items:center;min-width:0;height:650px;overflow:visible;padding:65px 42px 70px}.floor-shadow{position:absolute;width:260px;height:28px;background:#0005;filter:blur(19px);border-radius:50%;bottom:38px;left:50%;transform:translateX(-50%);pointer-events:none}.card-size{position:relative;width:340px;max-width:100%;aspect-ratio:340/476}.card-scale{position:absolute;width:340px;height:476px;transform:scale(var(--card-scale,1));transform-origin:top left;transform-style:preserve-3d}.card-controller{display:block;position:relative;width:340px;height:476px;margin:0;padding:0;border:0;border-radius:17px;background:transparent;color:#fff;text-align:left;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;cursor:grab;transform-style:preserve-3d;overflow:visible}.card-controller.dragging{cursor:grabbing}.card-controller:focus-visible{outline-offset:20px}.scene{position:absolute;inset:0;display:block;transform-style:preserve-3d;overflow:visible}.plane{position:absolute;inset:0;display:block;transform:translateZ(var(--z,0px));pointer-events:none}.depth-probe{position:absolute;left:50%;top:50%;width:0;height:0;transform:translateZ(var(--z,0px));pointer-events:none}.card-stock{position:absolute;inset:0;border-radius:17px;background:linear-gradient(135deg,#eef3f5,#9bb4d7 9%,#c7b0d9 22%,#f2d4bb 36%,#96d2d9 50%,#b7bde4 68%,#efcfda 85%,#d8eff5);box-shadow:0 18px 28px #0005,0 4px 7px #0006,inset 0 0 0 1px #ffffff80}.world-clip{position:absolute;inset:7px;border-radius:11px;overflow:hidden;background:#112740}.sea-world{position:absolute;inset:0;background:radial-gradient(ellipse at 70% 27%,#2f6d9580,transparent 38%),radial-gradient(ellipse at 20% 72%,#233e66,transparent 50%),linear-gradient(155deg,#0a1c37,#143651 45%,#0c2238 75%,#192d49)}.sea-world::after{content:"";position:absolute;inset:-20%;background:linear-gradient(115deg,transparent 38%,#99cde210 43%,#9ecde122 46%,transparent 52%);transform:rotate(-8deg)}.distant-orb{position:absolute;right:-30px;top:120px;width:260px;height:260px;border:1px solid #82cce12b;border-radius:50%;box-shadow:inset 0 0 45px #92b1d80a}.sea-stars{position:absolute;inset:0;background-image:radial-gradient(circle at 12% 18%,#c5e7ffbb 0 1px,transparent 1.5px),radial-gradient(circle at 84% 13%,#8ebede 0 1px,transparent 1.5px),radial-gradient(circle at 25% 64%,#9adcf9 0 1px,transparent 1.6px),radial-gradient(circle at 73% 62%,#d6bfff88 0 1px,transparent 1.4px),radial-gradient(circle at 18% 84%,#b4dbefaa 0 1px,transparent 1.5px)}.constellation{position:absolute;inset:38px 28px;background-image:radial-gradient(circle at 5% 36%,#b8e5fc 0 2px,transparent 2.5px),radial-gradient(circle at 95% 68%,#95c7ea 0 2px,transparent 2.5px),radial-gradient(circle at 80% 14%,#b9ccef 0 1.5px,transparent 2px),radial-gradient(circle at 20% 90%,#bbdafc 0 2px,transparent 2.5px)}.water-orbit{position:absolute;left:31px;top:97px;width:280px;height:280px;border:1px solid #acd1e333;border-radius:50%;transform:rotate(-26deg) scaleY(.62)}.orbit-two{left:12px;top:108px;transform:rotate(35deg) scaleY(.61);border-color:#d1b6e32b}.foil-clip{position:absolute;inset:9px;overflow:hidden;border-radius:10px}.foil-clip .holo-card__sparkle{opacity:.21;mix-blend-mode:screen;filter:saturate(.65) brightness(.9);mask-image:linear-gradient(125deg,#000,transparent 33% 63%,#000)}.back-type{position:absolute;left:17px;top:103px;font:700 91px/.82 var(--display);letter-spacing:.045em;color:#b8d7ec26;text-shadow:0 1px #c9e9ff16}.outer-frame{position:absolute;inset:10px;border:1px solid #dde5eea8;border-radius:8px;box-shadow:inset 0 0 0 3px #0e20354d}.art-window{position:absolute;inset:64px 18px 93px;border:1px solid #bad4e34d;border-radius:34px 4px 34px 4px}.frame-notch{position:absolute;top:90px;width:4px;height:38px;background:linear-gradient(#d4e2e7,#94c5d9);border-radius:1px}.notch-left{left:7px}.notch-right{right:7px;top:291px;height:44px}.identity{position:absolute;top:24px;left:22px;right:22px;display:flex;align-items:baseline;justify-content:space-between;gap:10px;color:#eff6fc;text-shadow:0 2px 3px #0d1838}.identity strong{font:700 28px/1 var(--display);letter-spacing:.015em}.identity>span{font:700 18px/1 var(--display);letter-spacing:.015em;color:#d4e7fc}.edition{position:absolute;top:52px;left:23px;font-size:7px;letter-spacing:.18em;color:#d0dfeb}.character{position:absolute;left:26px;top:-27px;width:300px;height:534px;object-fit:contain;pointer-events:none;-webkit-user-drag:none;filter:drop-shadow(0 12px 8px #03152a66)}.character-name{position:absolute;left:28px;top:291px;color:#f1f0ff;font-size:39px;font-weight:700;letter-spacing:.12em;text-shadow:0 2px 5px #0a173b99}.signature{position:absolute;left:28px;top:336px;font:700 13px/1 var(--display);letter-spacing:.12em;color:#d7e5f1}.rarity{position:absolute;right:20px;top:58px;width:45px;min-height:51px;display:flex;align-items:center;flex-direction:column;justify-content:center;gap:2px;background:linear-gradient(135deg,#f3edf7,#ccdde9 50%,#d0c3ea);color:#2a3b59;clip-path:polygon(12% 0,88% 0,100% 13%,100% 80%,50% 100%,0 80%,0 13%)}.rarity b{font:700 29px/1 var(--display)}.rarity small{font-size:6px;letter-spacing:.015em;line-height:1.3}.rarity-star{position:absolute;left:14px;top:242px;width:27px;height:27px;fill:#bde3f9;filter:drop-shadow(0 2px 3px #1c385888)}.ledger{position:absolute;left:24px;right:24px;bottom:23px;min-height:68px;padding:11px 13px 10px;background:linear-gradient(115deg,#e8eff5,#d9dfef 65%,#cbd5ea);color:#243852;border-radius:5px;display:flex;align-items:flex-end;justify-content:space-between;gap:12px;box-shadow:0 6px 9px #03112433}.ledger-total small{display:block;font-size:9px;letter-spacing:.09em;margin-bottom:3px}.ledger-total strong{display:block;font:700 38px/.9 var(--display);letter-spacing:-.02em}.ledger-total strong span{font:500 12px/1 var(--body);margin-left:4px}.ledger-meta{display:flex;flex-direction:column;gap:6px;text-align:right;font-size:8px;color:#41536b}.serial{position:absolute;left:25px;right:25px;bottom:13px;display:flex;justify-content:space-between;gap:10px;font-size:7px;letter-spacing:.07em;color:#d2dfef}.controls{min-width:0;padding-bottom:10px}.controls h2{font-size:23px;font-weight:550;line-height:1.4;margin:0 0 12px;letter-spacing:.02em}.control-copy{color:var(--muted);font-size:13px;line-height:1.9;margin:0 0 27px;max-width:28ch}.view-picker{border:0;margin:0 0 24px;padding:0;display:flex;gap:7px;min-width:0}.view-picker legend{font-size:11px;color:var(--muted);margin:0 0 10px;padding:0}.view-picker label{position:relative;flex:1}.view-picker input{position:absolute;opacity:0;width:1px;height:1px}.view-picker label>span{display:flex;min-height:44px;align-items:center;justify-content:center;padding:10px;border:1px solid var(--rule);border-radius:7px;font-size:12px;cursor:pointer}.view-picker input:checked+span{background:var(--ink);color:var(--desk);border-color:var(--ink)}.view-picker input:focus-visible+span{outline:3px solid var(--accent);outline-offset:4px}.depth-control{display:block;margin-bottom:25px;font-size:12px}.depth-control>span{display:flex;justify-content:space-between;gap:15px;margin-bottom:7px}.depth-control output{font-variant-numeric:tabular-nums;color:var(--muted)}.depth-control input{width:100%;height:30px;accent-color:var(--accent);cursor:pointer;margin:0}.control-actions{display:flex;gap:8px}.control-actions .button{flex:1}.primary{background:var(--ink);color:var(--desk);border-color:var(--ink)}.pause-button{margin-top:9px;width:100%}.control-footnote{font-size:11px;line-height:1.9;color:var(--muted);margin:20px 0 0}.live-status{font-size:11px;color:var(--muted);line-height:1.7;margin:12px 0 0;min-height:19px}.page-footer{padding-top:15px;border-top:1px solid var(--rule);color:var(--muted);font-size:10px;line-height:1.8}.page-footer p{margin:4px 0}.paused .foil-clip .holo-card__sparkle{opacity:.12}.scene.is-flat .plane,.scene.is-flat .depth-probe{transform:translateZ(0)!important}
.character{clip-path:inset(0 0 15% 0)}
.sr-only{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}

.scene{--depth-scale:1}

.plane{transform-style:preserve-3d}
.layer-slice{position:absolute;inset:0;display:block;pointer-events:none;transform:translateZ(calc(var(--slice-z)*var(--depth-scale)));filter:brightness(var(--slice-light,.58)) saturate(.55)}
.layer-slice,.layer-slice *{animation:none!important;transition:none!important}
.layer-slice *{box-shadow:none!important;text-shadow:none!important;filter:none!important}
.background-plane>.layer-slice .world-clip{display:none}
.background-plane>.layer-slice .card-stock{background:#64788e}
.scene.is-flat .layer-slice{display:none}
.stage{grid-template-columns:minmax(0,1fr)}
.card-size{min-width:0;width:100%;max-width:340px}
.background-finish{position:absolute;inset:0;pointer-events:none}
.background-finish .holo-card__sparkle{opacity:calc(.2 + var(--distance)*.18);filter:brightness(.88) contrast(1.5) saturate(.9);mix-blend-mode:color-dodge;mask-image:linear-gradient(120deg,#000d,transparent 38% 61%,#000c)}
.directional-sheen{position:absolute;inset:0;pointer-events:none;background:linear-gradient(116deg,transparent 32%,#6ca4d518 39%,#84d8e681 45%,#c8b3e58c 49%,#f2d2ae75 52%,#7ba9d02b 57%,transparent 64%);background-size:250% 230%;background-position:calc(100% - var(--mx)) calc(100% - var(--my));mix-blend-mode:screen;opacity:calc(.24 + var(--distance)*.35)}
.etched-foil{position:absolute;inset:0;background-image:radial-gradient(ellipse at center,transparent 54%,#a6d4e83d 55%,transparent 56%),radial-gradient(ellipse at center,transparent 64%,#a6d4e827 65%,transparent 66%);background-size:36px 54px,54px 36px;background-position:calc(var(--mx)*.1) calc(var(--my)*.1),calc(var(--my)*-.06) calc(var(--mx)*-.06);mask-image:linear-gradient(110deg,#000b,transparent 34% 65%,#000b);opacity:calc(.14 + var(--distance)*.18)}
.card-stock{background:linear-gradient(123deg,#e2edf0 0%,#9bb7cf 9%,#afc9d2 17%,#dcd0de 31%,#ead9c2 39%,#a0c5d8 53%,#c7c2df 72%,#e0c9d7 84%,#c6dee4 100%);box-shadow:0 18px 28px #0005,0 4px 7px #0006,inset 1px 1px 1px #fff9,inset -2px -2px 2px #18395e70}
.frame-finish{position:absolute;inset:1px;border:4px solid transparent;border-radius:16px;mask:linear-gradient(#fff 0 0) padding-box,linear-gradient(#fff 0 0);mask-composite:exclude;pointer-events:none}
.frame-finish .holo-card__sparkle{inset:-6px;opacity:calc(.26 + var(--distance)*.35);mix-blend-mode:normal;filter:saturate(.7) brightness(1.35)}
.outer-frame{border-color:#d1e4e7ba;box-shadow:inset 1px 1px 0 #e3eef035,inset -1px -1px 0 #061c366b}

.character,.character-finish,.character-pearl,.character-gloss{left:var(--art-left);top:var(--art-top);width:var(--art-width);height:var(--art-height);clip-path:var(--art-clip)}
.character{filter:drop-shadow(0 5px 4px #03152a52)}
.character-finish{position:absolute;mask-image:url("/api/usage-stats/card-assets/deepseek-classic-cutout.png");mask-size:100% 100%;mask-repeat:no-repeat;pointer-events:none}
.edition{text-shadow:0 1px 3px #03152a}
.character-finish .holo-card__sparkle{opacity:calc(.05 + var(--distance)*.07);mix-blend-mode:screen;filter:saturate(.65) contrast(1.25);mask-image:linear-gradient(to bottom,#0006 0%,transparent 20% 29%,#0009 39%,#0006 75%,transparent 86%)}
.character-finish .directional-sheen{opacity:calc(.07 + var(--distance)*.1);mask-image:linear-gradient(to bottom,#000b 0%,transparent 20% 29%,#000b 39%,#0009 75%,transparent 86%)}
.ledger{background:linear-gradient(115deg,#e7edf2,#d2deea 68%,#c6d5e4);box-shadow:0 3px 5px #0311242b,inset 0 1px 0 #fff9}
.paused .background-finish .holo-card__sparkle{opacity:.15}
.paused .character-finish .holo-card__sparkle{opacity:.04}
.paused .directional-sheen{opacity:.12}
.button{transition:transform .12s ease}
.page-footer,.ledger-total small,.ledger-meta,.rarity small{font-size:11px}
@media(hover:hover) and (pointer:fine){.button:hover{background:var(--panel)}.primary:hover{background:var(--accent);color:var(--desk)}}
@media(max-width:900px){.page{padding:26px 28px 22px}.lab{gap:28px;grid-template-columns:minmax(0,1.25fr) minmax(220px,.85fr)}.stage{padding-inline:28px;height:635px}.controls h2{font-size:21px}.control-copy{font-size:12px}.page-header h1{font-size:23px}}
@media(max-width:700px){.page{padding:22px 20px}.page-header{align-items:flex-start;gap:12px}.page-header h1{font-size:20px}.page-header p{font-size:11px;max-width:210px}.theme-button{padding-inline:11px;font-size:11px;flex-shrink:0}.lab{display:block;margin-top:9px}.stage{height:auto;min-height:570px;padding:55px 26px 60px}.floor-shadow{bottom:27px;width:215px}.controls{max-width:380px;margin:auto;padding:14px 0 28px}.controls h2{font-size:22px}.control-copy{max-width:none;font-size:12px;margin-bottom:21px}.view-picker{margin-bottom:17px}.depth-control{margin-bottom:17px}.control-footnote{margin-top:16px}.page-footer{font-size:11px}.card-controller:focus-visible{outline-offset:12px}}
@media(max-width:389px){.page{padding-inline:16px}.page-header h1{font-size:18px}.page-header p{max-width:176px;font-size:11px}.theme-button{font-size:11px;padding-inline:8px}.stage{min-height:0;padding:47px 27px 55px}.floor-shadow{bottom:21px;width:170px}.controls h2{font-size:20px}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}.foil-clip .holo-card__sparkle{opacity:.1!important}}




:scope{--mx:50%;--my:50%;--px:0;--py:0;--distance:0;--edge:0deg;--g1:0;--g2:0;--g3:0;--iris:#2cdae6,#4c8fff,#874bff,#ec4f9e,#ffd06b,#2cdae6;--iris-foil:#ef9fbf,#f6c978,#b9edff,#e2efff,#c9b4ff,#ef9fbf;--gold:#fff8e4,#f0c675,#fffdf2,#dfa94e,#fff8e4}


.card-size{--art-left:0px;--art-top:-2px;--art-width:340px;--art-height:604.444444px;--art-clip:inset(0 0 34% 0)}
[data-comp="fullart"]{--art-left:10.2px;--art-top:3px;--art-width:319.6px;--art-height:568.177778px;--art-clip:inset(7px 0 30.66% 0)}
[data-comp="window"]{--art-left:34px;--art-top:61.3px;--art-width:272px;--art-height:483.555556px;--art-clip:inset(2.7px -16px 161.86px -16px round 34px 4px 34px 4px)}
[data-comp="window"] .world-clip{inset:64px 18px 93px;border-radius:34px 4px 34px 4px}
[data-comp="window"] .distant-plane,[data-comp="window"] .back-type-plane,[data-comp="window"] .frame-finish{display:none}
[data-comp="window"] .art-window{border:2px solid #dce8f1c4;box-shadow:0 0 0 1px #0b20375c,inset 0 0 0 1px #0b20375c}
.character-art{position:absolute;inset:0;display:block;isolation:isolate}
.character-pearl,.character-gloss,.foil-glints,.window-scan{position:absolute;display:none;pointer-events:none}
.foil-glints,.window-scan{inset:0}
[data-comp="window"] .character-finish,[data-comp="fullart"] .character-finish,[data-reflect="ready"] .character-finish{display:none}
[data-reflect="ready"] .character-pearl{mask:var(--map-pearl) 0 0/100% 100% no-repeat}
[data-reflect="ready"] .character-gloss{mask:var(--map-gloss) 0 0/100% 100% no-repeat}


.rarity[data-len="3"] b{font-size:22px}
.rarity-crown{display:none;width:19px;height:8px;margin-bottom:1px;background:currentColor;clip-path:polygon(0 100%,0 18%,26% 62%,50% 0,74% 62%,100% 18%,100% 100%)}
.rarity-star{display:block;filter:none;background:#bde3f9;clip-path:polygon(50% 1.7%,58.3% 36.7%,98.3% 50%,58.3% 60%,50% 98.3%,38.3% 60%,1.7% 50%,38.3% 36.7%)}
.frame-finish::after{content:"";position:absolute;inset:-6px;opacity:0}
.whale-relief,.water-emboss,.laser-grating{display:none;position:absolute;pointer-events:none}


:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .card-stock{background:linear-gradient(145deg,#06162a 0%,#0a2742 32%,#12445b 58%,#0b2942 76%,#051427 100%);box-shadow:0 18px 28px #0007,0 4px 7px #0008,inset 1px 1px 1px #b7f2ff35,inset -2px -2px 2px #020c1eaa}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .world-clip{background:#06182d}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .sea-world{background:radial-gradient(ellipse at 63% 28%,#3f8da95c 0 8%,transparent 42%),radial-gradient(ellipse at 21% 72%,#1c52735e 0 12%,transparent 53%),linear-gradient(152deg,#06172e 0%,#0a2944 39%,#0f4055 61%,#061a31 100%)}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .sea-world::after{inset:-28%;background:linear-gradient(113deg,transparent 38%,#75d0df12 44%,#8bd9e624 48%,transparent 54%);transform:rotate(-10deg);opacity:calc(.7 + var(--distance)*.25)}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .distant-orb{opacity:.34;border-color:#8ed7e21e;box-shadow:inset 0 0 45px #92d9ed0c}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .sea-stars{opacity:.38;mix-blend-mode:screen}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .whale-relief{display:block;inset:7px;border-radius:11px;background:linear-gradient(132deg,#b9f3ff1c 0 24%,#75bed438 42%,#1b4d6d22 68%,#c5f2ff35 100%);mask-image:var(--model-relief);mask-position:calc(100% + 105px) calc(100% + 75px);mask-size:322px 276px;mask-repeat:no-repeat;-webkit-mask-image:var(--model-relief);-webkit-mask-position:calc(100% + 105px) calc(100% + 75px);-webkit-mask-size:322px 276px;-webkit-mask-repeat:no-repeat;mix-blend-mode:screen;opacity:calc(.24 + var(--distance)*.28);filter:drop-shadow(-7px 8px 0 #03152d95) drop-shadow(0 0 8px #91dbea33)}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .whale-relief::after{content:"";position:absolute;inset:0;background:linear-gradient(145deg,#d7fbff45,#4e9bb622 52%,#d6f7ff2c);transform:translate(-4px,-4px);opacity:calc(.42 + var(--distance)*.22)}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .water-emboss{display:block;inset:7px;border-radius:11px;background:repeating-radial-gradient(ellipse at 88% 76%,#baf1ff24 0 1px,transparent 1px 16px,#6dbdd21a 17px 19px,transparent 20px 37px),repeating-linear-gradient(112deg,transparent 0 23px,#9cdeed10 24px 25px,transparent 26px 55px);mask-image:radial-gradient(ellipse at 83% 72%,#000 0 38%,#000b 62%,transparent 94%);-webkit-mask-image:radial-gradient(ellipse at 83% 72%,#000 0 38%,#000b 62%,transparent 94%);mix-blend-mode:screen;opacity:calc(.13 + var(--distance)*.22)}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .constellation{opacity:.32;filter:none}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .water-orbit{border-color:#a5e3ed2b;opacity:.65}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .orbit-two{border-color:#b4b8ef22}
[data-tier="PR"] .frame-finish{inset:1px;border:3.5px solid transparent;background:linear-gradient(118deg,var(--iris)) calc(50% + var(--px)*75%) calc(50% + var(--py)*55%)/240% 240% border-box;mask:linear-gradient(#fff 0 0) padding-box,linear-gradient(#fff 0 0);-webkit-mask:linear-gradient(#fff 0 0) padding-box,linear-gradient(#fff 0 0);mask-composite:exclude;-webkit-mask-composite:xor}
[data-tier="PR"] .frame-finish .holo-card__sparkle{opacity:calc(.04 + var(--distance)*.16);mix-blend-mode:screen;filter:saturate(1.05) brightness(1.12)}
[data-tier="PR"] .frame-finish::after{inset:-2px;background:conic-gradient(from calc(var(--edge) - 30deg),#fff0 0 62deg,#c9f7ffb8 70deg,#ffd0e6a8 84deg,#fff0 98deg 360deg);opacity:calc(.08 + var(--distance)*.42);mix-blend-mode:screen}
[data-tier="PR"] .outer-frame{inset:10px;border:2px solid transparent;background:linear-gradient(125deg,var(--iris-foil)) calc(50% - var(--px)*180%) calc(50% - var(--py)*150%)/190% 190% border-box;mask:linear-gradient(#fff 0 0) padding-box,linear-gradient(#fff 0 0);-webkit-mask:linear-gradient(#fff 0 0) padding-box,linear-gradient(#fff 0 0);mask-composite:exclude;-webkit-mask-composite:xor;box-shadow:inset 0 0 0 1px #f4e7ed55,0 0 0 1px #06182d99}
[data-tier="PR"] .frame-plane::before{content:"";position:absolute;inset:5px;border:5px solid #061728;border-radius:12px;box-shadow:inset 0 0 0 1px #2b607566,0 0 0 1px #020b18b8;pointer-events:none}

:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .etched-foil{background:none;mask:none;opacity:1}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .etched-foil::before,:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .etched-foil::after{content:"";position:absolute;inset:0;background:linear-gradient(112deg,var(--mark-foil,#6fdce6,#8ca8ff 35%,#d69be3 58%,#f2c87e 78%,#75dbe7)) calc(50% - var(--px)*105%) calc(50% - var(--py)*78%)/225% 225%;pointer-events:none}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .etched-foil::before{mask:var(--model-mark,none) 0 0/174px 152px repeat;-webkit-mask:var(--model-mark,none) 0 0/174px 152px repeat;opacity:calc(.055 + var(--distance)*.035)}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .etched-foil::after{mask:var(--model-mark,none) 87px 76px/264px 231px repeat;-webkit-mask:var(--model-mark,none) 87px 76px/264px 231px repeat;opacity:calc(.018 + var(--distance)*.022)}
:is([data-tier="PR"],[data-tier="SR"]) .foil-band{display:block;position:absolute;inset:0;background:linear-gradient(113deg,#fff0 0 43%,#7ee0ef00 46%,var(--band,#91dff0b8 48.5%,#dcb9ef99 50%,#f5c99a8f 52%),#fff0 56% 100%) calc(50% - var(--px)*95%) calc(50% - var(--py)*72%)/270% 270% no-repeat;mask:var(--model-mark,none) 0 0/174px 152px repeat,var(--model-mark,none) 87px 76px/264px 231px repeat;-webkit-mask:var(--model-mark,none) 0 0/174px 152px repeat,var(--model-mark,none) 87px 76px/264px 231px repeat;mask-composite:add;-webkit-mask-composite:source-over;mix-blend-mode:screen;opacity:calc(.02 + var(--distance)*.2)}
.foil-band{display:none}
[data-tier="PR"] .foil-glints{display:block;opacity:calc(.18 + var(--distance)*.85)}
[data-tier="PR"] .back-type{color:#fff0;background:linear-gradient(115deg,var(--iris-foil)) calc(50% - var(--px)*130%) calc(50% - var(--py)*100%)/260% 260%;-webkit-background-clip:text;background-clip:text;opacity:.17;text-shadow:none}
[data-tier="PR"] .rarity{background:conic-gradient(from 210deg at 50% 46%,#ffffff70 0 60deg,#fff0 60deg 120deg,#ffffff45 120deg 180deg,#1f2d4712 180deg 240deg,#ffffff5c 240deg 300deg,#fff0 300deg),linear-gradient(115deg,var(--iris-foil)) calc(50% - var(--px)*200%) calc(50% - var(--py)*160%)/300% 300%;color:#1f2d47}
[data-tier="PR"] .rarity-star{background:linear-gradient(115deg,var(--iris-foil)) calc(50% - var(--px)*220%) calc(50% - var(--py)*180%)/300% 300%}
[data-tier="PR"] .ledger{background:linear-gradient(115deg,#fff0 0 38%,#ffcde85c 46%,#c4ecff66 54%,#fff0 62%) calc(50% - var(--px)*140%) 50%/260% 100%,linear-gradient(115deg,#e7edf2,#d2deea 68%,#c6d5e4)}

[data-reflect="ready"] [data-tier="PR"] .character-pearl{display:block;background:repeating-linear-gradient(115deg,#ffdcf0 0,#ecdcff 46px,#dcefff 92px,#f7e4ff 138px,#ffdcf0 184px) calc(var(--px)*-260px) calc(var(--py)*-200px);mix-blend-mode:multiply;opacity:calc(.13 + var(--distance)*.28)}
[data-reflect="ready"] [data-tier="PR"] .character-gloss{display:block;background:linear-gradient(160deg,#fff0 0 46%,#bfeaff8c 48.6%,#fffffff2 50%,#dccfff99 51.4%,#fff0 54% 100%) 0 calc(-404px + var(--py)*340px + var(--px)*80px)/100% 1208px no-repeat;mix-blend-mode:screen;opacity:calc(.16 + var(--distance)*.58)}

:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .foil-clip::before,:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .foil-clip::after{display:none}
:is([data-tier="PR"],[data-tier="R"],[data-tier="SR"]) .laser-grating{display:block;inset:0;background:repeating-linear-gradient(74deg,#fff0 0 10px,var(--grating-a,#8fe5f13d) 10.5px 11.5px,#fff0 12px 20px) calc(var(--px)*-210px) calc(var(--py)*-135px)/100% 100%,repeating-linear-gradient(-68deg,#fff0 0 13px,var(--grating-b,#e5b6f33a) 13.5px 14.5px,#fff0 15px 28px) calc(var(--px)*235px) calc(var(--py)*-102px)/100% 100%;mask-image:linear-gradient(115deg,#0000 15%,#000 38% 62%,#0000 85%);-webkit-mask-image:linear-gradient(115deg,#0000 15%,#000 38% 62%,#0000 85%);mix-blend-mode:screen;opacity:calc(.035 + var(--distance)*.34)}
[data-tier="PR"] .foil-glints{display:block;opacity:calc(.08 + var(--distance)*.56)}
[data-tier="PR"] .foil-glints::after{content:"";position:absolute;inset:0;background-image:radial-gradient(circle,#f7d99acc 0 .55px,#fff0 1.6px),radial-gradient(circle,#fffbd5b8 0 .45px,#fff0 1.4px),radial-gradient(circle,#d6f2ffb8 0 .5px,#fff0 1.5px);background-size:79px 71px,113px 97px,151px 131px;background-position:calc(var(--px)*34px) calc(var(--py)*28px),calc(var(--px)*-47px) calc(var(--py)*36px),calc(var(--px)*61px) calc(var(--py)*-43px);mix-blend-mode:screen;opacity:calc(.04 + var(--distance)*.2);pointer-events:none}
[data-finish="energy"] .energy-field{position:absolute;inset:0;overflow:clip;border-radius:17px;pointer-events:none}
[data-finish="energy"] .energy-motes,[data-finish="energy"] .energy-trail,[data-finish="energy"] .energy-crest{position:absolute;pointer-events:none;z-index:3}
[data-finish="energy"] .energy-motes{inset:0;background-image:radial-gradient(circle at 18% 34%,#d3f3ffff 0 2.2px,#8fd8ffbd 2.8px,#8fd8ff55 5.8px,#fff0 10px),radial-gradient(circle at 82% 29%,#eee8ffff 0 2px,#bca9ffad 2.8px,#bca9ff4d 5.5px,#fff0 10px),radial-gradient(circle at 72% 68%,#c4f4ffff 0 2.3px,#78d6ffb5 3px,#78d6ff4d 6px,#fff0 10px),radial-gradient(circle at 24% 79%,#f2eaffff 0 2.1px,#c9b8ffad 2.8px,#c9b8ff4d 5.8px,#fff0 10px),radial-gradient(circle at 90% 82%,#d3f3ffff 0 1.9px,#8fd8ff9e 2.8px,#8fd8ff45 5.5px,#fff0 10px),radial-gradient(circle at 8% 58%,#e9e0ffff 0 2px,#b9a4ff9e 2.8px,#b9a4ff45 5.5px,#fff0 10px),radial-gradient(circle at 58% 18%,#f4fbffff 0 1.6px,#92ddff8c 2.5px,#92ddff3d 5px,#fff0 9px),radial-gradient(circle at 43% 73%,#eee7ffff 0 1.6px,#bda8ff8c 2.5px,#bda8ff3d 5px,#fff0 9px);mix-blend-mode:screen;opacity:calc(.12 + var(--distance)*.38);filter:drop-shadow(0 0 2px #9edfff55);animation:energyDrift 8s ease-in-out infinite alternate}
[data-finish="energy"] .energy-motes::after{content:"";position:absolute;inset:0;background-image:radial-gradient(circle,#e6f8ff 0 1.1px,#fff0 3.5px),radial-gradient(circle,#e6d9ff 0 1px,#fff0 3.2px);background-size:61px 57px,97px 83px;background-position:calc(var(--px)*42px) calc(var(--py)*-31px),calc(var(--px)*-53px) calc(var(--py)*39px);mix-blend-mode:screen;opacity:calc(.08 + var(--distance)*.25)}
[data-finish="energy"] .energy-trail{inset:66px 8px 98px;border:2px solid #bdeeffd9;border-radius:50%;mask-image:linear-gradient(90deg,#0000 1%,#000 18% 82%,#0000 99%);filter:drop-shadow(0 0 5px #8fd8ffcc) drop-shadow(0 0 12px #9b83ff66);mix-blend-mode:screen;opacity:calc(.16 + var(--distance)*.62);transform:rotate(calc(-23deg + var(--px)*12deg)) scaleY(.54)}
[data-finish="energy"] .energy-trail::after{content:"";position:absolute;inset:26px -18px;border:2px solid #d6c9ffd0;border-radius:50%;transform:rotate(48deg) scaleY(.72);mask-image:linear-gradient(100deg,#0000 4%,#000 24% 76%,#0000 96%);filter:drop-shadow(0 0 4px #c2b5ffb0);}
[data-finish="energy"] .energy-crest{left:154px;top:238px;width:158px;height:116px;border:2px solid #9de6ffd1;border-left-color:#cfc0ffdd;border-radius:50%;transform:rotate(-18deg) scaleY(.62);mask-image:linear-gradient(90deg,#0000 0%,#000 18% 82%,#0000 100%);mix-blend-mode:screen;filter:drop-shadow(0 0 5px #8fd8ffcc) drop-shadow(0 0 10px #b598ff66);opacity:calc(.14 + var(--distance)*.58)}
[data-finish="energy"] .energy-crest::after{content:"";position:absolute;inset:10px -12px;border:2px solid #cbbdffd0;border-radius:50%;transform:rotate(42deg) scaleY(.72);mask-image:linear-gradient(100deg,#0000 0%,#000 22% 78%,#0000 100%)}
@keyframes energyDrift{from{background-position:0 0}to{background-position:8px -12px}}
.paused [data-finish="energy"] .energy-motes{animation-play-state:paused}
@media(prefers-reduced-motion:reduce){[data-finish="energy"] .energy-motes{animation:none!important}}

.foil-glints{background-image:radial-gradient(circle at 14% 22%,rgb(255 255 255/calc(var(--g1)*.95)) 0 1.1px,#fff0 2.3px),radial-gradient(circle at 81% 17%,rgb(255 236 250/calc(var(--g2)*.95)) 0 1.1px,#fff0 2.3px),radial-gradient(circle at 70% 46%,rgb(226 248 255/calc(var(--g3)*.9)) 0 1px,#fff0 2.1px),radial-gradient(circle at 24% 58%,rgb(255 250 224/calc(var(--g2)*.9)) 0 1px,#fff0 2.1px),radial-gradient(circle at 88% 63%,rgb(255 255 255/calc(var(--g1)*.9)) 0 1.1px,#fff0 2.3px),radial-gradient(circle at 9% 74%,rgb(236 226 255/calc(var(--g3)*.9)) 0 1px,#fff0 2.1px),radial-gradient(circle at 57% 9%,rgb(255 255 255/calc(var(--g3)*.85)) 0 1px,#fff0 2px),radial-gradient(circle at 36% 33%,rgb(255 240 248/calc(var(--g1)*.8)) 0 .9px,#fff0 1.9px),radial-gradient(circle at 93% 36%,rgb(230 250 255/calc(var(--g2)*.85)) 0 1px,#fff0 2px)}


[data-tier="N"] .background-finish,[data-tier="N"] .foil-clip .holo-card__sparkle{display:none}


[data-tier="SSR"] .card-stock{background:linear-gradient(145deg,#0d1a2b,#263b50 48%,#0b1728);box-shadow:0 18px 28px #0007,0 4px 7px #0008,inset 1px 1px 1px #fff5,inset -2px -2px 2px #020b18aa}
[data-tier="SSR"] .foil-band{display:block;position:absolute;inset:0;background:linear-gradient(115deg,#fff0 0 42%,#ffe6a8d9 48%,#fffaea 50%,#ffcf6ee0 52%,#fff0 58% 100%) calc(50% - var(--px)*90%) calc(50% - var(--py)*70%)/300% 300% no-repeat;mix-blend-mode:screen;opacity:calc(var(--distance)*.9)}
[data-tier="SSR"] .foil-clip .holo-card__sparkle{opacity:calc(.1 + var(--distance)*.16)}
[data-tier="SSR"] .sea-world::before{content:"";position:absolute;inset:-45%;background:repeating-conic-gradient(from calc(var(--edge)*.35) at 52% 44%,#ffe7b014 0 4deg,#0000 4deg 14deg);mix-blend-mode:screen;opacity:calc(.2 + var(--distance)*.45)}
[data-tier="SSR"] .frame-finish{background:linear-gradient(115deg,var(--gold)) calc(50% + var(--px)*120%) calc(50% + var(--py)*90%)/280% 280% border-box}
[data-tier="SSR"] .outer-frame{border-color:#f0d49ab8;box-shadow:inset 0 0 0 3px #2a1c0540}
[data-tier="SSR"] .rarity{background:linear-gradient(135deg,#fff6dd,#f0c675 50%,#ffe9b0);color:#5a4213}
[data-tier="SSR"] .rarity-star{background:#f0c675}


:is([data-tier="UR"],[data-display-tier="UR"]) .rarity-crown{display:block}
:is([data-tier="UR"],[data-display-tier="UR"]) .card-stock{background:linear-gradient(115deg,var(--iris)) calc(50% - var(--px)*90%) calc(50% - var(--py)*70%)/320% 320% no-repeat,linear-gradient(135deg,#121c34,#1d2d50)}
:is([data-tier="UR"],[data-display-tier="UR"]) .foil-glints{display:block;opacity:calc(.22 + var(--distance)*.85)}
:is([data-tier="UR"],[data-display-tier="UR"]) .water-orbit{border-color:#cbb6ff59;box-shadow:0 0 16px #9a7bff33;transform:rotate(calc(-26deg + var(--px)*36deg)) scaleY(.62)}
:is([data-tier="UR"],[data-display-tier="UR"]) .orbit-two{border-color:#9fd8ff5c;transform:rotate(calc(35deg + var(--px)*42deg)) scaleY(.61)}
:is([data-tier="UR"],[data-display-tier="UR"]) .constellation{filter:drop-shadow(0 0 4px #bcd6ff);opacity:calc(.55 + var(--distance)*.45)}
:is([data-tier="UR"],[data-display-tier="UR"]) .foil-band{display:block;position:absolute;inset:0;background:linear-gradient(115deg,#fff0 0 43%,#ffd6f0b8 48%,#fff 50%,#cfe4ffbd 52%,#fff0 57% 100%) calc(50% - var(--px)*90%) calc(50% - var(--py)*70%)/300% 300% no-repeat;mix-blend-mode:screen;opacity:calc(var(--distance)*.75)}
:is([data-tier="UR"],[data-display-tier="UR"]) .frame-finish{background:linear-gradient(115deg,var(--iris)) calc(50% + var(--px)*120%) calc(50% + var(--py)*90%)/280% 280% border-box}
:is([data-tier="UR"],[data-display-tier="UR"]) .outer-frame{border:1.2px solid transparent;background:linear-gradient(115deg,var(--iris)) calc(50% - var(--px)*90%) calc(50% - var(--py)*70%)/260% 260% border-box;mask:linear-gradient(#fff 0 0) padding-box,linear-gradient(#fff 0 0);mask-composite:exclude;box-shadow:inset 0 0 0 1px #0b20371a}
:is([data-tier="UR"],[data-display-tier="UR"]) .background-finish .holo-card__sparkle{opacity:calc(.2 + var(--distance)*.32)}
:is([data-tier="UR"],[data-display-tier="UR"]) .rarity{background:conic-gradient(from 210deg at 50% 46%,#ffffff70 0 60deg,#fff0 60deg 120deg,#ffffff45 120deg 180deg,#1f2d4712 180deg 240deg,#ffffff5c 240deg 300deg,#fff0 300deg),linear-gradient(115deg,var(--iris)) calc(50% - var(--px)*200%) calc(50% - var(--py)*160%)/300% 300%;color:#2f2a55}
:is([data-tier="UR"],[data-display-tier="UR"]) .rarity-star{background:linear-gradient(115deg,var(--iris)) calc(50% - var(--px)*220%) calc(50% - var(--py)*180%)/300% 300%}


.tier-picker{border:0;margin:0 0 10px;padding:0;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;min-width:0}
.tier-picker legend{font-size:11px;color:var(--muted);margin:0 0 10px;padding:0}
.tier-picker label{position:relative;min-width:0}
.tier-picker input{position:absolute;opacity:0;width:1px;height:1px}
.tier-picker label>span{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-height:44px;padding:4px 2px;border:1px solid var(--rule);border-radius:7px;font-size:11px;line-height:1.1;color:var(--muted);cursor:pointer;white-space:nowrap}
.tier-picker b{font:700 15px/1 var(--display);color:var(--ink)}
.tier-picker input:checked+span{background:var(--ink);color:var(--desk);border-color:var(--ink)}
.tier-picker input:checked+span b{color:var(--desk)}
.tier-picker input:focus-visible+span{outline:3px solid var(--accent);outline-offset:3px}
.tier-note{font-size:12px;line-height:1.7;color:var(--muted);margin:0 0 22px;min-height:41px;max-width:30ch}

.identity{top:22px;left:23px;right:23px;align-items:flex-start;gap:12px;text-shadow:0 1px 3px #031728b3}
.identity>.brand-lockup{position:relative;display:grid;grid-template-columns:16px max-content;grid-template-rows:21px 10px;column-gap:5px;row-gap:3px;height:auto;padding:0;color:#eaf0ec}
.brand-icon{grid-column:1;grid-row:1;align-self:center;width:16px;height:14px;background:#ded9c9;mask:url("/api/usage-stats/card-assets/deepseek-fish-logo.svg") center/contain no-repeat}
.brand-lockup strong{grid-column:2;grid-row:1;margin:0;align-self:center;font:600 15px/1.1 CardCinzel,serif;letter-spacing:-.02em;color:#ede8d9}
.brand-lockup .edition{position:static;grid-column:1/3;grid-row:2;margin:0;font:500 8px/1.1 var(--body);letter-spacing:.12em;color:#ccdcda;white-space:nowrap}
.identity>.model-tag{position:relative;top:auto;right:auto;min-width:0;height:auto;padding:0;font:500 18px/1.3 var(--body);letter-spacing:.1em;color:#f4efe2;white-space:nowrap;background:none;border:0;clip-path:none;box-shadow:none}
.subtitle-plane .signature{display:none}
.card-size[data-display-tier="UR"] .rarity{right:24px;top:59px;width:59px;height:58px;min-height:0;padding:8px 0 0;display:flex;align-items:center;justify-content:flex-start;flex-direction:column;gap:4px;color:#e7d8b8;background:none;clip-path:none;box-shadow:none;text-shadow:0 2px 3px #031728b3}
.card-size[data-display-tier="UR"] .rarity::before{content:none}
.card-size[data-display-tier="UR"] .rarity b{font:600 27px/1 CardCinzel,serif;letter-spacing:.01em;color:inherit}
.card-size[data-display-tier="UR"] .rarity small{font:500 10px/1 var(--body);letter-spacing:.24em;margin-left:.24em;color:#e3d7bb}
.card-size[data-display-tier="UR"] .rarity-crown,.card-size[data-display-tier="UR"] .rarity-star{display:none}
.card-size[data-display-tier="UR"] .ledger{left:24px;right:24px;bottom:37px;min-height:49px;padding:7px 0 0;display:flex;align-items:flex-end;justify-content:space-between;gap:12px;border:0;border-top:1px solid #ccdbd680;border-radius:0;background:none;clip-path:none;box-shadow:none;color:#f2f1e8}
.card-size[data-display-tier="UR"] .ledger::before{content:"";position:absolute;inset:-18px -3px -15px;z-index:-1;background:linear-gradient(180deg,#071c2c00,#071c2cc7 30%,#071c2cd9 65%,#071c2c00);mask-image:linear-gradient(90deg,#0000,#000 4% 96%,#0000);pointer-events:none}
.card-size[data-display-tier="UR"] .ledger-total{display:block;min-width:0}
.card-size[data-display-tier="UR"] .ledger-total small{display:block;margin:0 0 4px;font:500 10px/1.1 var(--body);letter-spacing:.09em;color:#d0dedb}
.card-size[data-display-tier="UR"] .ledger-total strong{display:block;font:500 31px/1 CardCinzel,serif;letter-spacing:-.025em;color:#f4efdf;white-space:nowrap;font-variant-numeric:tabular-nums}
.card-size[data-display-tier="UR"] .ledger-total strong span{font:500 13px/1 var(--body);margin-left:5px;color:#e0e9df}
.card-size[data-display-tier="UR"] .ledger-meta{display:flex;flex-direction:column;gap:5px;align-self:flex-end;padding-bottom:1px;border:0;text-align:right;font:400 10px/1.2 var(--body);letter-spacing:.03em;color:#cededb;white-space:nowrap}
.card-size[data-display-tier="UR"] .ledger-meta span{display:block}
.card-size[data-display-tier="UR"] .ledger-meta span:first-child{font-weight:600;color:#e8e9df}
.card-size[data-display-tier="UR"] .serial{left:25px;right:25px;bottom:14px;min-height:0;padding:0;border:0;background:none;box-shadow:none;gap:8px;align-items:center;justify-content:space-between;font:500 8px/1 var(--body);letter-spacing:.08em;color:#becfce;font-variant-numeric:tabular-nums}
.serial-rule{display:none}
.serial-mark,.serial-finish{white-space:nowrap}
.card-size[data-tier] .back-type{opacity:.22;text-shadow:none}
[data-tier="SSR"] .frame-finish{display:none}
[data-tier="SSR"] .outer-frame{border:2px solid #f0d49ab8;box-shadow:inset 0 0 0 2px #2a1c0540,0 0 0 1px #ffe9b044}
[data-model-mark="plain"] .etched-foil,[data-model-mark="plain"] .whale-relief,[data-model-mark="plain"] .foil-band{display:none!important}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .water-emboss{opacity:calc(.16 + var(--distance)*.26)}
:is([data-tier="PR"],[data-tier="N"],[data-tier="R"],[data-tier="SR"]) .whale-relief{mask-position:calc(100% + 90px) calc(100% + 50px);-webkit-mask-position:calc(100% + 90px) calc(100% + 50px);opacity:calc(.3 + var(--distance)*.32)}
:is([data-tier="PR"],[data-tier="R"],[data-tier="SR"]) .laser-grating{background-position:calc(var(--px)*-210px) calc(var(--py)*-135px)/100% 100%,calc(var(--px)*235px) calc(var(--py)*102px)/100% 100%}

[data-tier="PR"] .rarity{background:linear-gradient(155deg,#f1f5f3 0%,#cad9dd 56%,#e5e4e8 100%);color:#18374a}
[data-finish="energy"] .energy-motes{opacity:calc(.16 + var(--distance)*.46)}
[data-finish="energy"] .energy-trail{opacity:calc(.2 + var(--distance)*.7)}
[data-finish="energy"] .energy-crest{opacity:calc(.18 + var(--distance)*.66)}
.paused [data-finish="energy"] .energy-motes{animation-play-state:paused}
.card-size[data-display-tier="UR"] .back-type{display:none}
@media(max-width:389px){
  .brand-lockup .edition{font-size:10px;letter-spacing:.045em}
  .card-size[data-display-tier="UR"] .rarity small{font-size:12.5px;letter-spacing:.14em;margin-left:.14em}
  .card-size[data-display-tier="UR"] .ledger-total small{font-size:12.5px}
  .card-size[data-display-tier="UR"] .ledger-meta{font-size:12.5px}
  .card-size[data-display-tier="UR"] .serial{font-size:9.6px;letter-spacing:.035em}
}


:scope{--archive-ink:#eee8da;--archive-muted:#c5d7d5;--archive-metal:#e5d1a7;--archive-small:10px;--archive-meta:10px}

.archive-page{max-width:1120px;margin:auto;padding:30px 36px 24px}
.archive-header{display:flex;justify-content:space-between;align-items:center;gap:24px;padding-bottom:23px;border-bottom:1px solid var(--rule)}
.archive-header h1{font-size:26px;font-weight:550;line-height:1.4;letter-spacing:.025em;margin:0;text-wrap:balance}
.archive-header p{color:var(--muted);font-size:13px;line-height:1.7;margin:7px 0 0;text-wrap:pretty}
.archive-layout{display:grid;grid-template-columns:minmax(0,480px) minmax(0,1fr);align-items:center;gap:62px;padding:35px 0 28px}
.archive-stage{position:relative;display:grid;grid-template-columns:minmax(0,1fr);place-items:center;min-width:0;min-height:580px;padding:44px 36px 52px;overflow:visible}
.archive-stage .card-size{width:340px;max-width:100%;isolation:auto}
.archive-stage .card-controller{cursor:grab}
.archive-stage .card-controller:active{cursor:grabbing}
.archive-stage::after{content:"";position:absolute;bottom:27px;left:50%;width:230px;height:19px;transform:translateX(-50%);background:#0005;border-radius:50%;filter:blur(16px);pointer-events:none}
.archive-plane{color:var(--archive-ink);font-family:var(--body);font-weight:400;text-shadow:0 1px 2px #031421a6;transform-style:preserve-3d}
.archive-brand{position:absolute;top:24px;right:24px;display:flex;flex-direction:column;align-items:flex-end;gap:8px;color:var(--archive-ink)}
.archive-logo{display:block;width:28px;height:21px;background:currentColor;mask:url("/api/usage-stats/card-assets/deepseek-fish-logo.svg") center/contain no-repeat}
.archive-brand>span:last-child{font:600 11.5px/1.1 "Segoe UI","Microsoft YaHei",sans-serif;letter-spacing:-.01em}
.archive-name{position:absolute;top:164px;right:20px;writing-mode:vertical-rl;white-space:nowrap;font:600 24px/1.15 ArchiveSong,"Microsoft YaHei",serif;letter-spacing:.11em;color:var(--archive-ink)}
.archive-grade{position:absolute;right:22px;top:254px;display:flex;align-items:center;flex-direction:column;gap:5px;min-width:43px;color:var(--archive-metal)}
.archive-grade b{font:500 27px/1 CardCinzel,serif;letter-spacing:.01em;text-shadow:0 1px 2px #031421cc,0 -.35px 0 #fff6}
.archive-grade>span{font:500 var(--archive-small)/1.2 var(--body);letter-spacing:.18em;margin-left:.18em;color:#e2d9c1}
.archive-trace{position:absolute;right:20px;top:71px;width:42px;height:91px;color:#b6cfd18c}
.archive-trace svg{display:block;width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:.7}
.archive-reading{position:absolute;left:26px;right:24px;top:396px;display:flex;align-items:baseline;justify-content:space-between;gap:12px;border-top:1px solid #bacfd15e;padding-top:10px}
.archive-reading-label{display:flex;align-items:center;gap:6px;color:var(--archive-muted);font:400 var(--archive-small)/1.2 var(--body);letter-spacing:.045em;white-space:nowrap}
.archive-tide{display:block;flex-shrink:0;width:19px;height:15px;fill:none;stroke:#c5d6d0;stroke-width:1.1;stroke-linecap:round}
.archive-tide circle{stroke:none;fill:currentColor}
.archive-reading>strong{display:block;white-space:nowrap;font:700 32px/.92 Rajdhani,sans-serif;letter-spacing:.005em;color:#f1eee1;font-variant-numeric:lining-nums tabular-nums}
.archive-number{display:inline-flex;align-items:baseline;vertical-align:baseline}
.archive-digit{display:block;flex:0 0 .54em;width:.54em;text-align:center}
.archive-decimal{display:block;flex:0 0 .18em;width:.18em;text-align:center}
.archive-unit{margin-left:5px;font:500 12px/1 var(--body);letter-spacing:0;color:#dfe7dd}
.archive-foot{position:absolute;left:27px;right:25px;bottom:19px;display:flex;justify-content:space-between;align-items:center;gap:12px;font:400 var(--archive-meta)/1.2 var(--body);letter-spacing:.045em;font-variant-numeric:tabular-nums;color:var(--archive-muted)}
.archive-foot>span:last-child{letter-spacing:.015em}
.archive-stock-shade{position:absolute;inset:365px 9px 9px;border-radius:0 0 9px 9px;background:linear-gradient(180deg,#04182a00,#04182ae6 76%);pointer-events:none}
.archive-inspector{min-width:0;max-width:420px}
.archive-inspector h2{font-size:22px;font-weight:550;line-height:1.45;letter-spacing:.015em;margin:0 0 13px;text-wrap:balance}
.archive-intro{font-size:13px;line-height:1.85;color:var(--muted);margin:0 0 22px;max-width:none;text-wrap:pretty}
.archive-notes{margin:0 0 25px;display:grid;gap:16px}
.archive-notes dt{font-size:12px;font-weight:600;line-height:1.5;color:var(--ink);margin:0 0 4px}
.archive-notes dd{font-size:12px;line-height:1.75;color:var(--muted);margin:0;max-width:none;text-wrap:pretty}
.archive-inspector .view-picker{max-width:330px;margin-bottom:19px}
.archive-inspector .depth-control{max-width:330px;margin-bottom:16px}
.archive-inspector .control-actions{flex-wrap:wrap;max-width:360px}
.archive-inspector .control-actions .button{flex:1 1 auto;min-width:92px;padding-inline:10px}
.archive-inspector .live-status{margin-top:12px;max-width:none}
.archive-footer{border-top:1px solid var(--rule);padding-top:13px;color:var(--muted);font-size:11px;line-height:1.8}
.archive-footer p{margin:3px 0;text-wrap:pretty}
.archive-footer a{color:inherit;text-decoration-color:var(--rule);text-underline-offset:4px}
@media(max-width:900px){.archive-page{padding:26px 28px 22px}.archive-layout{gap:26px;grid-template-columns:minmax(0,1.1fr) minmax(230px,.9fr)}.archive-stage{padding-inline:22px;min-height:565px}.archive-header h1{font-size:24px}.archive-inspector h2{font-size:20px}.archive-notes{gap:13px}.archive-intro{font-size:12px}}
@media(max-width:700px){.archive-page{padding:22px 20px}.archive-header{align-items:flex-start;gap:14px;padding-bottom:17px}.archive-header h1{font-size:21px}.archive-header p{font-size:12px;max-width:23ch}.archive-header .button{flex-shrink:0;padding-inline:11px;font-size:11px}.archive-layout{display:block;padding-top:0}.archive-stage{min-height:0;padding:48px 22px 49px}.archive-stage::after{bottom:22px;width:190px}.archive-inspector{max-width:380px;margin:auto;padding:9px 0 26px}.archive-inspector h2{font-size:21px}.archive-intro,.archive-notes dd{max-width:none}.archive-inspector .view-picker,.archive-inspector .depth-control,.archive-inspector .control-actions{max-width:none}.archive-footer{font-size:11px}}
@media(max-width:389px){:scope{--archive-small:12.5px;--archive-meta:12.5px}.archive-page{padding:20px 16px}.archive-header h1{font-size:20px}.archive-stage{padding-inline:12px}.archive-brand>span:last-child{font-size:12.5px}.archive-name{font-size:24px}.archive-grade>span{font-size:12.5px}.archive-reading-label{gap:4px;font-size:12.5px}.archive-reading>strong{font-size:33px}.archive-unit{font-size:13px;margin-left:4px}.archive-foot{font-size:12.5px}}
@media(prefers-reduced-motion:reduce){.archive-stage .card-controller{cursor:default}}


.silver-study{--art-clip:inset(0 0 154px 0)}
.silver-study .card-stock{background:linear-gradient(145deg,#0a1c2d,#123a4c 57%,#071a2b);box-shadow:0 16px 28px #0006,0 4px 7px #0007,inset .7px .7px .6px #adc4c64d,inset -1px -1px .7px #020b15c9}
.silver-study .background-plane>.layer-slice .card-stock{background:#4a646e}
.silver-study .frame-plane::before{content:none}
.silver-cut,.silver-inner,.silver-iris{position:absolute;display:block;pointer-events:none}
.silver-cut,.silver-iris{inset:2px;border:1.15px solid transparent;border-radius:15px;mask:linear-gradient(#fff 0 0) padding-box,linear-gradient(#fff 0 0);-webkit-mask:linear-gradient(#fff 0 0) padding-box,linear-gradient(#fff 0 0);mask-composite:exclude;-webkit-mask-composite:xor}
.silver-cut{background:linear-gradient(calc(132deg + var(--px)*18deg),#dbe6e1 0%,#758f96 21%,#b5c7c6 43%,#e3e8dd 59%,#546f7b 81%,#a7bcbc 100%) border-box}
.silver-inner{inset:9px;border:.65px solid #aac1c066;border-radius:8px;box-shadow:inset .5px .5px .5px #071a2b80}
.silver-iris{background:conic-gradient(from calc(var(--edge) - 12deg),#fff0 0deg 36deg,#b7ddd800 37deg,#b7ddd8cc 43deg,#f1e3bddd 49deg,#ddbdc8b8 54deg,#bdd9d5cc 60deg,#bdd9d500 69deg,#fff0 70deg 215deg,#a5d4d900 216deg,#a5d4d9bb 224deg,#d6c1c5aa 232deg,#d9e1c8bb 240deg,#c0d3df00 250deg,#fff0 251deg 360deg) border-box;opacity:calc(var(--distance)*.8);mix-blend-mode:screen;filter:saturate(.65)}
.silver-study .archive-brand{left:26px;right:auto;top:24px;flex-direction:row;align-items:center;gap:6px}
.silver-study .archive-logo{width:18px;height:14px}
.silver-study .archive-brand>span:last-child{font-size:14px}
.silver-study .archive-name{left:27px;right:auto;top:57px;writing-mode:horizontal-tb;font-size:40px;line-height:1.1;letter-spacing:.05em;text-shadow:0 1px 3px #021426,0 -.35px 0 #021426}
.silver-study .archive-grade{top:25px;right:24px;gap:0}
.silver-study .archive-grade b{font-size:31px}
.silver-study .archive-reading{top:407px;border:0;padding-top:0}
.silver-ledge-face{position:absolute;left:9px;right:9px;top:393px;height:68px;display:block;overflow:hidden;background:linear-gradient(180deg,#133447,#0b273b 36%,#0a2336);box-shadow:0 -2.5px 3px #020c1838;pointer-events:none}
.silver-ledge-face::before{content:"";position:absolute;inset:4px 0 0;background:#b5d3d5;mask:var(--model-mark,none) 14px 7px/132px 115px repeat;opacity:.035;pointer-events:none}
.silver-ledge-lip{position:absolute;left:0;right:0;top:0;height:3px;display:block;background:linear-gradient(180deg,#b8cdca9e,#5777818c 37%,#0a1e2f 100%);pointer-events:none}
.silver-return-axis{position:absolute;inset:0;display:block;transform:scaleZ(var(--depth-scale));transform-style:preserve-3d;pointer-events:none}
.silver-ledge-return{position:absolute;left:9px;right:9px;top:461px;height:21.540659px;display:block;transform-origin:50% 0;transform:rotateX(-68.198591deg);background:linear-gradient(180deg,#0a2336,#071a2b 82%,#7e9a9c9c 96%,#071a2b);pointer-events:none}
.scene.is-flat .silver-return-axis{transform:none}
.scene.is-flat .silver-ledge-return{height:8px;transform:none}
.silver-study .card-controller:focus-visible{outline-offset:9px}
.archive-footer .previous-study{display:inline-block;margin-top:3px}


@property --ur-orbit{syntax:"<angle>";inherits:false;initial-value:0deg}
.ur-rim,.ur-foil,.ur-rim-light,.ur-inner{position:absolute;display:block;pointer-events:none}
.ur-rim,.ur-foil,.ur-rim-light{inset:0;border:4.8px solid transparent;border-radius:16px;mask:linear-gradient(#fff 0 0) padding-box,linear-gradient(#fff 0 0);-webkit-mask:linear-gradient(#fff 0 0) padding-box,linear-gradient(#fff 0 0);mask-composite:exclude;-webkit-mask-composite:xor}
.ur-rim{background:linear-gradient(135deg,#d6e1dc,#698494 36%,#b9c9c6 62%,#365466) border-box}
.ur-foil{background:conic-gradient(from var(--ur-orbit),#ff5d91 0deg,#ffad55 42deg,#fff06b 82deg,#71e59a 125deg,#42dceb 171deg,#5f9dff 216deg,#a875ff 260deg,#ee72d0 308deg,#ff5d91 360deg) border-box;animation:urFoilOrbit 14s linear infinite;opacity:1;filter:saturate(1.22) brightness(1.08)}
.ur-rim-light{background:conic-gradient(from calc(var(--edge) - 38deg),#fff0 0deg 42deg,#f8f7dfd9 62deg,#fff0 84deg 218deg,#b8edff88 240deg,#fff0 263deg 360deg) border-box;opacity:calc(.24 + var(--distance)*.48);mix-blend-mode:screen}
.ur-inner{inset:9px;border:.7px solid #c9d7d16b;border-radius:8px;box-shadow:inset .5px .5px .5px #071a2b80}
@keyframes urFoilOrbit{from{--ur-orbit:0deg}to{--ur-orbit:360deg}}
.usage-plaque{position:absolute;left:22px;right:22px;top:392px;height:70px;display:block;overflow:hidden;border:.75px solid #b4cbd9;border-radius:8px;background:linear-gradient(112deg,#fff0 0 40%,#f9ffff80 49%,#b2d1e366 55%,#fff0 64%) calc(50% - var(--px)*90%) 50%/260% 100%,linear-gradient(118deg,#e5edf2,#d1dfed 70%,#c6d8e7);box-shadow:0 3px 5px #03142840,inset 0 .8px .8px #f7ffffa3;pointer-events:none}
.rainbow-study .archive-reading{left:34px;right:34px;top:406px;gap:10px;text-shadow:none}
.rainbow-study .archive-reading-label{color:#35536b;font-weight:500}
.rainbow-study .archive-tide{stroke:#36576b;color:#36576b}
.rainbow-study .archive-reading>strong{color:#19354d;font-size:32px}
.rainbow-study .archive-unit{color:#2f4e65}
.rainbow-study .archive-foot{left:35px;right:35px;bottom:21px;color:#38566e;text-shadow:none}
.card-preview{display:grid;place-items:center;min-height:100vh;min-height:100svh;padding:max(20px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(20px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}
.card-preview .collectible-stage{width:min(364px,100%);min-height:0;padding:32px 12px 36px;grid-template-columns:minmax(0,1fr)}
.card-preview .collectible-stage::after{bottom:19px;width:210px;height:17px}
.card-preview .card-controller{touch-action:pan-y;cursor:grab}
.card-preview .card-controller.dragging{cursor:grabbing}
.card-preview .card-controller:focus-visible{outline-offset:8px}
.rainbow-study.is-offscreen .ur-foil,.rainbow-study.is-document-hidden .ur-foil{animation-play-state:paused}
@media(prefers-color-scheme:light){:scope{color-scheme:light;--desk:#e9edf3;--ink:#1a2942;--muted:#53647e;--rule:#b9c6d8;--panel:#f8faff;--accent:#355b8c}}
@media(max-width:389px){.rainbow-study .archive-reading{left:32px;right:32px}.rainbow-study .archive-reading-label{font-size:12.5px;gap:4px}.rainbow-study .archive-reading>strong{font-size:32px}.rainbow-study .archive-unit{font-size:13px}.rainbow-study .archive-foot{font-size:12.5px;left:33px;right:33px}}
@media(prefers-reduced-motion:reduce){.ur-foil{animation:none}.card-preview .card-controller{cursor:default}}

.original-scale-study{--art-left:0px;--art-top:-2px;--art-width:340px;--art-height:604.444444px;--art-clip:inset(0)}
.original-scale-study:not([data-viewport-rule]){visibility:hidden}

.original-scale-study .raster-face{position:absolute;left:0;top:0;width:340px;height:476px;display:block}
.original-scale-study .character-render{display:none;filter:none;transform:translateZ(0);will-change:transform}
.original-scale-study .scene:not(.is-flat) .character-art{isolation:auto;transform-style:preserve-3d}
.original-scale-study .scene:not(.is-flat) [data-raster-ready="true"]>.character-source{opacity:0;filter:none}
.original-scale-study .scene:not(.is-flat) [data-raster-ready="true"]>.character-render{display:block}
.original-scale-study .scene:not(.is-flat) :is(.archive-brand,.archive-reading-label,.archive-foot){text-shadow:0 .7px .3px #020c20,calc(var(--px)*-2px) calc(2px - var(--py)*2px) 2px #010b20b8}
.original-scale-study .background-wordmark{position:absolute;left:12px;top:103px;z-index:1;display:flex;flex-direction:column;font:700 92px/.82 var(--display);letter-spacing:.02em;color:#75ccef68;text-shadow:0 0 8px #54b9dc36,0 1px #d6f7ff42;mix-blend-mode:screen;pointer-events:none}
.original-scale-study .background-wordmark span{display:block}
.original-scale-study .archive-name{left:18px;right:auto;top:300px;writing-mode:horizontal-tb;font-size:34px;line-height:1;letter-spacing:.06em;color:#f2f7ff;text-shadow:0 1px 3px #021426,0 0 7px #69d9ff66}
.original-scale-study .archive-name::after{display:none}
.original-scale-study .ur-frame-box{position:absolute;inset:10px;border:1.2px solid #d9f5ffdd;border-radius:9px;box-shadow:inset 0 0 0 3px #0e203578,inset 0 0 0 1px #f2ffff60;pointer-events:none}
.original-scale-study .ur-art-window{position:absolute;inset:64px 18px 93px;border:1px solid #c8e7f080;border-radius:34px 4px 34px 4px;box-shadow:0 0 12px #72cbe51c;pointer-events:none}
.original-scale-study .archive-grade{top:21px;right:20px;width:57px;height:60px;display:grid;place-items:center;gap:0;color:#fff4d2;background:linear-gradient(145deg,#effcff,#9dd8e6 43%,#b88cdf 72%,#ffe3ad);clip-path:polygon(13% 0,87% 0,100% 14%,100% 81%,50% 100%,0 81%,0 14%);filter:drop-shadow(0 2px 3px #06152eaa);isolation:isolate}
.original-scale-study .archive-grade::before{content:"";position:absolute;inset:2px;background:linear-gradient(155deg,#172c46e8,#1c4c63dc 56%,#362d61e8);clip-path:inherit;z-index:-1}
.original-scale-study .archive-grade::after{content:"";position:absolute;inset:5px;border:1px solid #eaffff80;clip-path:inherit;pointer-events:none}
.original-scale-study .archive-grade b{font-size:32px;color:#fff8db;text-shadow:0 0 4px #8eeeff,0 1px 2px #06152e}
.original-scale-study .archive-reading{left:29px;right:29px;top:397px;padding:0;border:0;gap:10px;text-shadow:0 1px 2px #041628,0 -1px 1px #041628}
.original-scale-study .archive-reading-label{font-weight:700;color:#f4fbff;gap:0;text-shadow:0 1px 2px #041628,-.5px 0 1px #041628}
.original-scale-study .archive-reading>strong{color:#fff3c7;font-size:35px;text-shadow:0 1px 2px #041628,-.5px 0 1px #041628}
.original-scale-study .archive-unit{color:#ffffff;text-shadow:0 1px 2px #041628}
.original-scale-study .archive-foot{left:29px;right:29px;bottom:23px;color:#f0fbff;font-size:12px;font-weight:600;text-shadow:0 1px 2px #041628,0 0 3px #041628}
.original-scale-study .archive-foot [data-critical="sample"]{color:#eff8ff}
.original-scale-study .archive-foot [data-critical="serial"]{color:#d9f5ff}
@media(max-width:389px){.original-scale-study .archive-reading-label{font-size:12.5px}.original-scale-study .archive-reading>strong{font-size:32px}.original-scale-study .archive-foot{font-size:12.5px}}
.original-scale-study.is-offscreen .energy-motes,.original-scale-study.is-offscreen .ur-foil,.original-scale-study.is-document-hidden .energy-motes,.original-scale-study.is-document-hidden .ur-foil{animation-play-state:paused}
.study-header{margin-bottom:20px;padding-bottom:21px;border-bottom:1px solid var(--rule)}
.study-header h1{font-size:25px;font-weight:550;line-height:1.4;letter-spacing:.02em;margin:0;text-wrap:balance}
.study-header p{font-size:13px;line-height:1.8;color:var(--muted);margin:9px 0 0;max-width:62em;text-wrap:pretty}
.study-page{max-width:1060px;margin:auto;padding:30px 36px 24px}
.full-art-comparison{display:grid;grid-template-columns:minmax(0,1fr);gap:32px;align-items:start}
.surface-study{min-width:0;margin:0}
.surface-study .archive-stage{min-height:0;padding:31px 30px 37px}
.surface-study .archive-stage::after{bottom:20px;width:210px;height:17px}
.surface-study .card-controller{touch-action:pan-y;cursor:pointer}
.surface-study .card-controller.dragging{cursor:grabbing}
.surface-study figcaption{max-width:340px;margin:auto;padding-top:7px}
.surface-study figcaption h2{font-size:17px;font-weight:550;line-height:1.45;letter-spacing:.02em;margin:0 0 7px;text-wrap:balance}
.surface-study figcaption p{font-size:12px;line-height:1.8;color:var(--muted);margin:0;text-wrap:pretty}
.study-footer{border-top:1px solid var(--rule);margin-top:26px;padding-top:13px;font-size:11px;line-height:1.8;color:var(--muted)}
.study-footer p{margin:3px 0;text-wrap:pretty}
.study-footer a{color:inherit;text-decoration-color:var(--rule);text-underline-offset:4px}
@media(max-width:900px){.study-page{padding:26px 28px 22px}.full-art-comparison{gap:16px}.surface-study .archive-stage{padding-inline:18px}}
@media(max-width:700px){.study-page{padding:22px 20px}.study-header h1{font-size:21px}.study-header p{font-size:12px}.full-art-comparison{grid-template-columns:minmax(0,1fr);gap:27px}.surface-study .archive-stage{padding:27px 18px 33px}.surface-study figcaption{padding-top:3px}.study-footer{margin-top:25px}}
@media(max-width:389px){.study-page{padding-inline:16px}.surface-study .archive-stage{padding-inline:12px}}
@media(prefers-reduced-motion:reduce){.card-presenter,.card-popover-rotation{transition:none!important}}

.card-presenter{position:absolute;left:0;top:0;width:100%;height:100%;transform-origin:50% 50%;transform-style:preserve-3d;z-index:0;pointer-events:none}
.card-popover-rotation{position:absolute;inset:0;transform-origin:50% 50%;transform-style:preserve-3d;pointer-events:none}

.card-presenter>.card-popover-rotation>.card-scale{pointer-events:none}
.card-presenter .card-controller{pointer-events:auto}
.card-size.is-popover{z-index:50}

.card-size.is-popover .card-presenter{z-index:60}

.original-scale-study .card-scale{transform:none;zoom:var(--card-zoom,var(--card-scale,1))}
.card-size.is-closing .card-presenter{z-index:60}
.card-size.is-popover .card-controller{cursor:pointer}
.card-size.is-popover .card-controller.dragging{cursor:grabbing}
:scope.has-popover .surface-study:not(.is-active){opacity:.46;transition:opacity 240ms ease}
:scope:not(.has-popover) .surface-study{transition:opacity 240ms ease}
.card-popover-rotation::after{content:"";position:absolute;inset:0;border:4px solid #7d9db2;border-radius:17px;background:url("/api/usage-stats/card-assets/deepseek-fish-logo.svg") center/42% auto no-repeat,radial-gradient(ellipse at 50% 42%,#265678,#091d31 72%);box-shadow:inset 0 0 0 7px #10283e,inset 0 0 0 8px #a2bfd680;transform:rotateY(180deg) translateZ(4px);backface-visibility:hidden;pointer-events:none}
.card-size.is-popover .scene,.card-size.is-popover .scene *{backface-visibility:hidden}




.original-scale-study[data-display-tier="SSR"]{--art-top:12px}
.original-scale-study[data-display-tier="SSR"] .card-stock{background:linear-gradient(145deg,#211806,#4a3714 48%,#1a1206);box-shadow:0 18px 28px #0007,0 4px 7px #0008,inset 1px 1px 1px #ffe9b055,inset -2px -2px 2px #0c0802aa}
[data-display-tier="SSR"] .ur-rim,[data-display-tier="SSR"] .ur-foil,[data-display-tier="SSR"] .ur-rim-light{border-width:3.8px}
[data-display-tier="SSR"] .ur-rim{background:linear-gradient(calc(135deg + var(--px)*40deg),#fff3cf,#b4843a 26%,#ffe7a6 47%,#8c6427 70%,#f6d78e 88%,#a87a34) border-box}

[data-display-tier="SSR"] .ur-foil{background:conic-gradient(from var(--ur-orbit),#fff0 0deg 296deg,#fff1c400 306deg,#fffbeaee 326deg,#ffe1a0aa 334deg,#fff0 348deg 360deg) border-box;mix-blend-mode:screen;filter:none;animation-duration:9s}
[data-display-tier="SSR"] .ur-rim-light{background:conic-gradient(from calc(var(--edge) - 38deg),#fff0 0deg 42deg,#fff6dbe6 62deg,#fff0 84deg 218deg,#ffd98f99 240deg,#fff0 263deg 360deg) border-box;opacity:calc(.2 + var(--distance)*.6)}
[data-display-tier="SSR"] .ur-inner{border-color:#e9cf9480}
.original-scale-study[data-display-tier="SSR"] .ur-frame-box{border-color:#f2d89cdd;box-shadow:inset 0 0 0 3px #1c13057a,inset 0 0 0 1px #fff2cf60,0 0 0 1px #0a070266}
.original-scale-study[data-display-tier="SSR"] .ur-art-window{border-color:#ecca8a78;box-shadow:0 0 12px #f0c6751a}
.original-scale-study[data-display-tier="SSR"] .background-wordmark{color:#efcf8e4c;text-shadow:0 0 8px #e0b26030,0 1px #fff1cc3a}

[data-tier="SSR"] .etched-foil{background:none;mask:none;-webkit-mask:none;opacity:1}
[data-tier="SSR"] .etched-foil::before{content:"";position:absolute;inset:0;background:linear-gradient(112deg,#f6e2b0,#c9a25a 38%,#fff4d6 55%,#b98d45 80%,#f6e2b0) calc(50% - var(--px)*105%) calc(50% - var(--py)*78%)/225% 225%;mask:var(--model-mark,none) 0 0/174px 152px repeat;-webkit-mask:var(--model-mark,none) 0 0/174px 152px repeat;mix-blend-mode:screen;opacity:calc(.06 + var(--distance)*.09)}
[data-tier="SSR"] .foil-glints{display:block;opacity:calc(.3 + var(--distance)*.7)}

[data-tier="SSR"] .foil-glints::after{content:"";position:absolute;inset:0;background-image:radial-gradient(circle,#ffe7a8e0 0 .6px,#fff0 1.7px),radial-gradient(circle,#fff8dcd0 0 .5px,#fff0 1.5px),radial-gradient(circle,#f5cf7ed0 0 .55px,#fff0 1.6px);background-size:79px 71px,113px 97px,151px 131px;background-position:calc(var(--px)*34px) calc(var(--py)*28px),calc(var(--px)*-47px) calc(var(--py)*36px),calc(var(--px)*61px) calc(var(--py)*-43px);opacity:calc(.12 + var(--distance)*.48);pointer-events:none}

[data-reflect="ready"] [data-display-tier="SSR"] .character-gloss{display:block;background:radial-gradient(circle at var(--mx) calc(var(--my)*.79),rgb(255 246 220/calc(.2 + var(--distance)*.7)) 0%,rgb(255 226 160/calc(var(--distance)*.32)) 13%,#fff0 31%) 0 0/100% 100% no-repeat,linear-gradient(160deg,#fff0 0 46%,#ffe2a07a 48.6%,#fff6dcd6 50%,#f5c77a7a 51.4%,#fff0 54% 100%) 0 calc(-404px + var(--py)*340px + var(--px)*80px)/100% 1208px no-repeat;mix-blend-mode:screen;opacity:calc(.14 + var(--distance)*.5)}

.original-scale-study[data-display-tier="SSR"] .background-finish .holo-card__sparkle{filter:sepia(1) saturate(2.4) hue-rotate(-8deg) brightness(1.05) contrast(1.4);opacity:calc(.26 + var(--distance)*.44)}
.original-scale-study[data-display-tier="SSR"] .background-finish .directional-sheen{filter:sepia(.9) saturate(1.7);opacity:calc(.26 + var(--distance)*.46)}
.original-scale-study[data-display-tier="SSR"] .foil-band{opacity:calc(.1 + var(--distance)*.9)}
.original-scale-study[data-display-tier="SSR"] .background-finish::before{content:"";position:absolute;inset:0;background:radial-gradient(circle at var(--mx) var(--my),#fff6dc 0%,#ffe3a05c 16%,#fff0 40%);mix-blend-mode:screen;opacity:calc(.05 + var(--distance)*.22);pointer-events:none}
.original-scale-study[data-display-tier="SSR"] .background-finish::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at var(--mx) var(--my),#fffaf0 0%,#ffe9bf8a 16%,#fff0 40%);mix-blend-mode:overlay;opacity:calc(.22 + var(--distance)*.6);pointer-events:none}
[data-display-tier="SSR"] .ur-rim-light{opacity:calc(.3 + var(--distance)*.62)}
.original-scale-study[data-display-tier="SSR"] .archive-grade{background:linear-gradient(145deg,#fff8e2,#e9c072 42%,#a8772e 70%,#ffe6a6)}
.original-scale-study[data-display-tier="SSR"] .archive-grade::before{background:linear-gradient(155deg,#2b1f0ce8,#4a3512dc 56%,#2a1d0ae8)}
.original-scale-study[data-display-tier="SSR"] .archive-grade::after{border-color:#fff0c880}
.original-scale-study[data-display-tier="SSR"] .archive-grade b{font-size:22px;letter-spacing:-.01em;color:#fff3cf;text-shadow:0 0 4px #ffd27a,0 1px 2px #1c1203}


.original-scale-study:is([data-display-tier="N"],[data-display-tier="R"]){--art-top:12px}






.original-scale-study[data-display-tier="N"]{--mark-foil:#b4bcc2,#b4bcc2}
.original-scale-study[data-display-tier="N"] .card-stock{background:linear-gradient(145deg,#15181c,#2c3238 48%,#121519);box-shadow:0 18px 28px #0007,0 4px 7px #0008,inset 1px 1px 1px #e4eaee30,inset -2px -2px 2px #050607aa}
.original-scale-study[data-display-tier="N"] .sea-world{filter:saturate(.1) brightness(.86)}
.original-scale-study[data-display-tier="N"] .background-wordmark{color:#c4cbd03a;text-shadow:none}
[data-display-tier="N"] .ur-inner{border-color:#c3c9cd55}
.original-scale-study[data-display-tier="N"] .ur-art-window{border-color:#c3c9cd55;box-shadow:none}
.original-scale-study[data-display-tier="N"] .etched-foil::before{opacity:.075}
.original-scale-study[data-display-tier="N"] .etched-foil::after{opacity:.03}
.original-scale-study[data-display-tier="N"] :is(.whale-relief,.water-emboss){opacity:.22}
.original-scale-study[data-display-tier="N"] .sea-world::after{opacity:.7}
[data-display-tier="N"] .ur-foil,[data-display-tier="N"] .ur-rim-light{display:none}

[data-display-tier="N"] .ur-rim{background:#5b6166 border-box}
.original-scale-study[data-display-tier="N"] .ur-frame-box{border-color:#b9c0c599;box-shadow:inset 0 0 0 3px #0a0b0c78,inset 0 0 0 1px #eef1f330}
.original-scale-study[data-display-tier="N"] .archive-grade{background:linear-gradient(145deg,#eceeef,#a9adb0 45%,#74797d 72%,#d6d9db)}
.original-scale-study[data-display-tier="N"] .archive-grade::before{background:linear-gradient(155deg,#1b1e21e8,#2d3236dc 56%,#1a1c1fe8)}
.original-scale-study[data-display-tier="N"] .archive-grade::after{border-color:#e9ecee70}
.original-scale-study[data-display-tier="N"] .archive-grade b{color:#f1f3f4;text-shadow:0 1px 2px #08090a}


.original-scale-study[data-display-tier="R"]{--mark-foil:#8cc4ff,#3f78d8 40%,#e0eeff 55%,#4f86dc 80%,#8cc4ff;--grating-a:#8cc4ff3d;--grating-b:#8cc4ff33}
.original-scale-study[data-display-tier="R"] .card-stock{background:linear-gradient(145deg,#06142e,#11336a 48%,#061430);box-shadow:0 18px 28px #0007,0 4px 7px #0008,inset 1px 1px 1px #cfe2ff44,inset -2px -2px 2px #030a1aaa}
.original-scale-study[data-display-tier="R"] .sea-world{filter:hue-rotate(20deg) saturate(1.25)}
.original-scale-study[data-display-tier="R"] .background-wordmark{color:#86b8ff50;text-shadow:0 0 8px #4f8cff30,0 1px #dceaff3a}
[data-display-tier="R"] .ur-rim{background:linear-gradient(calc(135deg + var(--px)*40deg),#eef5ff,#5a83c4 30%,#cddff8 52%,#2a4f8c 76%,#b3cdf2) border-box}
[data-display-tier="R"] .ur-inner{border-color:#b9d3ff66}
.original-scale-study[data-display-tier="R"] .ur-frame-box{border-color:#cfe0ffcc;box-shadow:inset 0 0 0 3px #06122a7a,inset 0 0 0 1px #e6efff50,0 0 0 1px #03091a66}
.original-scale-study[data-display-tier="R"] .ur-art-window{border-color:#a9c8ff70;box-shadow:0 0 12px #4f8cff1a}
[data-display-tier="R"] .ur-foil{background:linear-gradient(115deg,#fff0 0 38%,#8cc4ff 47%,#eaf3ff 50%,#8cc4ff 53%,#fff0 62% 100%) calc(50% - var(--px)*140%) calc(50% - var(--py)*100%)/300% 300% no-repeat border-box;animation:none;mix-blend-mode:screen;filter:none;opacity:calc(.25 + var(--distance)*.6)}
[data-display-tier="R"] .ur-rim-light{background:conic-gradient(from calc(var(--edge) - 38deg),#fff0 0deg 42deg,#eef5ffd9 62deg,#fff0 84deg 218deg,#9cc4ff88 240deg,#fff0 263deg 360deg) border-box;opacity:calc(.2 + var(--distance)*.5)}
.original-scale-study[data-display-tier="R"] .background-finish .holo-card__sparkle,.original-scale-study[data-display-tier="R"] .foil-clip .holo-card__sparkle{filter:grayscale(1) sepia(1) hue-rotate(180deg) saturate(2.2) contrast(1.3)}
.original-scale-study[data-display-tier="R"] .background-finish .holo-card__sparkle{opacity:calc(.1 + var(--distance)*.22)}
.original-scale-study[data-display-tier="R"] .background-finish .directional-sheen{filter:grayscale(1) sepia(1) hue-rotate(180deg) saturate(1.8);opacity:calc(.16 + var(--distance)*.34)}
.original-scale-study[data-display-tier="R"] .background-finish::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at var(--mx) var(--my),#eef5ff 0%,#bcd6ff66 16%,#fff0 36%);mix-blend-mode:overlay;opacity:calc(.1 + var(--distance)*.4);pointer-events:none}
[data-reflect="ready"] [data-display-tier="R"] .character-gloss{display:block;background:linear-gradient(160deg,#fff0 0 47%,#9cc4ff5c 49%,#eaf3ffa0 50%,#9cc4ff5c 51%,#fff0 53% 100%) 0 calc(-404px + var(--py)*340px + var(--px)*80px)/100% 1208px no-repeat;mix-blend-mode:screen;opacity:calc(.06 + var(--distance)*.3)}
.original-scale-study[data-display-tier="R"] .archive-grade{background:linear-gradient(145deg,#f1f6ff,#8fb2ec 42%,#3c63a8 70%,#d6e5ff)}
.original-scale-study[data-display-tier="R"] .archive-grade::before{background:linear-gradient(155deg,#0a1836e8,#15306ae0 56%,#0a1733e8)}
.original-scale-study[data-display-tier="R"] .archive-grade::after{border-color:#dbe7ff80}
.original-scale-study[data-display-tier="R"] .archive-grade b{color:#eef4ff;text-shadow:0 0 4px #6fa2ff,0 1px 2px #061230}


.original-scale-study[data-display-tier="SR"]{--art-top:12px}
.original-scale-study[data-display-tier="SR"] .card-stock{background:linear-gradient(145deg,#0c0f2e,#24235a 48%,#0a0c26);box-shadow:0 18px 28px #0007,0 4px 7px #0008,inset 1px 1px 1px #d9d4ff44,inset -2px -2px 2px #05061aaa}
[data-display-tier="SR"] .ur-rim,[data-display-tier="SR"] .ur-foil,[data-display-tier="SR"] .ur-rim-light{border-width:3.2px}
[data-display-tier="SR"] .ur-rim{background:linear-gradient(calc(135deg + var(--px)*40deg),#eef0ff,#6c6fa8 30%,#c9cdf2 52%,#3d3f78 76%,#b4b9ea) border-box}

[data-display-tier="SR"] .ur-foil{background:linear-gradient(115deg,#5fe3ff,#8f7bff 30%,#d68bff 50%,#7b8dff 70%,#5fe3ff) calc(50% - var(--px)*120%) calc(50% - var(--py)*90%)/300% 300% border-box;animation:none;mix-blend-mode:screen;filter:none;opacity:calc(.42 + var(--distance)*.45)}
[data-display-tier="SR"] .ur-rim-light{background:conic-gradient(from calc(var(--edge) - 38deg),#fff0 0deg 42deg,#eef4ffd9 62deg,#fff0 84deg 218deg,#b9a8ff88 240deg,#fff0 263deg 360deg) border-box;opacity:calc(.22 + var(--distance)*.55)}
[data-display-tier="SR"] .ur-inner{border-color:#c8c6ff66}
.original-scale-study[data-display-tier="SR"] .ur-frame-box{border-color:#cfd2ffcc;box-shadow:inset 0 0 0 3px #0b0c2a7a,inset 0 0 0 1px #e8e6ff50,0 0 0 1px #05061a66}
.original-scale-study[data-display-tier="SR"] .ur-art-window{border-color:#b9b4ff70;box-shadow:0 0 12px #8f7bff1a}

.original-scale-study[data-display-tier="SR"] .sea-world{filter:hue-rotate(42deg) saturate(1.15) brightness(.78)}
.original-scale-study[data-display-tier="SR"] .background-wordmark{color:#a99cff48;text-shadow:0 0 8px #7b6cff30,0 1px #e6e0ff36}

.original-scale-study[data-display-tier="SR"]{--mark-foil:#6fdcf0,#8f7bff 40%,#d3b8ff 58%,#6f8dff 80%,#6fdcf0;--grating-a:#7fe0f540;--grating-b:#c3a4ff3a;--band:#7fe0f5b0 48.5%,#c9b8ffa0 50%,#a98cff90 52%}
.original-scale-study[data-display-tier="SR"] .background-finish .holo-card__sparkle{filter:hue-rotate(210deg) saturate(1.3) contrast(1.25);opacity:calc(.14 + var(--distance)*.3)}
.original-scale-study[data-display-tier="SR"] .background-finish .directional-sheen{filter:hue-rotate(200deg) saturate(1.2);opacity:calc(.18 + var(--distance)*.36)}
.original-scale-study[data-display-tier="SR"] .background-finish::before{content:"";position:absolute;inset:0;background:linear-gradient(115deg,#fff0 0 30%,#4fd8ff55 42%,#9a7bff66 52%,#d48bff4d 60%,#fff0 72% 100%) calc(50% - var(--px)*140%) calc(50% - var(--py)*100%)/260% 260% no-repeat;mix-blend-mode:color-dodge;opacity:calc(.18 + var(--distance)*.55);pointer-events:none}
.original-scale-study[data-display-tier="SR"] .background-finish::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at var(--mx) var(--my),#f2f0ff 0%,#cfc8ff70 16%,#fff0 38%);mix-blend-mode:overlay;opacity:calc(.14 + var(--distance)*.46);pointer-events:none}

[data-reflect="ready"] [data-display-tier="SR"] .character-gloss{display:block;background:linear-gradient(160deg,#fff0 0 46%,#a9b8ff66 48.6%,#eef0ffb8 50%,#c7a8ff66 51.4%,#fff0 54% 100%) 0 calc(-404px + var(--py)*340px + var(--px)*80px)/100% 1208px no-repeat;mix-blend-mode:screen;opacity:calc(.1 + var(--distance)*.42)}
.original-scale-study[data-display-tier="SR"] .archive-grade{background:linear-gradient(145deg,#f4f3ff,#a9a6e8 42%,#5e5aa6 70%,#d9d6ff)}
.original-scale-study[data-display-tier="SR"] .archive-grade::before{background:linear-gradient(155deg,#151438e8,#26245ce0 56%,#141333e8)}
.original-scale-study[data-display-tier="SR"] .archive-grade::after{border-color:#e4e1ff80}
.original-scale-study[data-display-tier="SR"] .archive-grade b{font-size:24px;color:#efedff;text-shadow:0 0 4px #9c8cff,0 1px 2px #0a0920}


.original-scale-study[data-display-tier="UR"] .background-finish .holo-card__sparkle{opacity:calc(.4 + var(--distance)*.5);filter:brightness(.95) contrast(1.5) saturate(1.3)}
.original-scale-study[data-display-tier="UR"] .background-finish .directional-sheen{opacity:calc(.32 + var(--distance)*.5)}

.original-scale-study[data-display-tier="UR"] .background-finish::before{content:"";position:absolute;inset:0;background:repeating-linear-gradient(115deg,#ff5d9150 0,#ffd36b5c 22px,#71e59a5c 44px,#42dceb66 66px,#7d8cff5c 88px,#d27aff50 110px,#ff5d9150 132px) calc(50% + var(--px)*-220px) calc(50% + var(--py)*-160px)/200% 200% no-repeat;mask:radial-gradient(farthest-corner circle at var(--mx) var(--my),#000 0%,#000a 32%,#0002 78%);-webkit-mask:radial-gradient(farthest-corner circle at var(--mx) var(--my),#000 0%,#000a 32%,#0002 78%);mix-blend-mode:color-dodge;opacity:calc(.2 + var(--distance)*.6);pointer-events:none}
.original-scale-study[data-display-tier="UR"] .background-finish::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at var(--mx) var(--my),#ffffff 0%,#e4f3ff8a 20%,#fff0 52%);mix-blend-mode:overlay;opacity:calc(.26 + var(--distance)*.64);pointer-events:none}
.original-scale-study[data-display-tier="UR"] .foil-glints{opacity:calc(.45 + var(--distance)*.55)}
.original-scale-study[data-display-tier="UR"] .foil-glints::after{opacity:calc(.18 + var(--distance)*.55)}
[data-reflect="ready"] .original-scale-study[data-display-tier="UR"] .character-gloss{background:radial-gradient(circle at var(--mx) calc(var(--my)*.79),rgb(255 255 255/calc(.22 + var(--distance)*.72)) 0%,rgb(214 238 255/calc(var(--distance)*.34)) 13%,#fff0 31%) 0 0/100% 100% no-repeat,linear-gradient(160deg,#fff0 0 46%,#bfeaff8c 48.6%,#fffffff2 50%,#dccfff99 51.4%,#fff0 54% 100%) 0 calc(-404px + var(--py)*340px + var(--px)*80px)/100% 1208px no-repeat;opacity:calc(.24 + var(--distance)*.7)}
[data-display-tier="UR"] .ur-rim-light{opacity:calc(.34 + var(--distance)*.62)}


.tier-comparison{grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr))}

}
.ust-card-runtime{--body:"Segoe UI","Microsoft YaHei",sans-serif;position:relative;min-width:0;isolation:isolate}
.ust-card-runtime .surface-study.archive-stage{padding:24px 18px 32px;min-height:0}
.ust-card-runtime .archive-stage .card-size{width:100%;max-width:280px}
.ust-card-runtime .card-controller{font-size:initial;line-height:normal}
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
				element(Metric, { icon: element(IconToken), label: "累计 Token", value: fmtTokens(s.totalTokens), sub: fmtTokens(s.totalTokens || 0) }),
				element(Metric, { icon: element(IconBolt), label: "单日峰值", value: fmtTokens(s.peakDayTokens), sub: "历史最高一天" }),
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
					marks.push(hitCell(i, 0, "h" + i, title, w.total > 0 ? fmtTokens(w.total) + " tokens" : "当周无用量"));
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
						? "累计 " + fmtTokens(c.cum) + " tokens"
						: (v > 0 ? fmtTokens(c.total) + " tokens · " + c.turns + " 轮" : "当日无用量");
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
						}, "峰值 " + fmtTokens(model.peak.total)),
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
		function fitTrendCallout(pointX, svgWidth) {
			// 11px compact labels can reach 999.99万亿. Reserve a conservative
			// 72px box plus a symmetric 4px inset so dense interior peaks cannot
			// clip at either edge, while keeping the label close to its point.
			const labelWidth = 72;
			const inset = 4;
			const half = labelWidth / 2;
			if (pointX - half >= inset && pointX + half <= svgWidth - inset) {
				return { x: pointX, textAnchor: "middle" };
			}
			if (pointX + labelWidth <= svgWidth - inset) {
				return { x: Math.max(pointX, inset), textAnchor: "start" };
			}
			if (pointX - labelWidth >= inset) {
				return { x: Math.min(pointX, svgWidth - inset), textAnchor: "end" };
			}
			return {
				x: Math.max(inset + half, Math.min(pointX, svgWidth - inset - half)),
				textAnchor: "middle",
			};
		}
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
				element("text", { key: "t0", className: "ust-axis", x: PAD_L, y: PAD_T - 6, textAnchor: "start" }, fmtTokens(peakTotal)),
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
				const callout = fitTrendCallout(x(peakIdx), W);
				return element("g", null,
					element("circle", { className: "ust-peak-ring", cx: x(peakIdx), cy: py, r: 6 }),
					element("text", {
						className: "ust-callout", x: callout.x, y: below ? py + 20 : py - 11,
						textAnchor: callout.textAnchor,
					}, fmtTokens(peakVal)),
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
						element("span", { className: "ust-tip-val" }, fmtTokens(values[i].vals[k])))
					: null);
				placeTip(e, element("div", null,
					element("div", { className: "ust-tip-title" }, (isHour ? fmtDayLabel(singleDate) + " " : "") + xLabel(xData[i])),
					element("div", { className: "ust-tip-body" }, fmtTokens(visTotals[i]) + " tokens"),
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
						element("div", { className: "ust-tip-body" }, fmtTokens(s.total) + " tokens · " + (sum > 0 ? (s.total / sum * 100).toFixed(1) : "0") + "%"),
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
								element("div", { className: "num" }, fmtTokens(sum)),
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
										element("span", { className: "ust-model-sub" }, fmtTokens(s.total)),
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
											element("span", { className: "ust-model-child-val" }, fmtTokens(c.total))))));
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
			const [copied, setCopied] = react.useState(false);
			const copyTimer = react.useRef(null);
			const mounted = react.useRef(false);
			const copySeq = react.useRef(0);
			const id = row && typeof row.id === "string" ? row.id : "";
			const display = row.title || row.label || id || "未知会话";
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
				setCopied(true);
				if (copyTimer.current) clearTimeout(copyTimer.current);
				copyTimer.current = setTimeout(() => {
					copyTimer.current = null;
					if (mounted.current && request === copySeq.current) setCopied(false);
				}, 1600);
			};
			return element("span", { className: "ust-sess-name" },
				element("button", {
					type: "button", className: "ust-sess-label",
					"aria-label": "复制会话 ID " + (id || display),
					onClick: copy,
				}, display),
				element("span", { className: "ust-sess-copy-status" },
					copied ? element("span", { className: "ust-sess-copied", role: "status" }, "已复制会话ID") : null),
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
							element("span", { className: "ust-sess-total", title: fmtTokens(row.total) + " tokens" }, fmtTokens(row.total) + " tokens"),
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
								element("span", { className: "ust-bucket-val" }, fmtTokens(row[field])),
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
							element("span", { className: "ust-drill-total", title: fmtTokens(row.total) + " tokens" }, fmtTokens(row.total) + " tokens"),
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

		// 定版卡面在独立容器运行；所有全局监听器、计时器和 Blob 随 React 卸载释放。
function mountCollectibleCard(host, options) {
  const scope = host.ownerDocument.createElement("div");
  scope.className = "ust-card-runtime";
  const stage = host.ownerDocument.createElement("div");
  stage.className = "archive-stage surface-study";
  const root = host.ownerDocument.createElement("div");
  root.className = "card-size";
  root.dataset.cardUnit = options.family;
  root.dataset.model = options.family;
  root.dataset.displayTier = options.tier;
  root.dataset.tier = options.tier === "UR" ? "PR" : options.tier;
  if (options.tier === "UR") root.dataset.finish = "energy";
  stage.appendChild(root);
  scope.appendChild(stage);
  host.appendChild(scope);
  const ownerDocument = host.ownerDocument, ownerWindow = ownerDocument.defaultView;
  const page = host.closest(".ust-page");
  const cleanups = [], timers = new Set(), frames = new Set(), blobs = new Set();
  let disposed = false;
  function listen(target) {
    return (type, callback, config) => {
      target.addEventListener(type, callback, config);
      cleanups.push(() => target.removeEventListener(type, callback, config));
    };
  }
  const setTimeout = (callback, delay) => {
    const id = ownerWindow.setTimeout(() => { timers.delete(id); if (!disposed) callback(); }, delay);
    timers.add(id); return id;
  };
  const clearTimeout = (id) => { timers.delete(id); ownerWindow.clearTimeout(id); };
  const requestAnimationFrame = (callback) => {
    if (disposed) return null;
    const id = ownerWindow.requestAnimationFrame((now) => { frames.delete(id); if (!disposed) callback(now); });
    frames.add(id); return id;
  };
  const cancelAnimationFrame = (id) => { frames.delete(id); ownerWindow.cancelAnimationFrame(id); };
  const matchMedia = (query) => {
    const media = ownerWindow.matchMedia(query);
    return new Proxy(media, { get(target, key) {
      if (key === "addEventListener") return listen(target);
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    } });
  };
  const observer = (Constructor) => class {
    constructor(callback, config) {
      const instance = new Constructor((...args) => { if (!disposed) callback(...args); }, config);
      cleanups.push(() => instance.disconnect());
      return instance;
    }
  };
  const ResizeObserver = observer(ownerWindow.ResizeObserver);
  const MutationObserver = observer(ownerWindow.MutationObserver);
  const IntersectionObserver = observer(ownerWindow.IntersectionObserver);
  const URL = { createObjectURL(blob) {
    const url = ownerWindow.URL.createObjectURL(blob);
    if (disposed) ownerWindow.URL.revokeObjectURL(url); else blobs.add(url);
    return url;
  }, revokeObjectURL(url) { blobs.delete(url); ownerWindow.URL.revokeObjectURL(url); } };
  const document = new Proxy(ownerDocument, { get(target, key) {
    if (key === "body" || key === "documentElement") return scope;
    if (key === "querySelector" || key === "querySelectorAll") return scope[key].bind(scope);
    if (key === "addEventListener") return listen(target);
    const value = Reflect.get(target, key, target);
    return typeof value === "function" ? value.bind(target) : value;
  } });
  const locals = {};
  const window = new Proxy(ownerWindow, {
    get(target, key) {
      if (key in locals) return locals[key];
      if (key === "addEventListener") return (type, callback, config) => {
        listen(target)(type, callback, config);
        if (type === "scroll" && page) listen(page)(type, callback, config);
      };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" && !/^[A-Z]/.test(String(key)) ? value.bind(target) : value;
    },
    set(target, key, value) { locals[key] = value; return true; },
  });
  var VanillaTilt=function(){"use strict";class t{constructor(e,i={}){if(!(e instanceof Node))throw"Can't initialize VanillaTilt because "+e+" is not a Node.";this.width=null,this.height=null,this.clientWidth=null,this.clientHeight=null,this.left=null,this.top=null,this.gammazero=null,this.betazero=null,this.lastgammazero=null,this.lastbetazero=null,this.transitionTimeout=null,this.updateCall=null,this.event=null,this.updateBind=this.update.bind(this),this.resetBind=this.reset.bind(this),this.element=e,this.settings=this.extendSettings(i),this.reverse=this.settings.reverse?-1:1,this.resetToStart=t.isSettingTrue(this.settings["reset-to-start"]),this.glare=t.isSettingTrue(this.settings.glare),this.glarePrerender=t.isSettingTrue(this.settings["glare-prerender"]),this.fullPageListening=t.isSettingTrue(this.settings["full-page-listening"]),this.gyroscope=t.isSettingTrue(this.settings.gyroscope),this.gyroscopeSamples=this.settings.gyroscopeSamples,this.elementListener=this.getElementListener(),this.glare&&this.prepareGlare(),this.fullPageListening&&this.updateClientSize(),this.addEventListeners(),this.reset(),!1===this.resetToStart&&(this.settings.startX=0,this.settings.startY=0)}static isSettingTrue(t){return""===t||!0===t||1===t}getElementListener(){if(this.fullPageListening)return window.document;if("string"==typeof this.settings["mouse-event-element"]){const t=document.querySelector(this.settings["mouse-event-element"]);if(t)return t}return this.settings["mouse-event-element"]instanceof Node?this.settings["mouse-event-element"]:this.element}addEventListeners(){this.onMouseEnterBind=this.onMouseEnter.bind(this),this.onMouseMoveBind=this.onMouseMove.bind(this),this.onMouseLeaveBind=this.onMouseLeave.bind(this),this.onWindowResizeBind=this.onWindowResize.bind(this),this.onDeviceOrientationBind=this.onDeviceOrientation.bind(this),this.elementListener.addEventListener("mouseenter",this.onMouseEnterBind),this.elementListener.addEventListener("mouseleave",this.onMouseLeaveBind),this.elementListener.addEventListener("mousemove",this.onMouseMoveBind),(this.glare||this.fullPageListening)&&window.addEventListener("resize",this.onWindowResizeBind),this.gyroscope&&window.addEventListener("deviceorientation",this.onDeviceOrientationBind)}removeEventListeners(){this.elementListener.removeEventListener("mouseenter",this.onMouseEnterBind),this.elementListener.removeEventListener("mouseleave",this.onMouseLeaveBind),this.elementListener.removeEventListener("mousemove",this.onMouseMoveBind),this.gyroscope&&window.removeEventListener("deviceorientation",this.onDeviceOrientationBind),(this.glare||this.fullPageListening)&&window.removeEventListener("resize",this.onWindowResizeBind)}destroy(){clearTimeout(this.transitionTimeout),null!==this.updateCall&&cancelAnimationFrame(this.updateCall),this.element.style.willChange="",this.element.style.transition="",this.element.style.transform="",this.resetGlare(),this.removeEventListeners(),this.element.vanillaTilt=null,delete this.element.vanillaTilt,this.element=null}onDeviceOrientation(t){if(null===t.gamma||null===t.beta)return;this.updateElementPosition(),this.gyroscopeSamples>0&&(this.lastgammazero=this.gammazero,this.lastbetazero=this.betazero,null===this.gammazero?(this.gammazero=t.gamma,this.betazero=t.beta):(this.gammazero=(t.gamma+this.lastgammazero)/2,this.betazero=(t.beta+this.lastbetazero)/2),this.gyroscopeSamples-=1);const e=this.settings.gyroscopeMaxAngleX-this.settings.gyroscopeMinAngleX,i=this.settings.gyroscopeMaxAngleY-this.settings.gyroscopeMinAngleY,s=e/this.width,n=i/this.height,l=(t.gamma-(this.settings.gyroscopeMinAngleX+this.gammazero))/s,a=(t.beta-(this.settings.gyroscopeMinAngleY+this.betazero))/n;null!==this.updateCall&&cancelAnimationFrame(this.updateCall),this.event={clientX:l+this.left,clientY:a+this.top},this.updateCall=requestAnimationFrame(this.updateBind)}onMouseEnter(){this.updateElementPosition(),this.element.style.willChange="transform",this.setTransition()}onMouseMove(t){null!==this.updateCall&&cancelAnimationFrame(this.updateCall),this.event=t,this.updateCall=requestAnimationFrame(this.updateBind)}onMouseLeave(){this.setTransition(),this.settings.reset&&requestAnimationFrame(this.resetBind)}reset(){this.onMouseEnter(),this.fullPageListening?this.event={clientX:(this.settings.startX+this.settings.max)/(2*this.settings.max)*this.clientWidth,clientY:(this.settings.startY+this.settings.max)/(2*this.settings.max)*this.clientHeight}:this.event={clientX:this.left+(this.settings.startX+this.settings.max)/(2*this.settings.max)*this.width,clientY:this.top+(this.settings.startY+this.settings.max)/(2*this.settings.max)*this.height};let t=this.settings.scale;this.settings.scale=1,this.update(),this.settings.scale=t,this.resetGlare()}resetGlare(){this.glare&&(this.glareElement.style.transform="rotate(180deg) translate(-50%, -50%)",this.glareElement.style.opacity="0")}getValues(){let t,e;return this.fullPageListening?(t=this.event.clientX/this.clientWidth,e=this.event.clientY/this.clientHeight):(t=(this.event.clientX-this.left)/this.width,e=(this.event.clientY-this.top)/this.height),t=Math.min(Math.max(t,0),1),e=Math.min(Math.max(e,0),1),{tiltX:(this.reverse*(this.settings.max-t*this.settings.max*2)).toFixed(2),tiltY:(this.reverse*(e*this.settings.max*2-this.settings.max)).toFixed(2),percentageX:100*t,percentageY:100*e,angle:Math.atan2(this.event.clientX-(this.left+this.width/2),-(this.event.clientY-(this.top+this.height/2)))*(180/Math.PI)}}updateElementPosition(){let t=this.element.getBoundingClientRect();this.width=this.element.offsetWidth,this.height=this.element.offsetHeight,this.left=t.left,this.top=t.top}update(){let t=this.getValues();this.element.style.transform="perspective("+this.settings.perspective+"px) rotateX("+("x"===this.settings.axis?0:t.tiltY)+"deg) rotateY("+("y"===this.settings.axis?0:t.tiltX)+"deg) scale3d("+this.settings.scale+", "+this.settings.scale+", "+this.settings.scale+")",this.glare&&(this.glareElement.style.transform=`rotate(${t.angle}deg) translate(-50%, -50%)`,this.glareElement.style.opacity=`${t.percentageY*this.settings["max-glare"]/100}`),this.element.dispatchEvent(new CustomEvent("tiltChange",{detail:t})),this.updateCall=null}prepareGlare(){if(!this.glarePrerender){const t=document.createElement("div");t.classList.add("js-tilt-glare");const e=document.createElement("div");e.classList.add("js-tilt-glare-inner"),t.appendChild(e),this.element.appendChild(t)}this.glareElementWrapper=this.element.querySelector(".js-tilt-glare"),this.glareElement=this.element.querySelector(".js-tilt-glare-inner"),this.glarePrerender||(Object.assign(this.glareElementWrapper.style,{position:"absolute",top:"0",left:"0",width:"100%",height:"100%",overflow:"hidden","pointer-events":"none","border-radius":"inherit"}),Object.assign(this.glareElement.style,{position:"absolute",top:"50%",left:"50%","pointer-events":"none","background-image":"linear-gradient(0deg, rgba(255,255,255,0) 0%, rgba(255,255,255,1) 100%)",transform:"rotate(180deg) translate(-50%, -50%)","transform-origin":"0% 0%",opacity:"0"}),this.updateGlareSize())}updateGlareSize(){if(this.glare){const t=2*(this.element.offsetWidth>this.element.offsetHeight?this.element.offsetWidth:this.element.offsetHeight);Object.assign(this.glareElement.style,{width:`${t}px`,height:`${t}px`})}}updateClientSize(){this.clientWidth=window.innerWidth||document.documentElement.clientWidth||document.body.clientWidth,this.clientHeight=window.innerHeight||document.documentElement.clientHeight||document.body.clientHeight}onWindowResize(){this.updateGlareSize(),this.updateClientSize()}setTransition(){clearTimeout(this.transitionTimeout),this.element.style.transition=this.settings.speed+"ms "+this.settings.easing,this.glare&&(this.glareElement.style.transition=`opacity ${this.settings.speed}ms ${this.settings.easing}`),this.transitionTimeout=setTimeout(()=>{this.element.style.transition="",this.glare&&(this.glareElement.style.transition="")},this.settings.speed)}extendSettings(t){let e={reverse:!1,max:15,startX:0,startY:0,perspective:1e3,easing:"cubic-bezier(.03,.98,.52,.99)",scale:1,speed:300,transition:!0,axis:null,glare:!1,"max-glare":1,"glare-prerender":!1,"full-page-listening":!1,"mouse-event-element":null,reset:!0,"reset-to-start":!0,gyroscope:!0,gyroscopeMinAngleX:-45,gyroscopeMaxAngleX:45,gyroscopeMinAngleY:-45,gyroscopeMaxAngleY:45,gyroscopeSamples:10},i={};for(var s in e)if(s in t)i[s]=t[s];else if(this.element.hasAttribute("data-tilt-"+s)){let t=this.element.getAttribute("data-tilt-"+s);try{i[s]=JSON.parse(t)}catch(e){i[s]=t}}else i[s]=e[s];return i}static init(e,i){e instanceof Node&&(e=[e]),e instanceof NodeList&&(e=[].slice.call(e)),e instanceof Array&&e.forEach(e=>{"vanillaTilt"in e||(e.vanillaTilt=new t(e,i))})}}return"undefined"!=typeof document&&(window.VanillaTilt=t,t.init(document.querySelectorAll("[data-tilt]"))),t}();
;
/* Shared card model for the local, nonproduction model-card demos.
 * One card markup, the tier table, pose-driven light variables and runtime
 * material masks. VanillaTilt still owns rotation; input lives in model-card-depth.js.
 * Full artwork attribution: ../THIRD_PARTY_NOTICES.md.
 */
(() => {
  'use strict';
  // Six tiers, low to high. N–SR share the window composition, SSR–UR the full
  // art one, and PR is the limited card above the standard ladder.
  const TIERS = [
    { code: 'N', name: '普通', comp: 'window', foot: 'MATTE', note: '哑光卡身，人物收在画窗内。' },
    { code: 'R', name: '稀有', comp: 'window', foot: 'HOLO', note: '画窗内单色全息膜与斜纹。' },
    { code: 'SR', name: '超稀有', comp: 'window', foot: 'DICHROIC', note: '双色镭射卡身，画窗紫色全息。' },
    { code: 'SSR', name: '史诗', comp: 'fullart', foot: 'GOLD FOIL', note: '全图背景，金箔光带与放射纹。' },
    { code: 'UR', name: '传说', comp: 'fullart', foot: 'STAR CROWN', note: '彩虹膜、星轨与王冠，常规最高档。' },
    { code: 'PR', name: '虹耀', comp: 'crossing', foot: 'PRISMATIC', note: '限定：人物越框，虹彩双环、鲸鱼标志箔纹与珍珠反光。' }
  ];
  // Plane depths in px at 1.0× strength. Window and full-art keep the character
  // behind its frame; only the crossing composition brings it in front.
  const DEPTHS = {
    window: { background: 0, distant: 0, foil: 1, backType: 0, frame: 7, serial: 7, subtitle: 9, character: 3, identity: 9, insignia: 11, ledger: 12 },
    fullart: { background: 0, distant: 3, foil: 4, backType: 6, frame: 13, serial: 14, subtitle: 16, character: 9, identity: 20, insignia: 22, ledger: 24 },
    crossing: { background: 0, distant: 4, foil: 6, backType: 10, frame: 14, serial: 18, subtitle: 20, character: 32, identity: 36, insignia: 40, ledger: 44 }
  };
  // Optical layers are never copied into thickness slices.
  const OPTICAL = '.optical,.holo-card__sparkle,.directional-sheen,.etched-foil';
  const tierOf = code => TIERS.find(tier => tier.code === code) || TIERS[TIERS.length - 1];
  const depthOf = (comp, plane) => {
    const table = DEPTHS[comp] || DEPTHS.crossing;
    return plane === 'front' ? table.ledger : table[plane] || 0;
  };

  function cardMarkup(main) {
    const id = name => (main ? ` id="${name}"` : '');
    // The face ellipse (normalized cx cy rx ry) belongs to this artwork; it keeps reflections off the face.
    const art = `<img class="character"${id('character')} src="/api/usage-stats/card-assets/deepseek-classic-cutout.png" width="1152" height="2048" alt="${main ? '经典蓝发鲸鱼娘：鳍耳、鲸尾和蓝白女仆长裙，一手提裙、一手摊开' : ''}" draggable="false" data-face="0.4896 0.1602 0.0817 0.0553">`;
    return `<span class="card-presenter"><span class="card-popover-rotation"><span class="card-scale"${id('cardScale')}><button class="card-controller"${id('card')} type="button" aria-expanded="false"><span class="scene"${id('scene')}>`+
      '<span class="plane background-plane" data-plane="background" data-thickness="3.2"><span class="card-stock"></span><span class="world-clip"><span class="sea-world"></span><span class="distant-orb"></span><span class="sea-stars"></span><span class="background-finish optical" aria-hidden="true"><span class="holo-card__sparkle"></span><span class="directional-sheen"></span><span class="window-scan"></span></span></span></span>' +
      '<span class="plane distant-plane" data-plane="distant" data-thickness="0.5" aria-hidden="true"><span class="whale-relief optical"></span><span class="water-emboss optical"></span><span class="constellation"></span><span class="water-orbit orbit-one"></span><span class="water-orbit orbit-two"></span></span>' +
      '<span class="plane foil-plane" data-plane="foil" data-thickness="0.4" aria-hidden="true"><span class="foil-clip"><span class="etched-foil"></span><span class="laser-grating optical"></span><span class="foil-band optical"></span></span><span class="foil-glints optical"></span></span>' +
      '<span class="plane back-type-plane" data-plane="backType" data-thickness="0.7" aria-hidden="true"><span class="back-type">DEEP<br>SEEK</span></span>' +
      '<span class="plane frame-plane" data-plane="frame" data-thickness="1.8" aria-hidden="true"><span class="outer-frame"></span><span class="frame-finish optical"><span class="holo-card__sparkle"></span></span><span class="art-window"></span><span class="frame-notch notch-left"></span><span class="frame-notch notch-right"></span></span>' +
      '<span class="plane identity-plane" data-plane="identity" data-thickness="1.4"><span class="identity"><span class="brand-lockup"><span class="brand-icon" aria-hidden="true"></span><strong>DeepSeek</strong><span class="edition">MODEL COLLECTION</span></span><span class="model-tag">鲸鱼娘</span></span></span>' +
      `<span class="plane character-plane" data-plane="character" data-thickness="1.6"><span class="character-art">${art}<span class="character-finish optical" aria-hidden="true"><span class="holo-card__sparkle"></span><span class="directional-sheen"></span></span><span class="character-pearl optical" aria-hidden="true"></span><span class="character-gloss optical" aria-hidden="true"></span></span></span>` +
      '<span class="plane subtitle-plane" data-plane="subtitle" data-thickness="0.7" aria-hidden="true"><span class="signature">DeepSeek · CLASSIC</span></span>' +
      '<span class="plane insignia-plane" data-plane="insignia" data-thickness="1.6"><span class="rarity"><b></b><small></small></span></span>' +
      '<span class="plane ledger-plane" data-plane="ledger" data-thickness="2"><span class="ledger"><span class="ledger-total"><small>累计 TOKEN</small><strong>223.41<span>亿</span></strong></span><span class="ledger-meta"><span>示例用量</span><span class="ledger-note"></span></span></span></span>' +
      '<span class="plane serial-plane" data-plane="serial" data-thickness="0.6"><span class="serial"><span class="serial-mark">DS · 001</span><span class="serial-finish"></span></span></span>' +
      `<span class="depth-probe"${id('probeBack')} data-plane="background" aria-hidden="true"></span><span class="depth-probe"${id('probeFront')} data-plane="front" aria-hidden="true"></span>` +
      '</span></button></span></span></span>';
  }

  function buildThickness(scene) {
    scene.querySelectorAll('.plane[data-thickness]').forEach(plane => {
      const faces = Array.from(plane.children);
      const thickness = Number(plane.dataset.thickness);
      const count = thickness > 3 ? 4 : thickness >= 1 ? 2 : 1;
      for (let index = count; index >= 1; index -= 1) {
        const slice = document.createElement('span');
        slice.className = 'layer-slice';
        slice.setAttribute('aria-hidden', 'true');
        slice.inert = true;
        slice.style.setProperty('--slice-z', `${-thickness * index / count}px`);
        slice.style.setProperty('--slice-light', String(.54 + (1 - index / count) * .14));
        faces.forEach(face => {
          if (face.matches(OPTICAL)) return;
          const copy = face.cloneNode(true);
          copy.querySelectorAll(OPTICAL).forEach(effect => effect.remove());
          // The original face owns identity, labels and input. Copies are only
          // contour material, never extra accessible text or duplicate IDs.
          [copy, ...copy.querySelectorAll('*')].forEach(node => {
            ['id', 'data-plane', 'aria-label', 'aria-labelledby', 'aria-describedby', 'tabindex'].forEach(name => node.removeAttribute(name));
            if (node.tagName === 'IMG') node.alt = '';
          });
          slice.appendChild(copy);
        });
        plane.appendChild(slice);
      }
    });
  }

  // Tier text also lives in the thickness copies, so every match is updated.
  function applyTier(root, code) {
    const tier = tierOf(code);
    const each = (selector, write) => root.querySelectorAll(selector).forEach(write);
    root.dataset.tier = tier.code;
    root.dataset.comp = tier.comp;
    each('.rarity', node => { node.dataset.len = String(tier.code.length); });
    each('.rarity b', node => { node.textContent = tier.code; });
    each('.rarity small', node => { node.textContent = tier.name; });
    each('.ledger-note', node => { node.textContent = tier.code === 'PR' ? '未解锁试装' : '等级样张'; });
    each('.serial-finish', node => { node.textContent = `${tier.foot} / ${tier.code === 'PR' ? 'LIMITED' : tier.comp === 'window' ? 'WINDOW' : 'FULL ART'}`; });
    const state = tier.code === 'PR' ? 'PR 虹耀未解锁限定样张' : `${tier.code} ${tier.name}样张`;
    root.querySelector('.card-controller').setAttribute('aria-label', `DeepSeek 经典鲸鱼娘闪卡，${state}，可拖拽或用方向键改变视角，按 Escape 回正`);
    return tier;
  }

  function labelSample(root) {
    if (root.dataset.displayTier !== 'UR') return;
    const each = (selector, write) => root.querySelectorAll(selector).forEach(write);
    each('.rarity', node => { node.dataset.len = '2'; });
    each('.rarity b', node => { node.textContent = 'UR'; });
    each('.rarity small', node => { node.textContent = '传说'; });
    each('.ledger-note', node => { node.textContent = '材质对照'; });
    each('.serial-finish', node => { node.textContent = 'PRISMATIC / UR'; });
    root.querySelector('.card-controller').setAttribute('aria-label', 'DeepSeek 经典鲸鱼娘 UR 传说材质样张，可拖拽或用方向键改变视角，按 Escape 回正');
  }

  function addEnergy(root) {
    const foil = root.querySelector('.foil-plane');
    const distant = root.querySelector('.distant-plane');
    const energyField = document.createElement('span');
    energyField.className = 'energy-field optical';
    energyField.setAttribute('aria-hidden', 'true');
    foil.appendChild(energyField);
    ['energy-motes', 'energy-trail'].forEach(name => {
      const node = document.createElement('span');
      node.className = `${name} optical`;
      node.setAttribute('aria-hidden', 'true');
      energyField.appendChild(node);
    });
    const crest = document.createElement('span');
    crest.className = 'energy-crest optical';
    crest.setAttribute('aria-hidden', 'true');
    distant.appendChild(crest);
  }

  function mountCard(root, main = false) {
    root.innerHTML = cardMarkup(main);
    root.dataset.model ||= 'deepseek';
    applyTier(root, root.dataset.tier);
    labelSample(root);
    buildThickness(root.querySelector('.scene'));
    // Added after slices so the optional fantasy layer never becomes card thickness.
    if (root.dataset.finish === 'energy') addEnergy(root);
    return root;
  }

  // One light for every material: bands move against the pointer, the rim
  // light and glints sit on the pointer side and grow with the tilt.
  function writeLight(target, x, y) {
    const px = x - .5;
    const py = y - .5;
    const distance = Math.min(1, Math.hypot(px, py) * 2);
    const edge = Math.atan2(px, -py);
    const glint = phase => (Math.max(0, Math.cos(edge - phase)) ** 6 * distance).toFixed(3);
    const style = target.style;
    style.setProperty('--mx', `${(x * 100).toFixed(2)}%`);
    style.setProperty('--my', `${(y * 100).toFixed(2)}%`);
    style.setProperty('--px', px.toFixed(4));
    style.setProperty('--py', py.toFixed(4));
    style.setProperty('--distance', distance.toFixed(4));
    style.setProperty('--edge', `${(edge * 180 / Math.PI).toFixed(2)}deg`);
    style.setProperty('--g1', glint(-.6));
    style.setProperty('--g2', glint(1.5));
    style.setProperty('--g3', glint(3.6));
  }

  const smooth = (from, to, value) => {
    const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
    return t * t * (3 - 2 * t);
  };
  // White lines become opaque mask pixels; black fill stays transparent.
  async function alphaUrl(context, canvas, image) {
    for (let index = 0; index < image.data.length; index += 4) {
      image.data[index + 3] = image.data[index];
      image.data[index] = image.data[index + 1] = image.data[index + 2] = 255;
    }
    context.putImageData(image, 0, 0);
    // Keep inherited CSS values short: data URLs make every light/clip update
    // carry hundreds of KB through style recalculation. The PNG pixels are identical.
    const blob = await new Promise((resolve, reject) => canvas.toBlob(value => {
      if (value) resolve(value);
      else reject(new Error('Cannot encode reflectance mask'));
    }, 'image/png'));
    return URL.createObjectURL(blob);
  }
  // Reflectance masks at the artwork's own aspect: pearl for white fabric,
  // gloss for blue hair and the dark dress. Skin and the face never reflect.
  async function reflectanceMasks(image) {
    const width = 360;
    const height = 640;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0, width, height);
    const source = context.getImageData(0, 0, width, height).data;
    const [faceX, faceY, faceRx, faceRy] = (image.dataset.face || '0 0 0 0').split(' ').map(Number);
    const pearl = context.createImageData(width, height);
    const gloss = context.createImageData(width, height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4;
        const alpha = source[index + 3] / 255;
        if (!alpha) continue;
        const r = source[index] / 255, g = source[index + 1] / 255, b = source[index + 2] / 255;
        const value = Math.max(r, g, b);
        const saturation = value ? (value - Math.min(r, g, b)) / value : 0;
        const skin = smooth(.03, .09, r - b) * smooth(.45, .62, value) * smooth(.04, .08, saturation) * (1 - smooth(.5, .62, saturation)) * (r >= g ? 1 : .3);
        const white = smooth(.7, .86, value) * (1 - smooth(.1, .22, saturation)) * (1 - skin);
        const blue = smooth(.02, .1, b - r) * (1 - white) * (1 - skin);
        const face = faceRx ? Math.hypot((x / width - faceX) / faceRx, (y / height - faceY) / faceRy) : 9;
        const keep = alpha * smooth(1, 1.3, face);
        pearl.data[index] = 255 * white * keep;
        // White folds take a little of the gloss band too, so satin and hair shine together.
        gloss.data[index] = 255 * Math.min(1, blue * (.25 + .75 * smooth(.3, .85, value)) + white * .45) * keep;
      }
    }
    const pearlUrl = await alphaUrl(context, canvas, pearl);
    try {
      return { pearl: pearlUrl, gloss: await alphaUrl(context, canvas, gloss) };
    } catch (error) {
      URL.revokeObjectURL(pearlUrl);
      throw error;
    }
  }
  // Masks are shared by every card on the page. A file:// page cannot read
  // the artwork's pixels, so it keeps the earlier character sheen instead.
  // Exact-model marks are local decorative assets. A missing model keeps the plain foil.
  const MODEL_MATERIALS = {
    deepseek: {
      mark: '/api/usage-stats/card-assets/deepseek-fish-logo-pattern.svg',
      relief: '/api/usage-stats/card-assets/deepseek-fish-logo.svg'
    }
  };
  let maskGeneration = 0, maskUrls = [], materialImage;
  function installMaterials() {
    const root = document.documentElement;
    const model = document.querySelector('[data-card-unit]')?.dataset.model || 'deepseek';
    const material = MODEL_MATERIALS[model];
    root.style.setProperty('--model-mark', material ? `url("${material.mark}")` : 'none');
    root.style.setProperty('--model-relief', material ? `url("${material.relief}")` : 'none');
    root.dataset.modelMark = material ? model : 'plain';
    const image = document.querySelector('img.character') || materialImage;
    if (!image) return;
    materialImage = image;
    const generation = ++maskGeneration;
    const build = async () => {
      try {
        const masks = await reflectanceMasks(image);
        const urls = [masks.pearl, masks.gloss];
        if (generation !== maskGeneration) {
          urls.forEach(url => URL.revokeObjectURL(url));
          return;
        }
        root.style.setProperty('--map-pearl', `url("${masks.pearl}")`);
        root.style.setProperty('--map-gloss', `url("${masks.gloss}")`);
        maskUrls.forEach(url => URL.revokeObjectURL(url));
        maskUrls = urls;
        root.dataset.reflect = 'ready';
      } catch (error) {
        if (generation !== maskGeneration) return;
        if (error.name !== 'SecurityError') throw error;
        root.dataset.reflect = 'unavailable';
      }
    };
    if (image.complete && image.naturalWidth) build();
    else image.addEventListener('load', build, { once: true });
  }

  window.ModelCard = { TIERS, DEPTHS, tierOf, depthOf, mountCard, applyTier, writeLight, installMaterials };
})();

;
/* Isolated composition study. The existing adapter still owns every input,
 * animation, material response and pose. New labels join its plane table. */
(() => {
  'use strict';
  const card = window.ModelCard;
  const mount = card.mountCard;
  const depthOf = card.depthOf;
  const depths = Object.freeze({ archiveBrand: 20, archiveName: 20, archiveGrade: 36, archiveReadout: 18, archiveFoot: 18, archiveTrace: 12 });
  const logo = '<span class="archive-logo" aria-hidden="true"></span>';
  const tide = '<svg class="archive-tide" viewBox="0 0 23 18" aria-hidden="true"><path d="M2 6c5-5 10-5 15-1M3 12c5-4 10-4 15 0"/><circle cx="20" cy="3" r="1.3"/></svg>';
  const faces = [
    { key: 'archiveBrand', thickness: .3, html: `<span class="archive-brand" data-critical="brand">${logo}<span>DeepSeek</span></span>` },
    { key: 'archiveName', thickness: .35, html: '<span class="archive-name" data-critical="name">鲸鱼娘</span>' },
    { key: 'archiveGrade', thickness: .65, html: '<span class="archive-grade" data-critical="grade"><b>UR</b><span>传说</span></span>' },
    { key: 'archiveReadout', thickness: .3, html: `<span class="archive-reading"><span class="archive-reading-label" data-critical="label">${tide}<span>累计 TOKEN</span></span><strong data-critical="value" aria-label="223.41 亿"><span class="archive-number" aria-hidden="true"><span class="archive-digit">2</span><span class="archive-digit">2</span><span class="archive-digit">3</span><span class="archive-decimal">.</span><span class="archive-digit">4</span><span class="archive-digit">1</span></span><span class="archive-unit" aria-hidden="true">亿</span></strong></span>` },
    { key: 'archiveFoot', thickness: .25, html: '<span class="archive-foot"><span data-critical="serial">DS · 001</span><span data-critical="sample">示例用量</span></span>' },
    { key: 'archiveTrace', thickness: .2, html: '<span class="archive-trace" aria-hidden="true"><svg viewBox="0 0 42 91"><path d="M24 0v84m-3-5 3 5 3-5"/></svg></span>' }
  ];

  card.depthOf = (composition, plane) => plane === 'front' ? 36 : depths[plane] ?? depthOf(composition, plane);
  card.mountCard = (root, main) => {
    mount(root, main);
    const scene = root.querySelector('.scene');
    scene.querySelectorAll('.identity-plane,.subtitle-plane,.insignia-plane,.ledger-plane,.serial-plane,.back-type-plane').forEach(node => node.remove());
    faces.forEach(face => {
      const plane = document.createElement('span');
      plane.className = `plane archive-plane archive-${face.key}-plane`;
      plane.dataset.plane = face.key;
      plane.dataset.thickness = String(face.thickness);
      plane.innerHTML = face.html;
      const slice = document.createElement('span');
      slice.className = 'layer-slice';
      slice.inert = true;
      slice.setAttribute('aria-hidden', 'true');
      slice.style.setProperty('--slice-z', `${-face.thickness}px`);
      slice.style.setProperty('--slice-light', '.64');
      const contour = plane.firstElementChild.cloneNode(true);
      [contour, ...contour.querySelectorAll('*')].forEach(node => node.removeAttribute('data-critical'));
      slice.appendChild(contour);
      plane.appendChild(slice);
      scene.appendChild(plane);
    });
    const shade = document.createElement('span');
    shade.className = 'archive-stock-shade';
    shade.setAttribute('aria-hidden', 'true');
    scene.querySelector('.background-plane').appendChild(shade);
    root.querySelector('.card-controller').setAttribute('aria-label', '档案脊柱立体样张：DeepSeek 鲸鱼娘，UR 传说，223.41 亿累计 TOKEN，示例用量。拖拽或用方向键改变视角，Escape 回正。');
    root.dataset.archiveReady = 'true';
    return root;
  };
  window.ArchiveSpine = Object.freeze({ version: 'spatial-study-2', depths });
})();

;
/* Extends the approved information study without another input controller. */
(() => {
  'use strict';
  const card = window.ModelCard;
  const mount = card.mountCard;
  const depthOf = card.depthOf;
  const depths = Object.freeze({ archiveLedge: 34, archiveReadout: 34.35, archiveFoot: 34.35 });
  const shape = '<span class="silver-ledge-face"><span class="silver-ledge-lip"></span></span><span class="silver-return-axis"><span class="silver-ledge-return"></span></span>';

  function addContours(plane, faces, thickness) {
    for (const portion of [1, .5]) {
      const slice = document.createElement('span');
      slice.className = 'layer-slice';
      slice.inert = true;
      slice.setAttribute('aria-hidden', 'true');
      slice.style.setProperty('--slice-z', `${-thickness * portion}px`);
      slice.style.setProperty('--slice-light', String(.64 + (1 - portion) * .1));
      faces.forEach(face => slice.appendChild(face.cloneNode(true)));
      plane.appendChild(slice);
    }
  }

  card.depthOf = (composition, plane) => depths[plane] ?? depthOf(composition, plane);
  card.mountCard = (root, main) => {
    mount(root, main);
    root.classList.add('silver-study');
    // The role name is expressive: foreground ink when flat, behind the art in 3D.
    root.querySelector('[data-critical="name"]').dataset.occlusion = 'intentional';
    root.querySelectorAll('.archive-grade>span').forEach(label => label.remove());
    const scene = root.querySelector('.scene');
    const frame = scene.querySelector('.frame-plane');
    frame.innerHTML = '<span class="silver-cut"></span><span class="silver-inner"></span><span class="silver-iris optical" aria-hidden="true"></span>';
    frame.dataset.thickness = '1.4';
    addContours(frame, [...frame.children].filter(face => !face.matches('.optical')), 1.4);

    const ledge = document.createElement('span');
    ledge.className = 'plane archive-ledge-plane';
    ledge.dataset.plane = 'archiveLedge';
    ledge.dataset.thickness = '1.1';
    ledge.setAttribute('aria-hidden', 'true');
    ledge.innerHTML = shape;
    addContours(ledge, [ledge.querySelector('.silver-ledge-face')], 1.1);
    // Equal-Z (flat) painting must still keep the ink on the foreground foot.
    scene.insertBefore(ledge, scene.querySelector('[data-plane="archiveReadout"]'));
    scene.insertBefore(scene.querySelector('[data-plane="archiveTrace"]'), scene.querySelector('.character-plane'));
    scene.querySelector('.archive-stock-shade')?.remove();
    root.querySelector('.card-controller').setAttribute('aria-label', '铂银切边与前景底沿设计稿：DeepSeek 鲸鱼娘，UR，223.41 亿累计 TOKEN 示例用量。平面时角色名位于人物前方，立体时人物局部遮挡角色名；人物下部延伸到实体卡底后方。拖拽或用方向键改变视角，Escape 回正。');
    root.dataset.silverReady = 'true';
    return root;
  };
  window.SilverLedge = Object.freeze({ version: 'silver-rim-foreground-1', depths, cutY: 448.444444, ledge: Object.freeze({left:9,right:331,top:393,bottom:461,z:34,returnY:469,returnZ:14}) });
})();

;
/* A visible rainbow rim and a deliberately bounded foreground nameplate.
 * This supersedes the quiet silver rim and the rejected pseudo-integral foot. */
(() => {
  'use strict';
  const card = window.ModelCard;
  const mount = card.mountCard;
  function contours(plane, faces, thickness) {
    for (const portion of [1, .5]) {
      const slice = document.createElement('span');
      slice.className = 'layer-slice';
      slice.inert = true;
      slice.setAttribute('aria-hidden', 'true');
      slice.style.setProperty('--slice-z', `${-thickness * portion}px`);
      slice.style.setProperty('--slice-light', String(.64 + (1 - portion) * .1));
      faces.forEach(face => slice.appendChild(face.cloneNode(true)));
      plane.appendChild(slice);
    }
  }
  card.mountCard = (root, main) => {
    mount(root, main);
    root.classList.add('rainbow-study');
    const scene = root.querySelector('.scene');
    const frame = scene.querySelector('.frame-plane');
    frame.innerHTML = '<span class="ur-rim"></span><span class="ur-inner"></span><span class="ur-foil optical" aria-hidden="true"></span><span class="ur-rim-light optical" aria-hidden="true"></span>';
    contours(frame, [...frame.children].filter(node => !node.matches('.optical')), 1.4);
    const plaque = scene.querySelector('[data-plane="archiveLedge"]');
    plaque.classList.add('usage-plaque-plane');
    plaque.innerHTML = '<span class="usage-plaque"></span>';
    contours(plaque, [plaque.firstElementChild], 1.1);
    root.querySelector('.card-controller').setAttribute('aria-label', 'DeepSeek 鲸鱼娘 UR 收藏卡，累计 TOKEN 223.41 亿，示例用量。');
    root.dataset.collectibleReady = 'true';
    return root;
  };
  window.RainbowCollectible = Object.freeze({version:'ur-collectible-1',depth:1.2,cutY:448.444444,plaque:Object.freeze({left:22,right:318,top:392,bottom:462,radius:8,z:34})});
})();

;
/* A card-local display window, not a destructive crop of the illustration.
 * Only the artwork leaf is clipped; no shared 3D ancestor is flattened. */
(() => {
  'use strict';
  // Crossing (UR): top and sides stay open for hair/tail bleed; only the actual
  // lower aperture closes the view. It follows the frame plane, never an image %.
  const OPEN_TOP=Object.freeze([{x:-340,y:-476},{x:680,y:-476},{x:680,y:467},{x:-340,y:467}]);
  // Contained tiers close on a rounded box on all four sides. `radius` is one value
  // or [topLeft, topRight, bottomRight, bottomLeft], as in CSS border-radius.
  function roundedBox(left,top,right,bottom,radius,steps=4) {
    const [tl,tr,br,bl]=Array.isArray(radius)?radius:[radius,radius,radius,radius];
    const corners=[[right-tr,top+tr,tr,-90],[right-br,bottom-br,br,0],[left+bl,bottom-bl,bl,90],[left+tl,top+tl,tl,180]];
    return Object.freeze(corners.flatMap(([cx,cy,r,start])=>Array.from({length:steps+1},(_,i)=>{
      const angle=(start+90*i/steps)*Math.PI/180;
      return{x:cx+r*Math.cos(angle),y:cy+r*Math.sin(angle)};
    })));
  }
  // All cards read before any card writes, including during the return transition.
  const pending=new Set();let frame=null,lastUpdate=0;
  function flush(timestamp) {
    if(timestamp-lastUpdate<32){frame=requestAnimationFrame(flush);return;}
    lastUpdate=timestamp;frame=null;
    const batch=[...pending];pending.clear();
    const updates=batch.map(read=>read());
    updates.forEach(write=>write?.());
  }
  function enqueue(read) {
    pending.add(read);
    if(frame===null)frame=requestAnimationFrame(flush);
  }
  function attach(root,boundary=OPEN_TOP) {
    const card=root.querySelector('.card-controller');
    const scene=root.querySelector('.scene');
    const character=scene.querySelector('.character-plane');
    const rim=scene.querySelector('.frame-plane');
    const rotation=root.querySelector('.card-popover-rotation');
    const transitions=new Set();
    let geometry=null,leaves=[],lastClip='';
    function read() {
      if(root.dataset.live==='false'||!root.isConnected)return;
      if(!geometry){
        const style=getComputedStyle(root);
        geometry={left:parseFloat(style.getPropertyValue('--art-left')),top:parseFloat(style.getPropertyValue('--art-top')),
          width:parseFloat(style.getPropertyValue('--art-width')),height:parseFloat(style.getPropertyValue('--art-height')),
          z:new DOMMatrix(getComputedStyle(character).transform).m43,rimZ:new DOMMatrix(getComputedStyle(rim).transform).m43};
        leaves=[...root.querySelectorAll('.character,.character-finish,.character-pearl,.character-gloss')];
      }
      const {left,top,width,height,z,rimZ}=geometry;
      // VanillaTilt writes the final matrix inline. Only an active CSS transition
      // needs the interpolated computed matrix (and a style flush).
      const local=new DOMMatrix(transitions.has(card)?getComputedStyle(card).transform:card.style.transform||undefined);
      // The popover rotates after the card's local perspective and responsive XY
      // scale. Translate/scale in the presenter is a common screen-space mapping;
      // the outer Y turn is not, so include it in both boundary and leaf rays.
      const turn=new DOMMatrix(rotation?getComputedStyle(rotation).transform:undefined);
      const base=Number(root.dataset.baseScale||1);
      const matrix=turn.multiply(new DOMMatrix().scale(base,base,1)).multiply(local);
      let edgeOn=false;
      const points=boundary.map(({x,y})=>{
        const screen=matrix.transformPoint(new DOMPoint(x-170,y-238,rimZ));
        const sx=screen.x/screen.w,sy=screen.y/screen.w;
        const a=matrix.m11-sx*matrix.m14,b=matrix.m21-sx*matrix.m24;
        const c=sx*(matrix.m34*z+matrix.m44)-(matrix.m31*z+matrix.m41);
        const d=matrix.m12-sy*matrix.m14,e=matrix.m22-sy*matrix.m24;
        const f=sy*(matrix.m34*z+matrix.m44)-(matrix.m32*z+matrix.m42);
        const det=a*e-b*d;
        if(Math.abs(det)<.00001){edgeOn=true;return '0% 0%';}
        const localX=(c*e-b*f)/det+170,localY=(a*f-c*d)/det+238;
        return `${((localX-left)/width*100).toFixed(4)}% ${((localY-top)/height*100).toFixed(4)}%`;
      });
      const clip=`polygon(${points.join(',')})`;
      return()=>{
        // Updating a root-level inherited variable invalidates the entire card.
        // Clip only the artwork leaves, and skip identical polygons (notably N).
        if(!edgeOn&&clip!==lastClip){leaves.forEach(leaf=>{leaf.style.clipPath=clip;});lastClip=clip;}
        root.dataset.viewportRule='card-boundary';
          // The first-open turn is a Web Animation, which fires no transition events.
        const turning=rotation?.getAnimations().some(animation=>animation.playState==='running');
        if((transitions.size||turning)&&!document.hidden)enqueue(read);
      };
    }
    function schedule(){enqueue(read);}
    function invalidate(){geometry=null;lastClip='';schedule();}
    card.addEventListener('tiltChange',()=>{if(!scene.classList.contains('is-flat'))schedule();});
    card.addEventListener('cardGeometryChange',()=>{if(root.dataset.live==='false'){pending.delete(read);transitions.clear();}else invalidate();});
    for(const target of [card,rotation].filter(Boolean)){
      target.addEventListener('transitionrun',event=>{if(event.target===target&&event.propertyName==='transform'){transitions.add(target);schedule();}});
      for(const type of ['transitionend','transitioncancel'])target.addEventListener(type,event=>{if(event.target===target&&event.propertyName==='transform'){transitions.delete(target);schedule();}});
    }
    new ResizeObserver(invalidate).observe(root);
    new MutationObserver(invalidate).observe(scene,{attributes:true,attributeFilter:['class']});
    document.addEventListener('visibilitychange',()=>{if(document.hidden){transitions.clear();pending.delete(read);}else invalidate();});
    schedule();
  }
  window.CardViewport=Object.freeze({attach,roundedBox,OPEN_TOP});
})();

;
/* Keep 3D paint surfaces sharp without changing the shared plane geometry.
 * The bitmap is prepared on load / density changes, never on pointer frames. */
(() => {
  'use strict';
  function attach(root) {
    const scene=root.querySelector('.scene');
    scene.querySelectorAll('.frame-plane,.archive-plane').forEach(plane=>{
      const face=document.createElement('span');
      face.className='raster-face';
      for(const child of [...plane.children])if(!child.classList.contains('layer-slice'))face.appendChild(child);
      plane.prepend(face);
    });
    const image=scene.querySelector('.character-plane>.character-art>img');
    const art=image.parentElement;
    const canvas=document.createElement('canvas');
    canvas.className='character character-render';
    canvas.setAttribute('aria-hidden','true');
    image.after(canvas);
    function paint() {
      if(!image.complete||!image.naturalWidth||root.dataset.live==='false')return;
      const width=parseFloat(getComputedStyle(root).getPropertyValue('--art-width'));
      const display=Math.max(1,Number(root.dataset.baseScale||1)*Number(root.dataset.presentScale||1));
      // About one texel per device pixel. The compositor shrinks textures with plain
      // bilinear sampling (no mipmaps): an oversampled bitmap is fine at rest but
      // aliases into jagged, shimmering edges as soon as the card tilts. 1.08 covers
      // the near-plane perspective magnification (850 / (850 - Z)).
      const density=(window.devicePixelRatio||1)*display;
      const pixels=Math.min(image.naturalWidth,Math.ceil(width*density*1.08));
      if(canvas.width===pixels&&art.dataset.rasterReady==='true')return;
      canvas.width=pixels;
      canvas.height=Math.round(pixels*image.naturalHeight/image.naturalWidth);
      const context=canvas.getContext('2d');
      if(!context)return;
      context.imageSmoothingEnabled=true;
      context.imageSmoothingQuality='high';
      context.drawImage(image,0,0,canvas.width,canvas.height);
      image.classList.add('character-source');
      art.dataset.rasterReady='true';
      root.dataset.rasterPixels=String(pixels);
    }
    function watchDensity() {
      const query=matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      query.addEventListener('change',()=>{paint();watchDensity();},{once:true});
    }
    root.querySelector('.card-controller').addEventListener('cardGeometryChange',paint);
    image.addEventListener('load',paint,{once:true});
    window.addEventListener('resize',paint);
    watchDensity();paint();
  }
  window.CardRaster=Object.freeze({attach});
})();

;
/* Final original-scale composition: one card, restored backdrop, and foreground usage ink.
 * A display tier picks a profile; the stack, inputs and artwork stay shared. */
(() => {
  'use strict';
  const card=window.ModelCard;
  const mount=card.mountCard;
  const depthOf=card.depthOf;
  const viewport=window.CardViewport;
  // Base depths at 1.0×; the product applies the fixed 1.2× multiplier.
  // UR (crossing): the character breaks forward past the frame and the nickname.
  // SSR (fullart): the character stands well off the background but stays behind the frame;
  // the nickname sits between them, so the figure covers part of it as on UR.
  const PROFILES=Object.freeze({
    UR:Object.freeze({code:'UR',name:'传说',comp:'crossing',
      depths:Object.freeze({character:48,archiveName:20,archiveGrade:52,archiveReadout:54,archiveFoot:54,front:54}),
      boundary:viewport.OPEN_TOP}),
    // The art-window line is card print, so it gets its own plane behind the character.
    SSR:Object.freeze({code:'SSR',name:'史诗',comp:'fullart',
      depths:Object.freeze({distant:3,foil:4,artWindow:5,archiveName:9,character:20,frame:26,archiveBrand:29,archiveGrade:33,archiveReadout:33,archiveFoot:33,front:33}),
      boundary:viewport.roundedBox(10,10,330,466,9),printBehindArt:true}),
    // SR (fullart): shallower than SSR, same order.
    SR:Object.freeze({code:'SR',name:'超稀有',comp:'fullart',
      depths:Object.freeze({distant:2,foil:3,artWindow:4,archiveName:6,character:13,frame:18,archiveBrand:20,archiveGrade:23,archiveReadout:23,archiveFoot:23,front:23}),
      boundary:viewport.roundedBox(10,10,330,466,9),printBehindArt:true}),
    // R and N share SR's full-art composition: the figure stays at full size behind
    // the frame. They differ from SR in material and depth only.
    R:Object.freeze({code:'R',name:'稀有',comp:'fullart',
      depths:Object.freeze({distant:1,foil:2,artWindow:3,archiveName:4,character:9,frame:13,archiveBrand:15,archiveGrade:17,archiveReadout:17,archiveFoot:17,front:17}),
      boundary:viewport.roundedBox(10,10,330,466,9),printBehindArt:true}),
    // N is flat: depth is the first upgrade R unlocks. Its depths only fix the
    // stacking order; every plane is drawn at Z0.
    N:Object.freeze({code:'N',name:'普通',comp:'fullart',flat:true,
      depths:Object.freeze({distant:1,foil:2,artWindow:3,archiveName:4,character:9,frame:13,archiveBrand:15,archiveGrade:17,archiveReadout:17,archiveFoot:17,front:17}),
      boundary:viewport.roundedBox(10,10,330,466,9),printBehindArt:true})
  });
  // Depth is looked up per tier; a bare composition key resolves to its first profile.
  const profileOf=key=>PROFILES[key]||Object.values(PROFILES).find(profile=>profile.comp===key);
  card.depthOf=(key,plane)=>{const profile=profileOf(key);return profile?.depths[plane]??depthOf(profile?.comp??key,plane);};
  card.mountCard=(root,main)=>{
    mount(root,main);
    const profile=PROFILES[root.dataset.displayTier]||PROFILES.UR;
    root.dataset.comp=profile.comp;
    root.dataset.depthKey=profile.code;
    root.dataset.flat=String(Boolean(profile.flat));
    root.classList.add('original-scale-study');
    const scene=root.querySelector('.scene');
    scene.querySelectorAll('.model-tag,[data-plane="archiveTrace"],[data-plane="archiveLedge"]').forEach(plane=>plane.remove());
    scene.querySelectorAll('.archive-grade b').forEach(label=>{label.textContent=profile.code;});
    scene.querySelectorAll('.archive-grade').forEach(badge=>{badge.dataset.len=String(profile.code.length);});
    scene.querySelectorAll('.archive-grade>span').forEach(label=>label.remove());
    const frame=scene.querySelector('.frame-plane');
    frame.insertAdjacentHTML('beforeend','<span class="ur-frame-box" aria-hidden="true"></span><span class="ur-art-window" aria-hidden="true"></span>');
    // When the frame sits in front of the character, the line through the art must not:
    // it moves to its own plane behind the figure. Planes are later ordered by depth.
    if(profile.printBehindArt){
      const print=document.createElement('span');
      print.className='plane archive-plane art-window-plane';
      print.dataset.plane='artWindow';
      print.setAttribute('aria-hidden','true');
      print.appendChild(frame.querySelector('.ur-art-window'));
      scene.insertBefore(print,scene.querySelector('.character-plane'));
    }
    const sea=scene.querySelector('.sea-world');
    if(sea){
      const wordmark=document.createElement('span');
      wordmark.className='background-wordmark';
      wordmark.setAttribute('aria-hidden','true');
      wordmark.innerHTML='<span>DEEP</span><span>SEEK</span>';
      sea.appendChild(wordmark);
    }
    const portrait=scene.querySelector('.character-plane>.character-art>img');
    if(portrait)portrait.alt=main?'DeepSeek 鲸鱼娘模型角色立绘，蓝发、蓝白长裙与鲸尾':'';
    root.querySelectorAll('.archive-tide').forEach(node=>node.remove());
    root.querySelector('.card-controller').setAttribute('aria-label',`DeepSeek 鲸鱼娘 ${profile.code} ${profile.name}收藏卡，累计 TOKEN 223.41 亿示例用量，前景文字信息层。`);
    window.CardRaster.attach(root);
    viewport.attach(root,profile.boundary);
    root.dataset.fullArtReady='true';
    return root;
  };
  window.FullArtStudy=Object.freeze({version:'deepseek-tiers-1',art:Object.freeze({left:0,top:-2,width:340,height:604.444444}),name:Object.freeze({left:18,top:300,size:34}),profiles:PROFILES,depths:PROFILES.UR.depths,textDepth:54});
})();

;
/* One persistent 3D surface per card and an independent popover transform.
 * VanillaTilt owns local tilt; no artwork is redrawn by pointer or scroll events.
 * Motion follows pokemon-cards-css (Svelte springs): tilt and light run a per-frame
 * spring; the popover uses the same spring curves as CSS linear() easings, so
 * translate / scale / turn stay compositor animations. */
(() => {
  'use strict';
  const {mountCard,depthOf,writeLight,installMaterials}=window.ModelCard;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const REST='perspective(850px) rotateX(0deg) rotateY(0deg) scale3d(1,1,1)';
  // Spring settings from pokemon-cards-css Card.svelte, in Svelte's per-60fps-frame units.
  // SNAP / POPOVER are tightened from the reference (.01/.06 and .033/.45) after user
  // review: the return read as too slow and wobbly. 90% of the return now takes ~0.6s.
  const INTERACT={stiffness:.066,damping:.25},SNAP={stiffness:.025,damping:.16},POPOVER={stiffness:.04,damping:.45};
  const REST_DELAY=250;
  // A 0→1 spring sampled per frame as a CSS linear() easing, with its settle time.
  function springEasing(opts,soft=0){
    let x=0,v=0,mass=soft?0:1;const values=[0];
    while(values.length<600){
      mass=Math.min(1,mass+(soft?1/(soft*60):0));
      v+=(opts.stiffness*(1-x)-opts.damping*v)*mass;x+=v;values.push(x);
      if(Math.abs(1-x)<.001&&Math.abs(v)<.001)break;
    }
    values[values.length-1]=1;
    const duration=Math.round((values.length-1)*1000/60);
    if(!CSS.supports('transition-timing-function','linear(0,1)'))return{duration:Math.min(duration,900),easing:'cubic-bezier(.2,.8,.2,1)'};
    return{duration,easing:`linear(${values.map(value=>+value.toFixed(4)).join(',')})`};
  }
  // Svelte `soft: true` ramps the mass in over 0.5s for the retreat.
  const presentMotion=springEasing(POPOVER),retreatMotion=springEasing(POPOVER,.35);
  const units=[...document.querySelectorAll('[data-card-unit]')].map((root,index)=>{
    mountCard(root,false);
    const q=selector=>root.querySelector(selector);
    const unit={root,card:q('.card-controller'),scene:q('.scene'),presenter:q('.card-presenter'),
      rotation:q('.card-popover-rotation'),scale:q('.card-scale'),surface:root.parentElement,
      figure:root.closest('.surface-study')||root.parentElement,pose:{x:.5,y:.5},inView:true,
      spring:{x:.5,y:.5,tx:.5,ty:.5,vx:0,vy:0,opts:INTERACT,mass:1,recovery:0},
      live:true,firstPopover:true,closing:false,opened:false,suppressUntil:0,zoomGeneration:0,present:null};
    const flat=root.dataset.flat==='true',strength=flat?0:1.2;
    unit.scene.classList.toggle('is-flat',flat);
    unit.scene.style.setProperty('--depth-scale',String(strength));
    const depth=plane=>depthOf(root.dataset.depthKey||root.dataset.comp,plane.dataset.plane);
    unit.scene.querySelectorAll('[data-plane]').forEach(plane=>plane.style.setProperty('--z',`${depth(plane)*strength}px`));
    [...unit.scene.querySelectorAll(':scope>.plane')].sort((a,b)=>depth(a)-depth(b)).forEach(plane=>unit.scene.appendChild(plane));
    unit.card.setAttribute('aria-label',`${unit.card.getAttribute('aria-label')} 点击或 Enter 取出，再次操作或 Escape 收回。`);
    root.dataset.live='true';
    unit.card.style.transform=REST;
    return unit;
  });
  let active=null,hovered=null,drag=null,springFrame=null,lastTick=0,scrollFrame=null,centerTimer=null;
  const springing=new Set();
  // First-open turn with a real vanishing point. Perspective peaks mid-turn and
  // fades to effectively none at both ends, so the settled card keeps only its
  // own perspective(850px). Dense frames make the curve independent of how the
  // engine interpolates perspective().
  const flipFrames=Array.from({length:17},(_,i)=>{
    const p=i/16,strength=Math.sin(Math.PI*p)/1400+1e-5;
    return{offset:p,transform:`perspective(${(1/strength).toFixed(1)}px) rotateY(${360*p}deg)`};
  });
  const clamp=value=>Math.max(0,Math.min(1,value));
  const motion=()=>!reduced.matches&&!document.hidden;
  const allowed=unit=>motion()&&unit.live&&(unit.inView||active===unit)&&(!active||active===unit);
  function status(){document.body.dataset.vendoredReady=String(units.some(unit=>Boolean(unit.card.vanillaTilt)));}
  function stopSprings(unit){if(unit)springing.delete(unit);else springing.clear();}
  function applyPose(unit,x,y){
    const tilt=unit.card.vanillaTilt;
    if(!tilt||!allowed(unit))return;
    if(tilt.updateCall!==null)cancelAnimationFrame(tilt.updateCall);
    tilt.updateCall=null;
    tilt.event={clientX:tilt.left+tilt.width*x,clientY:tilt.top+tilt.height*y};
    tilt.update();
    if(unit.root.dataset.flat!=='true')writeLight(unit.root,clamp(x),clamp(y));
  }
  function aim(unit,x,y,opts=INTERACT,soft=0){
    const s=unit.spring;
    if(opts!==SNAP)clearTimeout(unit.restTimer);
    s.tx=clamp(x);s.ty=clamp(y);s.opts=opts;
    if(soft){s.mass=0;s.recovery=1/(soft*60);}
    unit.pose={x:s.tx,y:s.ty};
    springing.add(unit);
    if(springFrame===null){lastTick=performance.now();springFrame=requestAnimationFrame(stepSprings);}
  }
  // Svelte's integrator (v += accel; x += v per frame), sub-stepped so the feel
  // does not change with the display refresh rate.
  function stepSprings(now){
    springFrame=null;
    const frames=Math.min(6,Math.max(0,(now-lastTick)*60/1000));lastTick=now;
    springing.forEach(unit=>{
      const s=unit.spring;
      if(!unit.card.vanillaTilt||!allowed(unit)){springing.delete(unit);return;}
      for(let left=frames;left>0;left-=1){
        const step=Math.min(1,left);
        s.mass=Math.min(1,s.mass+s.recovery*step);
        s.vx+=(s.opts.stiffness*(s.tx-s.x)-s.opts.damping*s.vx)*s.mass*step;s.x+=s.vx*step;
        s.vy+=(s.opts.stiffness*(s.ty-s.y)-s.opts.damping*s.vy)*s.mass*step;s.y+=s.vy*step;
      }
      const settled=Math.max(Math.abs(s.tx-s.x),Math.abs(s.ty-s.y),Math.abs(s.vx),Math.abs(s.vy))<.0005;
      if(settled){s.x=s.tx;s.y=s.ty;s.vx=0;s.vy=0;springing.delete(unit);}
      applyPose(unit,s.x,s.y);
      if(settled&&s.tx===.5&&s.ty===.5)suspend(unit);
    });
    if(springing.size)springFrame=requestAnimationFrame(stepSprings);
  }
  function setPose(unit,x,y){if(allowed(unit))aim(unit,x,y);}
  function centerSpring(unit){
    stopSprings(unit);clearTimeout(unit.restTimer);
    Object.assign(unit.spring,{x:.5,y:.5,tx:.5,ty:.5,vx:0,vy:0,mass:1,recovery:0});unit.pose={x:.5,y:.5};
  }
  function destroyTilt(unit){
    centerSpring(unit);
    if(unit.card.vanillaTilt)unit.card.vanillaTilt.destroy();
    unit.card.style.transform=REST;
    unit.card.dispatchEvent(new Event('cardGeometryChange'));
    status();
  }
  function initialize(unit){
    if(!allowed(unit)||unit.card.vanillaTilt)return;
    VanillaTilt.init(unit.card,{max:16,perspective:850,scale:1,speed:220,easing:'cubic-bezier(.23,1,.32,1)',glare:false,gyroscope:false,reset:true});
    unit.card.vanillaTilt.removeEventListeners();unit.card.vanillaTilt.updateElementPosition();
    clearTimeout(unit.card.vanillaTilt.transitionTimeout);unit.card.style.transition='';
    // will-change belongs to the stylesheet (see pin): a hover-time toggle re-rasters
    // the card, which reads as a different card on entry.
    unit.card.style.willChange='';
    applyPose(unit,unit.spring.x,unit.spring.y);status();
  }
  function suspend(unit){
    if(unit.opened||unit.closing||hovered===unit||drag?.unit===unit||unit.card===document.activeElement||springing.has(unit))return;
    destroyTilt(unit);writeLight(unit.root,.5,.5);
  }
  // pokemon-cards-css interactEnd: hold the pose, then drift back on a soft, slow spring.
  function rest(unit,animate=true,delay=REST_DELAY){
    if(!unit)return;
    clearTimeout(unit.restTimer);
    if(animate&&allowed(unit)&&unit.card.vanillaTilt){unit.restTimer=setTimeout(()=>aim(unit,.5,.5,SNAP,.5),delay);return;}
    centerSpring(unit);
    if(unit.card.vanillaTilt&&allowed(unit))applyPose(unit,.5,.5);
    else{unit.card.style.transform=REST;writeLight(unit.root,.5,.5);unit.card.dispatchEvent(new Event('cardGeometryChange'));}
    suspend(unit);
  }
  function chooseHover(unit){
    if(active&&active!==unit)return;
    if(hovered&&hovered!==unit)rest(hovered);
    hovered=unit;clearTimeout(unit.restTimer);initialize(unit);
  }
  function releaseDrag(){
    const previous=drag;drag=null;document.body.dataset.poseHeld='false';
    if(!previous)return null;
    previous.unit.card.classList.remove('dragging');
    if(previous.unit.card.hasPointerCapture(previous.id))previous.unit.card.releasePointerCapture(previous.id);
    if(previous.committed)previous.unit.suppressUntil=performance.now()+400;
    return previous;
  }
  function activeState(){
    document.body.dataset.activeTier=active?.root.dataset.displayTier||'';
    document.body.classList.toggle('has-popover',Boolean(active));
    units.forEach(unit=>{
      const chosen=unit===active;
      unit.figure.classList.toggle('is-active',chosen);
      unit.root.classList.toggle('is-active',chosen);
      unit.root.inert=Boolean(active&&!chosen);
      unit.card.setAttribute('aria-expanded',String(chosen&&!unit.closing));
    });
  }
  // Chromium rasters a layer whose transform has perspective (the tilt) at device
  // scale only; an ancestor scale() does not raise it. So a scaled popover shows a
  // 1x bitmap magnified the moment the card tilts. Once the popover stops moving,
  // the card takes its real size through zoom and the presenter keeps only the
  // translate; before any new motion the equivalent transform is restored.
  function zoomIn(unit){
    const generation=++unit.zoomGeneration;
    getComputedStyle(unit.presenter).transform;
    const motions=[...unit.presenter.getAnimations(),...unit.rotation.getAnimations()].map(animation=>animation.finished);
    Promise.allSettled(motions).then(()=>{
      if(unit.zoomGeneration!==generation||!unit.opened||unit.closing||!unit.present)return;
      const {x,y,scale,width,height}=unit.present;
      unit.presenter.style.transition='none';
      unit.presenter.style.transform=`translate3d(${Math.round(x+(1-scale)*width/2)}px,${Math.round(y+(1-scale)*height/2)}px,0)`;
      unit.scale.style.setProperty('--card-zoom',String(Number(unit.root.dataset.baseScale||1)*scale));
      unit.root.dataset.presentZoom='true';
      unit.card.vanillaTilt?.updateElementPosition();
      unit.card.dispatchEvent(new Event('cardGeometryChange'));
    });
  }
  function zoomOut(unit){
    unit.zoomGeneration++;
    if(unit.root.dataset.presentZoom!=='true')return;
    unit.presenter.style.transition='none';
    if(unit.present)unit.presenter.style.transform=`translate3d(${unit.present.x}px,${unit.present.y}px,0) scale(${unit.present.scale})`;
    unit.scale.style.removeProperty('--card-zoom');
    delete unit.root.dataset.presentZoom;
    getComputedStyle(unit.presenter).transform;
    unit.card.vanillaTilt?.updateElementPosition();
  }
  function center(unit,animate=true){
    if(!unit||!unit.opened||unit.closing)return;
    zoomOut(unit);
    const rect=unit.root.getBoundingClientRect();
    const pane=host.closest(".ust-page"),box=pane?pane.getBoundingClientRect():{left:0,top:0,width:window.innerWidth,height:window.innerHeight};
    const width=box.width,height=box.height;
    // Whole-pixel final width and offsets keep the settled card on the pixel grid.
    const fit=Math.min(width*.9/rect.width,height*.9/rect.height,1.75);
    const scale=Math.max(1,Math.floor(rect.width*fit))/rect.width;
    const x=Math.round(box.left+width/2-rect.left-rect.width/2),y=Math.round(box.top+height/2-rect.top-rect.height/2);
    unit.present={x,y,scale,width:rect.width,height:rect.height};
    unit.presenter.style.transition=animate&&!reduced.matches?`transform ${presentMotion.duration}ms ${presentMotion.easing}`:'none';
    unit.presenter.style.transform=`translate3d(${x}px,${y}px,0) scale(${scale})`;
    const previous=Number(unit.root.dataset.presentScale||1);
    unit.root.dataset.presentScale=String(scale);
    if(Math.abs(previous-scale)>.001)unit.card.dispatchEvent(new Event('cardGeometryChange'));
    zoomIn(unit);
  }
  function settleClose(unit){
    if(!unit.closing)return;
    clearTimeout(unit.closeTimer);unit.closing=false;unit.opened=false;
    unit.presenter.style.transition='none';unit.presenter.style.transform='';
    unit.rotation.style.transition='none';unit.rotation.style.transform='';
    unit.root.classList.remove('is-popover','is-closing');
    unit.root.dataset.presentScale='1';
    if(active===unit)active=null;
    activeState();unit.card.dispatchEvent(new Event('cardGeometryChange'));
    rest(unit,true,100);
  }
  function close(unit=active,immediate=false){
    if(!unit?.opened)return;
    clearTimeout(centerTimer);releaseDrag();zoomOut(unit);unit.present=null;
    unit.closing=true;unit.root.classList.add('is-closing');activeState();
    // The wrapper is still anchored to the current list slot, not its opening rect.
    const instant=immediate||reduced.matches;
    unit.presenter.style.transition=instant?'none':`transform ${retreatMotion.duration}ms ${retreatMotion.easing}`;
    unit.presenter.style.transform='';
    // 360deg is visually identity: reset without a reverse second revolution.
    unit.rotation.getAnimations().forEach(animation=>animation.cancel());
    unit.rotation.style.transition='none';unit.rotation.style.transform='';
    unit.card.dispatchEvent(new Event('cardGeometryChange'));
    if(instant){stopSprings(unit);settleClose(unit);}
    else{rest(unit,true,100);unit.closeTimer=setTimeout(()=>settleClose(unit),retreatMotion.duration+40);}
  }
  function open(unit){
    if(document.hidden||active||!unit.inView)return;
    releaseDrag();
    if(hovered&&hovered!==unit)rest(hovered,false);
    active=unit;hovered=unit;unit.opened=true;unit.closing=false;
    initialize(unit);
    unit.root.classList.add('is-popover');activeState();
    // The same 3D card stays mounted before, during and after presentation.
    unit.presenter.getBoundingClientRect();
    const first=unit.firstPopover&&!reduced.matches;
    if(first){
      unit.root.dataset.flipCount=String(Number(unit.root.dataset.flipCount||0)+1);
      unit.rotation.style.transition='none';unit.rotation.style.transform='';
      unit.rotation.animate(flipFrames,{duration:presentMotion.duration,easing:presentMotion.easing}).finished
        .then(()=>unit.card.dispatchEvent(new Event('cardGeometryChange')),()=>{});
    }
    center(unit,true);
    // As in pokemon-cards-css: keep the current tilt through the first turn, then drift back.
    rest(unit,true,first?1000:100);
    unit.firstPopover=false;
    unit.card.focus({preventScroll:true});unit.card.dispatchEvent(new Event('cardGeometryChange'));
  }
  function toggle(unit){if(active===unit){if(!unit.closing)close(unit);}else if(!active)open(unit);}
  function resizeUnit(unit){
    const ratio=unit.root.getBoundingClientRect().width/340;
    unit.scale.style.setProperty('--card-scale',String(ratio));
    unit.root.dataset.baseScale=String(ratio);
    unit.card.vanillaTilt?.updateElementPosition();
    unit.card.dispatchEvent(new Event('cardGeometryChange'));
  }
  const resize=new ResizeObserver(()=>{
    units.forEach(resizeUnit);
    if(active)center(active,false);
  });
  const visibility=new IntersectionObserver(entries=>{
    entries.forEach(entry=>{
      const unit=units.find(item=>item.root===entry.target);if(!unit)return;
      unit.inView=entry.isIntersecting;
      unit.root.classList.toggle('is-offscreen',!unit.inView&&active!==unit);
      if(!unit.inView&&active!==unit){if(drag?.unit===unit)releaseDrag();destroyTilt(unit);suspend(unit);}
    });
  });
  function onScroll(){
    if(scrollFrame!==null)return;
    scrollFrame=requestAnimationFrame(()=>{
      scrollFrame=null;
      if(!active||active.closing)return;
      clearTimeout(centerTimer);centerTimer=setTimeout(()=>center(active),300);
    });
  }
  function syncMotion(){
    stopSprings();releaseDrag();
    document.body.dataset.reducedMotion=String(reduced.matches);
    document.body.classList.toggle('paused',reduced.matches||document.hidden);
    units.forEach(unit=>unit.root.classList.toggle('is-document-hidden',document.hidden));
    if(document.hidden){close(active,true);units.forEach(destroyTilt);clearTimeout(centerTimer);}
    else if(reduced.matches){units.forEach(destroyTilt);if(active){active.rotation.getAnimations().forEach(a=>a.finish());active.rotation.style.transition='none';active.rotation.style.transform='';center(active,false);}}
    else if(active||hovered)initialize(active||hovered);
    status();
  }
  units.forEach(unit=>{
    const {card,surface}=unit;
    resizeUnit(unit);resize.observe(unit.root);visibility.observe(unit.root);
    surface.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch'&&(!active||active===unit))chooseHover(unit);});
    surface.addEventListener('pointerleave',()=>{if(drag?.unit===unit)return;if(hovered===unit&&!unit.opened){hovered=null;rest(unit);}});
    // Mouse and pen tilt by hover only; dragging is touch-only (no hover there).
    surface.addEventListener('pointerdown',event=>{
      if(event.pointerType!=='touch'||!unit.root.contains(event.target)||(active&&active!==unit)||event.isPrimary===false||drag||unit.closing)return;
      drag={unit,id:event.pointerId,type:event.pointerType,x:event.clientX,y:event.clientY,pose:{...unit.pose},committed:false,moved:false};
    });
    surface.addEventListener('pointermove',event=>{
      if(drag){
        if(drag.unit!==unit||drag.id!==event.pointerId)return;
        const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
        if(Math.hypot(dx,dy)>6)drag.moved=true;
        if(!drag.committed){
          if(Math.abs(dx)<6||Math.abs(dx)<=Math.abs(dy)*1.2||!motion())return;
          chooseHover(unit);drag.committed=true;card.setPointerCapture(event.pointerId);card.classList.add('dragging');document.body.dataset.poseHeld='true';
        }
        // Same direction as hover: the pose follows the finger as it would a pointer.
        const width=unit.root.getBoundingClientRect().width*(unit.opened?Number(unit.root.dataset.presentScale):1);
        setPose(unit,drag.pose.x+dx/(width*.95),drag.pose.y+dy/(width*1.2));event.preventDefault();
      }else if(event.pointerType!=='touch'&&(!active||active===unit)&&unit.live&&card.contains(event.target)){
        // Only a pointer over the card itself steers it, never the stage around it.
        if(!card.vanillaTilt)chooseHover(unit);
        const rect=card.getBoundingClientRect();setPose(unit,(event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height);
      }
    });
    card.addEventListener('pointerleave',event=>{if(event.pointerType!=='touch'&&drag?.unit!==unit)rest(unit);});
    surface.addEventListener('pointerup',event=>{
      if(drag?.id!==event.pointerId)return;
      const previous=releaseDrag();
      if(previous.type==='touch'&&!previous.committed&&!previous.moved){unit.suppressUntil=performance.now()+400;toggle(unit);}
      else if(previous.committed&&!unit.opened)rest(unit);
    });
    surface.addEventListener('pointercancel',()=>{if(drag?.unit===unit){unit.suppressUntil=performance.now()+400;releaseDrag();if(!unit.opened)rest(unit);}});
    card.addEventListener('lostpointercapture',()=>{if(drag?.unit===unit)releaseDrag();});
    function clicked(event){event.preventDefault();if(performance.now()<unit.suppressUntil)return;toggle(unit);}
    card.addEventListener('click',clicked);
    card.addEventListener('focus',()=>{if(!active||active===unit)chooseHover(unit);});
    card.addEventListener('blur',()=>{if(unit.opened){close(unit);}else{if(hovered===unit)hovered=null;rest(unit);}});
    card.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();if(unit.opened)close(unit);else{releaseDrag();rest(unit);}return;}
      if(!allowed(unit)||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
      releaseDrag();let{x,y}=unit.pose;
      // Arrows move the virtual pointer, matching hover direction.
      if(event.key==='ArrowLeft')x-=.12;if(event.key==='ArrowRight')x+=.12;
      if(event.key==='ArrowUp')y-=.12;if(event.key==='ArrowDown')y+=.12;
      setPose(unit,x,y);event.preventDefault();
    });
    writeLight(unit.root,.5,.5);
  });
  window.addEventListener('scroll',onScroll,{passive:true});
  window.addEventListener('resize',()=>{if(active)center(active,false);},{passive:true});
  window.addEventListener('blur',()=>{releaseDrag();stopSprings();close(active,true);units.forEach(unit=>rest(unit,false));});
  document.addEventListener('visibilitychange',syncMotion);reduced.addEventListener('change',syncMotion);
  document.body.dataset.depthMode='depth';document.body.dataset.depthStrength='1.2';document.body.dataset.autoRunning='false';
  document.body.dataset.previewMode='persistent-3d';
  installMaterials();syncMotion();
  window.CardPresentation=Object.freeze({depth:1.2,maximumTilt:16,automaticOrbit:false,instances:units.length,activeOnly:true,popover:true,cachedList:false,
    motion:Object.freeze({present:presentMotion.duration,retreat:retreatMotion.duration})});
})();

  function update(next) {
    const text = next.usage;
    root.querySelectorAll(".archive-reading>strong").forEach((node) => {
      node.setAttribute("aria-label", text);
      const number = ownerDocument.createElement("span");
      number.className = "archive-number";
      const unit = ownerDocument.createElement("span");
      unit.className = "archive-unit";
      const parts = /^(.*?)(万亿|亿|万)$/.exec(text);
      number.textContent = parts ? parts[1] : text;
      unit.textContent = parts ? parts[2] : "";
      node.replaceChildren(number, unit);
    });
    root.querySelectorAll('.archive-foot [data-critical="sample"],.archive-foot span:last-child').forEach((node) => { node.textContent = "累计用量"; });
    root.querySelectorAll('.archive-foot [data-critical="serial"],.archive-foot span:first-child').forEach((node) => { node.textContent = "DS · 001"; });
    root.querySelector(".card-controller").setAttribute("aria-label",
      "DeepSeek 鲸鱼娘 " + next.tier + " 收藏卡，累计 Token " + text + "。悬停或方向键倾斜，点击或 Enter 取出，Escape 收回。");
  }
  update(options);
  return { update, destroy() {
    disposed = true;
    root.dataset.live = "false";
    root.querySelectorAll(".card-controller").forEach((node) => node.vanillaTilt?.destroy());
    scope.getAnimations({ subtree: true }).forEach((animation) => animation.cancel());
    timers.forEach((id) => ownerWindow.clearTimeout(id));
    frames.forEach((id) => ownerWindow.cancelAnimationFrame(id));
    cleanups.reverse().forEach((cleanup) => cleanup());
    blobs.forEach((url) => ownerWindow.URL.revokeObjectURL(url));
    scope.remove();
  } };
}

		function CollectibleFace({ card }) {
			const ref = react.useRef(null);
			const instance = react.useRef(null);
			react.useEffect(() => {
				if (!ref.current) return;
				instance.current = mountCollectibleCard(ref.current, { family: card.key, tier: card.tier, usage: fmtTokens(card.total) });
				return () => { instance.current.destroy(); instance.current = null; };
			}, [card.key, card.tier]);
			react.useEffect(() => {
				instance.current?.update({ tier: card.tier, usage: fmtTokens(card.total) });
			}, [card.total, card.tier]);
			return element("div", { className: "ust-card-face", ref });
		}
		function CardAlbum({ value, onChange }) {
			const [busy, setBusy] = react.useState(null);
			const [message, setMessage] = react.useState("");
			const lock = react.useRef(false);
			const request = react.useRef(null);
			react.useEffect(() => () => request.current?.abort(), []);
			const upgrade = async (card) => {
				if (lock.current) return;
				lock.current = true;
				setBusy(card.key); setMessage("");
				const controller = new AbortController(); request.current = controller;
				try {
					const response = await fetch("/api/usage-stats/cards/upgrade", {
						method: "POST", credentials: "same-origin", signal: controller.signal,
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ family: card.key, tier: card.next.tier }),
					});
					const json = await response.json();
					if (json.cards) onChange(json.cards);
					if (!response.ok || !json.ok) throw new Error(json.error === "not-eligible" ? "尚未达到升级条件" : "升级未完成，请刷新后重试");
					setMessage(card.label + " 已升级至 " + card.next.tier);
				} catch (error) {
					if (error.name !== "AbortError") setMessage(error.message);
				} finally {
					lock.current = false;
					if (!controller.signal.aborted) setBusy(null);
				}
			};
			const cards = value?.cards || [];
			return element("section", { className: "ust-album", id: "ust-album", role: "tabpanel", "aria-labelledby": "ust-tab-album" },
				element("div", { className: "ust-album-intro" },
					element("h2", null, "模型卡册"),
					element("p", null, "每个模型家族从 N 开始。活跃天数和累计用量同时达标后，亲手升一级。已获得的等级不会回退。"),
					element("p", null, "个人日用量基准：" + fmtTokens(value?.base || 0) + " Token · 卡册按全部历史计算，不受统计日期筛选影响。")),
				!value ? element("div", { className: "ust-warn" }, "卡册接口尚未加载。若刚更新插件，请重启 DSH 宿主。") : null,
				value?.error ? element("div", { className: "ust-warn", role: "alert" }, value.error) : null,
				element("div", { role: "status", "aria-live": "polite" }, message),
				value && !cards.length ? element("div", { className: "ust-placeholder" }, "开始使用模型后，第一张 N 卡就会出现在这里。") : null,
				element("div", { className: "ust-album-grid" }, cards.map((card) => element("article", { className: "ust-album-item", key: card.key },
					card.artwork ? element(CollectibleFace, { card }) : element("div", { className: "ust-card-back", "aria-label": card.label + " 卡面待制作" },
						element("span", { className: "ust-card-back-grade" }, card.tier),
						element("strong", null, card.label), element("span", null, "待制作"),
						element("small", null, "MODEL COLLECTION")),
					element("div", { className: "ust-card-info" },
						element("h3", null, card.label, element("span", { className: "ust-card-tier" }, card.tier)),
						element("p", null, "累计 " + fmtTokens(card.total) + " Token"),
						card.next ? element("div", { className: "ust-card-progress" },
							element("p", null, "下一等级 " + card.next.tier),
							element("label", null, "活跃 " + card.activeDays + " / " + card.next.days + " 天",
								element("progress", { max: card.next.days, value: Math.min(card.activeDays, card.next.days), "aria-label": "活跃天数" })),
							element("label", null, "等效 " + card.equivDays.toFixed(1) + " / " + card.next.equiv + " 天",
								element("progress", { max: card.next.equiv, value: Math.min(card.equivDays, card.next.equiv), "aria-label": "等效天数" })),
							element("button", { className: "ust-btn" + (card.next.ready ? " ust-btn--primary" : ""),
								disabled: !!busy || !card.next.ready || !!value.error, onClick: () => upgrade(card) },
								busy === card.key ? "保存中…" : card.next.ready ? "升级至 " + card.next.tier : "尚未达标"))
							: element("p", { className: "ust-card-max" }, "UR · 已达到最高等级"))))),
				element("details", { className: "ust-album-rules" }, element("summary", null, "升级规则 · adaptive-v1"),
					element("p", null, "基准 B 为全部有用量日子的单日总量中位数。家族某日用量达到 B 的 1% 才记一个活跃日；等效天数 = 家族累计用量 ÷ B。"),
					element("p", null, "R：7 活跃日 / 5 等效日；SR：15 / 15；SSR：40 / 50；UR：90 / 150。两项同时满足，一次手动升一级。"),
					element("p", null, "等级保存在当前 profile 的插件状态文件中；状态文件丢失会回到 N，但历史用量仍可用于逐级升级。其他模型卡面待制作，不影响积累和升级。"),
					element("a", { href: "/api/usage-stats/card-assets/SOURCE.md", target: "_blank", rel: "noopener" }, "人物素材与许可")));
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
			const [pageTab, setPageTab] = react.useState("stats");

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
							// 卡册升级后，较早发出的统计轮询不能把等级回写成旧值。
							setData((previous) => previous?.cards && json.cards
								&& (Number(previous.cards.revision) || 0) > (Number(json.cards.revision) || 0)
								? { ...json, cards: previous.cards }
								: json);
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
					element("div", { className: "ust-page-tabs", role: "tablist", "aria-label": "使用统计视图" },
						[["stats", "统计"], ["album", "卡册"]].map(([id, label]) => element("button", {
							key: id, id: "ust-tab-" + id, type: "button", role: "tab", "aria-selected": pageTab === id,
							"aria-controls": "ust-" + id, className: "ust-tab" + (pageTab === id ? " active" : ""),
							onClick: () => setPageTab(id),
						}, label))),
					pageTab === "stats" ? element("div", { className: "ust-rangebox" },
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
					) : null,
				),
				pageTab === "album" ? element(CardAlbum, { value: data.cards, onChange: (cards) => setData((previous) => ({ ...previous, cards })) }) : null,
				pageTab === "stats" ? element("div", { className: "ust-stats-content", id: "ust-stats", role: "tabpanel", "aria-labelledby": "ust-tab-stats" },
				element(SummaryMetrics, { summary: data.summary }),
				element("div", { className: "ust-metrics ust-window" },
					element(Metric, { icon: element(IconToken), label: "窗口 Token", value: fmtTokens(stats.total), sub: fmtTokens(stats.total) }),
					element(Metric, { icon: element(IconCalendar), label: "活跃天数", value: String(stats.activeDays) + " 天", sub: "有用量的天" }),
					element(Metric, { icon: element(IconTrend), label: "日均", value: fmtTokens(avgPerActive), sub: "按活跃天平均" }),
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
				) : null,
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
