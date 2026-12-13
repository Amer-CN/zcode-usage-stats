// dsh-usage-stats —— 使用统计(客户端)
// 排版：固定 px 字阶、WCAG 对比度达标、4 的倍数间距阶梯
// 图表：日历点阵 / 堆叠柱 / 刻度环，配色与排版自研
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
		// 类目色（色相 = 模型身份）：用于趋势柱、环形刻度、图例、模型列表
		// 色槽跟着模型走、不跟名次（见 withSlots）；「其他」固定为中性灰，不占色相
		const CATN = 6;
		const slotName = (i) => (i === "other" ? "-other" : String(i % CATN));
		const cF = (i) => "ust-cf" + slotName(i);
		const cS = (i) => "ust-cs" + slotName(i);
		const cB = (i) => "ust-cb" + slotName(i);
		const cVar = (i) => "var(--c" + slotName(i) + ")";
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
		const IconToken = () => icon(["M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20z", "M8 8h8", "M12 8v8"]);
		const IconBolt = () => icon(["M13 2L3 14h9l-1 8 10-12h-9l1-8z"]);
		const IconChat = () => icon(["M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"]);
		const IconCalendar = () => icon(["M3 4h18v18H3z", "M16 2v4", "M8 2v4", "M3 10h18"]);
		const IconTrend = () => icon(["M23 6l-9.5 9.5-5-5L1 18", "M17 6h6v6"]);
		const IconMail = () => icon(["M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z", "M22 6l-10 7L2 6"]);
		const IconRefresh = () => icon(["M23 4v6h-6", "M1 20v-6h6", "M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"]);
		const IconArrowLeft = () => icon(["M19 12H5", "M12 19l-7-7 7-7"]);
		const IconAlbum = () => icon(["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M8 3v18", "M12 8h5", "M12 12h5"]);
		function IconStats({ showUpdate }) {
			return element("svg", {
				viewBox: "0 0 24 24", width: 18, height: 18, fill: "none",
				stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round",
				"aria-hidden": "true", focusable: "false",
			},
				element("path", { d: "M5 20v-8" }),
				element("path", { d: "M11 20V6" }),
				element("path", { d: "M17 20v-5" }),
				element("path", { d: "M3 20h18" }),
				showUpdate ? element("circle", { className: "ust-nav-badge", cx: 20, cy: 4, r: 3.2, stroke: "none" }) : null,
			);
		}
		const IconShield = () => icon(["M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3z", "M8.5 12l2.5 2.5 4.5-5"]);
		const IconArrowUpRight = () => icon(["M7 17L17 7", "M7 7h10v10"]);
		const CARD_TIERS = ["N", "R", "SR", "SSR", "UR"];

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

		function SidebarIcon() {
			const info = useVersionInfo();
			return element(IconStats, { showUpdate: info?.updateAvailable });
		}

		const CSS = `__CSS__`;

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
		// 全部历史按用量排序的模型：决定每个模型的固定色槽
		function modelOrderOf(days) {
			const m = new Map();
			(days || []).forEach((d) => (d.byModel || []).forEach((x) => m.set(x.model, (m.get(x.model) || 0) + x.total)));
			return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([model]) => model);
		}
		// 历史前 6 的模型永远用自己的色槽，切换日期范围不换色；
		// 本窗口排进前列、但历史上没有色槽的模型，借用本窗口空着的槽位
		function withSlots(series, order) {
			const used = new Set();
			const own = series.map((s) => {
				if (s.children) return "other";
				const g = order.indexOf(s.model);
				if (g >= 0 && g < CATN) { used.add(g); return g; }
				return null;
			});
			return series.map((s, i) => {
				let slot = own[i];
				if (slot === null) { slot = 0; while (used.has(slot)) slot++; used.add(slot); }
				return { ...s, slot };
			});
		}
		// 尾部模型并入「其他」：同屏最多 5 个色相，其余一律灰色，颜色才不杂
		function foldModels(list, n = 4, order = []) {
			return withSlots(foldByTotal(list, n), order);
		}
		function foldByTotal(list, n) {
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
			return element("section", { className: "ust-summary", "aria-label": "全部历史总览" },
				element("div", { className: "ust-metrics ust-kpis" },
					element(Metric, { icon: element(IconToken), label: "累计 Token", value: fmtTokens(s.totalTokens), sub: "每一次使用，都在这里积累" }),
					element(Metric, { icon: element(IconBolt), label: "单日峰值", value: fmtTokens(s.peakDayTokens), sub: "历史最高一天" }),
					element(Metric, { icon: element(IconChat), label: "最长会话", value: fmtDuration(s.longestSessionMs), sub: "单个会话持续最久", text: true }),
					element(Metric, { icon: element(IconCalendar), label: "当前连续", value: String(s.currentStreak || 0) + " 天", sub: "有用量的连续天" }),
					element(Metric, { icon: element(IconTrend), label: "最长连续", value: String(s.longestStreak || 0) + " 天", sub: "历史最长连续" })),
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
					element("div", { className: "ust-tabs", role: "group", "aria-label": "活跃分布显示方式" },
						HEAT_MODES.map((m) => element("button", {
							key: m.id, type: "button", "aria-pressed": mode === m.id,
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
		// 一根柱 = 一天（或一小时），按模型堆叠；柱顶高度就是当天合计，峰值直接标数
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
			const [tableOpen, setTableOpen] = react.useState(false);
			const [hidden, setHidden] = react.useState({});
			const [hover, setHover] = react.useState(null);
			const [focus, setFocus] = react.useState(null);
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

			// 与环形图、模型列表同一套折叠与色槽：同一模型在页面各处同色
			const series = react.useMemo(() => foldModels(modelTotalsIn(days, wnd), 4, modelOrderOf(days)), [days, wnd]);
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
			// 每根柱占一个等宽槽位；槽位太窄时横向滚动，保证柱子仍可辨认
			const minBand = narrow ? 7 : 8;
			const needScroll = avail / N < minBand;
			let plotW = needScroll ? N * minBand : avail;
			// 不滚动时必须严丝合缝落在容器内（避免 1–2px 溢出触发横向滚动条）
			if (!needScroll) plotW = Math.max(80, Math.min(plotW, (boxW || 400) - PAD_L - PAD_R));
			const band = plotW / N;
			const barW = Math.max(3, Math.min(band * 0.62, 30));
			const W = PAD_L + plotW + PAD_R;
			const H = (boxW || 400) < 520 ? 168 : (boxW || 400) < 900 ? 200 : 240;
			const baseY = H - PAD_B;
			const topY = PAD_T;
			const x = (i) => PAD_L + (i + 0.5) * band;
			const y = (v) => baseY - (v / peakTotal) * (baseY - topY);

			// Y 轴：0 与峰值两档刻度，避免密集小字
			const grid = [
				element("line", { key: "g0", className: "ust-grid", x1: PAD_L, y1: topY, x2: PAD_L + plotW, y2: topY }),
				element("line", { key: "g1", className: "ust-baseline", x1: PAD_L, y1: baseY, x2: PAD_L + plotW, y2: baseY }),
				element("text", { key: "t0", className: "ust-axis", x: PAD_L, y: PAD_T - 6, textAnchor: "start" }, fmtTokens(peakTotal)),
				element("text", { key: "t1", className: "ust-axis", x: PAD_L - 7, y: baseY + 4, textAnchor: "end" }, "0"),
			];

			// X 轴标签：首、尾、中间均匀 3 个，共 5 个；首尾对齐柱子外沿
			const labelEvery = narrow ? Math.max(1, Math.ceil(N / 3)) : Math.max(1, Math.ceil(N / 5));
			const labelIdx = N <= 1 ? [0] : (() => {
				const set = new Set([0, N - 1]);
				for (let i = labelEvery; i < N - 1 - labelEvery / 2; i += labelEvery) set.add(i);
				return [...set].sort((a, b) => a - b);
			})();
			const xAxis = labelIdx.map((i) => element("text", {
				key: "x" + i, className: "ust-axis", y: baseY + 20,
				x: N > 1 && i === 0 ? x(i) - barW / 2 : N > 1 && i === N - 1 ? x(i) + barW / 2 : x(i),
				textAnchor: N > 1 && i === 0 ? "start" : N > 1 && i === N - 1 ? "end" : "middle",
			}, xLabel(xData[i])));

			// 峰值柱
			let peakIdx = 0, peakVal = -1;
			visTotals.forEach((v, i) => { if (v > peakVal) { peakVal = v; peakIdx = i; } });

			// 堆叠：排名第一的模型在最底层；最上一段圆角，段间以 1px 底色描边分隔
			const stacks = values.map((v) => {
				let from = 0, top = -1;
				const spans = v.vals.map((value, k) => {
					if (!visible[k] || !(value > 0)) return null;
					const span = { from, to: from + value };
					from += value; top = k;
					return span;
				});
				return { spans, top };
			});
			const bars = series.map((s, k) => {
				if (!visible[k]) return null;
				return element("g", { key: s.model, className: "ust-bar-series" }, stacks.map((stack, i) => {
					const span = stack.spans[k];
					if (!span) return null;
					const x0 = x(i) - barW / 2, x1 = x0 + barW, yBot = y(span.from);
					const yTop = Math.min(y(span.to), yBot - 1);
					const rad = stack.top === k ? Math.min(3, barW / 2, yBot - yTop) : 0;
					const d = rad > 0
						? "M" + x0 + " " + yBot + " V" + (yTop + rad) + " Q" + x0 + " " + yTop + " " + (x0 + rad) + " " + yTop
							+ " H" + (x1 - rad) + " Q" + x1 + " " + yTop + " " + x1 + " " + (yTop + rad) + " V" + yBot + " Z"
						: "M" + x0 + " " + yBot + " V" + yTop + " H" + x1 + " V" + yBot + " Z";
					return element("path", { key: i, className: cF(s.slot) + " ust-bar-seg" + ((hover !== null && hover !== i) || (focus && focus !== s.model) ? " is-dim" : ""), d });
				}));
			});

			// 峰值标注放在柱顶上方；靠左会压住 Y 轴刻度时，改放到柱顶右侧
			const peakMark = peakVal > 0 ? (() => {
				const px = x(peakIdx), py = y(peakVal);
				const nearAxis = px - 36 < PAD_L + 58;
				const callout = nearAxis
					? { x: px + barW / 2 + 5, textAnchor: "start" }
					: fitTrendCallout(px, W);
				return element("text", {
					className: "ust-callout", x: callout.x, y: nearAxis ? py + 10 : py - 7,
					textAnchor: callout.textAnchor,
				}, fmtTokens(peakVal));
			})() : null;

			const onMove = (e) => {
				if (!boxW) return;
				const rect = e.currentTarget.getBoundingClientRect();
				const sc = scrollRef.current ? scrollRef.current.scrollLeft : 0;
				const local = e.clientX - rect.left + sc;
				const i = Math.max(0, Math.min(N - 1, Math.floor((local - PAD_L) / band)));
				setHover(i);
				const rows = series.map((s, k) => visible[k]
					? element("div", { key: s.model, className: "ust-tip-row" },
						element("span", { className: "ust-tip-key" },
							element("span", { className: "ust-tip-swatch", style: { background: cVar(s.slot) } }),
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
						element("div", { className: "ust-sub" }, isHour ? "按小时比较各模型用量" : "所选日期内，各模型的 Token 用量"),
					),
					element("div", { className: "ust-sub" }, wnd.label),
				),
				element("div", { ref: boxRef },
					element("div", { className: "ust-plot" + (needScroll ? " is-scroll" : ""), ref: scrollRef },
						boxW > 0 ? element("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "用量趋势柱状图" },
							grid, xAxis, bars, peakMark,
							element("rect", { className: "ust-hit", x: 0, y: 0, width: W, height: H, onMouseMove: onMove, onMouseLeave: () => { setHover(null); clearTip(); } }),
						) : null,
					),
				),
				element("div", { className: "ust-legend" },
					series.map((s) => element("button", { type: "button", "aria-pressed": !hidden[s.model],
						key: s.model,
						className: "ust-legend-item",
						style: { opacity: hidden[s.model] ? 0.4 : 1 },
						onClick: () => setHidden((h) => ({ ...h, [s.model]: !h[s.model] })),
						// 悬停或键盘聚焦图例项：只突出这个模型，其余退后
						onMouseEnter: () => setFocus(s.model), onMouseLeave: () => setFocus(null),
						onFocus: () => setFocus(s.model), onBlur: () => setFocus(null),
					},
						element("span", { className: "ust-legend-dot " + cB(s.slot) }),
						element("span", null, s.model),
					)),
				),
				element("details", { className: "ust-data-table", onToggle: (e) => setTableOpen(e.currentTarget.open) },
					element("summary", null, "查看数据表", element("span", null, "无需悬停即可查看数值")),
					tableOpen ? element("div", { className: "ust-table-scroll", tabIndex: 0, "aria-label": "用量数据表，可横向滚动" },
						element("table", null,
							element("caption", null, wnd.label + " · Token 用量"),
							element("thead", null, element("tr", null,
								element("th", { scope: "col" }, isHour ? "小时" : "日期"),
								element("th", { scope: "col" }, "总量"),
								series.map((s) => element("th", { key: s.model, scope: "col" }, s.model)))),
							element("tbody", null, xData.map((d, i) => element("tr", { key: isHour ? d.hour : d.date },
								element("th", { scope: "row" }, isHour ? xLabel(d) : d.date),
								element("td", null, fmtTokens(values[i].total)),
								values[i].vals.map((value, k) => element("td", { key: series[k].model }, fmtTokens(value)))))))) : null),
				tipEl,
			);
		}

		// ---------- 3) 用量分布 ----------
		// 每个刻度占 1%。「其他」仅用于显示，展开后始终传递原始模型 ID 或项目行。
		function Donut({ days, window: wnd, wide, dimension = "model", onDimension, projectDistribution,
			onRetryProjects, onSelectModel, onSelectProject, selectedModel, selectedProjectKey }) {
			const [boxRef, boxW] = useMeasure();
			const [active, setActive] = react.useState(null);
			const [visibleChildren, setVisibleChildren] = react.useState(0);
			const [placeTip, clearTip, tipEl] = useTip();
			const byProject = dimension === "project";
			const kind = byProject ? "项目" : "模型";
			const chunks = 20;
			const projectRows = projectDistribution?.rows;
			const segs = react.useMemo(() => {
				if (!byProject) return foldModels(modelTotalsIn(days, wnd), 4, modelOrderOf(days));
				return foldByTotal(projectRows || [], 4).map((row, index) => ({ ...row, slot: row.children ? "other" : index }));
			}, [byProject, days, wnd, projectRows]);
			const sum = segs.reduce((value, row) => value + row.total, 0);
			const nameOf = (row) => row.children ? "其他 " + row.children.length + " 个" + kind : byProject ? row.label : row.model;
			const keyOf = (row) => row.children ? "fold" : "item:" + (byProject ? row.key : row.model);
			const selected = (row) => !row.children && (byProject ? row.key === selectedProjectKey : row.model === selectedModel);
			const actionLabel = (row) => row.children ? "展开" + nameOf(row) : "选择" + kind + " " + (byProject ? (row.cwd || row.label) : row.model);
			const pick = (row) => {
				if (row.children) setVisibleChildren((n) => n ? 0 : chunks);
				else if (byProject) onSelectProject?.(row);
				else onSelectModel?.(row.model);
			};
			const switchDimension = (next) => {
				if (dimension === next) return;
				setVisibleChildren(0);
				setActive(null);
				clearTip();
				onDimension?.(next);
			};
			const keyActivate = (fn) => (e) => {
				if (!e) return;
				if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") { e.preventDefault(); fn(); }
			};

			const TICKS = 100;
			let used = 0;
			const counts = segs.map((m) => {
				const t = sum > 0 ? Math.round((m.total / sum) * TICKS) : 0;
				used += t;
				return t;
			});
			if (sum > 0 && counts.length) counts[0] += TICKS - used;

			const SIZE = Math.max(140, Math.min(200, boxW || 176));
			const CX = SIZE / 2, CY = SIZE / 2;
			const R = SIZE / 2 - 20;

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
						className: cS(s.slot) + " ust-tick",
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
						element("div", { className: "ust-tip-title" }, nameOf(s)),
						element("div", { className: "ust-tip-body" }, fmtTokens(s.total) + " tokens · " + (sum > 0 ? (s.total / sum * 100).toFixed(1) : "0") + "%"),
						byProject && s.cwd ? element("div", { className: "ust-tip-body" }, s.cwd) : null,
					);
					const show = (e) => { setActive(keyOf(s)); placeTip(e, tip); };
					hitBands.push(element("path", {
						key: "hb" + si, className: "ust-hitband",
						d: annulus((acc - 0.5) * 3.6, (acc + n - 0.5) * 3.6, R - 5, R + TIP_MAX + 6),
						onMouseEnter: show, onMouseMove: show,
						onMouseLeave: () => { setActive(null); clearTip(); },
					}));
				}
				acc += n;
			});

			const projectError = byProject && projectDistribution?.error;
			const projectLoading = byProject && projectDistribution?.loading;
			const empty = !segs.length || sum === 0;
			return element("section", { className: "ust-block ust-distribution", "aria-label": "用量分布" },
				element("div", { className: "ust-block-head" },
					element("div", null,
						element("h2", { className: "ust-h2" }, "用量分布"),
						element("div", { className: "ust-sub" }, wnd.label + " · 按" + kind + "统计"),
					),
					element("div", { className: "ust-tabs ust-insight-tabs", role: "group", "aria-label": "用量分布维度" },
						[["model", "模型"], ["project", "项目"]].map(([id, label]) => element("button", { key: id, type: "button",
							className: "ust-tab" + (dimension === id ? " active" : ""), "aria-pressed": dimension === id,
							onClick: () => switchDimension(id) }, label))),
				),
				element("div", { ref: boxRef },
					projectError ? element("div", { className: "ust-drill-state is-error", role: "alert" },
						element("span", null, "加载失败：" + projectError),
						element("button", { type: "button", className: "ust-btn", onClick: onRetryProjects }, "重试项目分布"))
					: projectLoading || empty ? element("div", { className: "ust-drill-state", role: "status" }, projectLoading ? "正在加载项目用量…" : "当前时间范围没有" + kind + "用量")
					: element("div", { className: "ust-donut-wrap" + (wide ? " is-wide" : "") },
						element("div", { className: "ust-donut", style: { width: SIZE + "px", height: SIZE + "px" } },
							element("svg", { viewBox: "0 0 " + SIZE + " " + SIZE, role: "img", "aria-label": kind + "用量刻度环" }, ticks, hitBands),
							element("div", { className: "ust-donut-center" },
								element("div", { className: "num" }, fmtTokens(sum)),
								element("div", { className: "lab" }, "tokens"),
							),
						),
						element("ul", { className: "ust-models" },
							segs.flatMap((s) => {
								const folded = !!s.children;
								const name = nameOf(s);
								const pct = sum > 0 ? Math.round((s.total / sum) * 100) : 0;
								const row = element("li", {
									key: keyOf(s),
									className: "ust-model is-pickable" + (folded ? " is-fold" : "") + (selected(s) ? " is-selected" : ""),
									style: { opacity: active && active !== keyOf(s) ? 0.45 : 1 },
									role: "button",
									tabIndex: 0,
									"aria-label": actionLabel(s),
									"aria-expanded": folded ? (visibleChildren ? "true" : "false") : undefined,
									"aria-current": selected(s) ? "true" : undefined,
									onClick: () => pick(s),
									onKeyDown: keyActivate(() => pick(s)),
									onMouseEnter: () => setActive(keyOf(s)),
									onMouseLeave: () => setActive(null),
								},
									element("span", { className: "ust-model-name" },
										element("span", { className: "ust-model-dot " + cB(s.slot) }),
										element("span", { title: byProject && s.cwd || name }, name,
											byProject && s.cwd ? element("small", { className: "ust-distribution-path" }, s.cwd) : null)),
									// 同一基线上的占比条：整行宽度只用于比较，数值仍由右侧文字给出。
									element("span", { className: "ust-model-track", "aria-hidden": "true" },
										element("span", {
											className: "ust-model-bar " + cB(s.slot),
											style: { width: (sum > 0 ? Math.max(0, Math.min(100, s.total / sum * 100)) : 0) + "%" },
										})),
									element("span", { className: "ust-model-row" },
										element("span", { className: "ust-model-sub" }, fmtTokens(s.total)),
										element("span", { className: "ust-model-val" }, pct + "%")),
								);
								if (!folded || !visibleChildren) return [row];
								const kids = element("li", { key: "children", className: "ust-model-kids" },
									element("ul", { className: "ust-model-children" },
										s.children.slice(0, visibleChildren).map((c) => element("li", {
											key: keyOf(c),
											className: "ust-model-child" + (selected(c) ? " is-selected" : ""),
											role: "button",
											tabIndex: 0,
											"aria-label": actionLabel(c), "aria-current": selected(c) ? "true" : undefined,
											onClick: () => pick(c),
											onKeyDown: keyActivate(() => pick(c)),
										},
											element("span", { className: "ust-model-child-name" }, nameOf(c),
												byProject && c.cwd ? element("small", { className: "ust-distribution-path" }, c.cwd) : null),
											element("span", { className: "ust-model-child-val" }, fmtTokens(c.total))))),
									s.children.length > visibleChildren ? element("button", { type: "button", className: "ust-btn ust-btn--ghost", onClick: () => setVisibleChildren((n) => n + chunks) }, "显示更多" + kind) : null);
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
		const emptyDrill = () => ({ level: "ranking", model: null, projectKey: null, projectLabel: "", projectCwd: null, legacyProject: false, projectQuery: "", sessionQuery: "", offset: 0, expandedSessionId: null });
		const emptySessions = () => ({ loading: false, loadingMore: false, rows: [], error: null, nextOffset: null, generation: null });
		// 会话行的稳定身份：翻页追加时用它去重，同一行绝不出现在列表里两次
		function sessionRowKeyOf(row) {
			if (!row || typeof row !== "object") return "";
			if (typeof row.key === "string" && row.key) return "key:" + row.key;
			if (typeof row.id === "string" && row.id) return "id:" + row.id;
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
				const title = row.id && Object.hasOwn(map, row.id) ? map[row.id] : null;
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
			react.useLayoutEffect(() => {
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
			if (!id) return element("span", { className: "ust-sess-name" }, element("span", { className: "ust-sess-label" }, display));
			return element("span", { className: "ust-sess-name" },
				element("button", {
					type: "button", className: "ust-sess-label",
					"aria-label": "复制会话 ID " + id,
					onClick: copy,
				}, display),
				element("span", { className: "ust-sess-copy-status" },
					copied ? element("span", { className: "ust-sess-copied", role: "status" }, "已复制会话ID") : null),
			);
		}

		function Drilldown(props) {
			const p = props;
			const rankingListRef = react.useRef(null);
			const ranking = p.level === "ranking";
			const atSessions = ranking || p.level === "sessions";
			const atModels = p.level === "models";
			const projectFirst = p.dimension === "project";
			const kind = atModels ? "模型" : "项目";
			const view = atSessions ? p.sessions : p.projects;
			const title = ranking ? "消耗最高的会话" : (atSessions ? "会话" : kind) + "明细";
			const backLabel = atSessions ? (projectFirst ? "返回模型" : "返回项目") : "返回排行榜";
			const project = p.projectCwd || p.projectLabel;
			const crumbs = projectFirst ? [project, p.model] : [p.model, project];

			react.useEffect(() => {
				const list = rankingListRef.current;
				if (!ranking || view.error || !list) return;
				const rows = Array.from(list.querySelectorAll(".ust-sess-row")).slice(0, 5);
				if (!rows.length) return;
				const measure = () => {
					const listStyle = window.getComputedStyle(list);
					let height = parseFloat(listStyle.paddingTop) + parseFloat(listStyle.paddingBottom);
					// 只量首五条主行，展开的桶明细和追加后的第五条下边框不撑大视口。
					rows.forEach((row, index) => {
						const style = window.getComputedStyle(row.parentElement);
						const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
						const divider = index < rows.length - 1 ? parseFloat(style.borderBottomWidth) : 0;
						height += row.getBoundingClientRect().height + padding + divider;
					});
					const value = height + "px";
					if (list.style.getPropertyValue("--ust-ranking-height") !== value) list.style.setProperty("--ust-ranking-height", value);
				};
				measure();
				if (typeof ResizeObserver !== "undefined") {
					const observer = new ResizeObserver(measure);
					rows.forEach((row) => observer.observe(row));
					return () => observer.disconnect();
				}
				window.addEventListener("resize", measure);
				return () => window.removeEventListener("resize", measure);
			}, [ranking, view.rows, view.error]);

			const search = element("input", {
				className: "ust-search", type: "search",
				"aria-label": atSessions ? "搜索会话" : "搜索" + kind,
				placeholder: ranking ? "搜索标签、ID 或项目路径" : atSessions ? "搜索会话标签或 ID" : atModels ? "搜索模型名称" : "搜索项目名或完整路径",
				value: atSessions ? p.sessionQuery : p.projectQuery,
				onChange: (e) => (atSessions ? p.onSessionQuery(e.target.value) : p.onProjectQuery(e.target.value)),
			});

			let body;
			if (view.loading && !view.rows.length) {
				body = element("div", { className: "ust-drill-state", role: "status" }, "正在加载" + (ranking ? "会话排行" : title) + "…");
			} else if (view.error) {
				body = element("div", { className: "ust-drill-state is-error", role: "alert" },
					element("span", null, "加载失败：" + view.error),
					element("button", { className: "ust-btn ust-drill-retry", type: "button", onClick: p.onRetry }, "重试"),
				);
			} else if (!view.rows.length) {
				body = element("div", { className: "ust-drill-state", role: "status" },
					atSessions
						? (p.legacyProject ? "该分组只保留历史汇总，没有可展开的会话明细" : p.sessionQuery ? "没有匹配的会话" : "当前时间范围没有可归属的会话用量")
						: "没有匹配的" + kind);
			} else if (atSessions) {
				body = element("ol", {
					className: "ust-drill-list" + (ranking ? " ust-ranking-list" : ""),
					...(ranking ? { ref: rankingListRef, tabIndex: 0, "aria-label": "会话排行榜" } : {}),
				}, view.rows.map((row, index) => {
					// 旧宿主可能同时缺 key 和 id。它的匿名行保留在原页序号，不能按相同标题合并或一起展开。
					const sessionKey = sessionRowKeyOf(row) || "index:" + index;
					const display = row.label || row.title || row.id || "未知会话";
					const expanded = p.expandedSessionId !== null && p.expandedSessionId !== undefined && p.expandedSessionId === sessionKey;
					return element("li", { key: sessionKey, className: "ust-sess" },
						element("div", { className: "ust-sess-row" },
							ranking ? element("span", { className: "ust-insight-rank", "aria-hidden": true }, String(index + 1).padStart(2, "0")) : null,
							element("div", { className: "ust-sess-identity" },
								element(SessionName, { row }),
								ranking ? element("span", { className: "ust-sess-path", title: row.cwd || undefined }, row.cwd || "工作目录不可用") : null),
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
						"aria-label": "查看" + kind + " " + (row.cwd || row.label),
						onClick: () => atModels ? p.onOpenModel(row) : p.onOpenProject(row),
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
					element("button", {
					type: "button", className: "ust-btn ust-drill-more" + (ranking ? " ust-btn--ghost" : ""), disabled: !!view.loadingMore,
						onClick: () => {
							if (ranking) rankingListRef.current?.focus();
							p.onLoadMore();
						},
					},
						view.loadingMore ? "加载中…" : ranking ? "查看更多排名" : "加载更多"))
				: null;

			return element("section", { className: "ust-block ust-top-sessions ust-drill" + (ranking ? " ust-drill--ranking" : ""), "aria-label": title },
				!ranking ? element("div", { className: "ust-drill-head" },
					element("button", {
						type: "button", className: "ust-drill-back",
						"aria-label": atSessions ? backLabel + "列表" : backLabel,
						onClick: p.onBack,
					}, element(IconArrowLeft), backLabel),
					element("div", { className: "ust-drill-crumb", "aria-label": "当前筛选" },
						element("span", { className: "ust-crumb" }, projectFirst ? "项目" : "模型"),
						crumbs.filter(Boolean).map((text, index) => element(react.Fragment, { key: index },
							element("span", { className: "ust-crumb-sep", "aria-hidden": true }, "/"),
							element("span", { className: "ust-crumb is-strong" }, text)))),
					element("button", { type: "button", className: "ust-btn ust-btn--ghost ust-insight-clear", onClick: p.onClear }, "清除筛选")) : null,
				element("div", { className: "ust-block-head" },
					element("div", null,
						element("h2", { className: "ust-h2" }, title),
						element("div", { className: "ust-sub" }, "按当前日期范围内的 Token 用量降序"),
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
			const copySeq = react.useRef(0), mounted = react.useRef(false);
			react.useLayoutEffect(() => {
				mounted.current = true;
				return () => { mounted.current = false; copySeq.current += 1; };
			}, []);
			const text = info.prompt || "";
			const copy = async () => {
				const seq = ++copySeq.current;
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
					if (mounted.current && seq === copySeq.current) setCopied(true);
				} catch {
					if (mounted.current && seq === copySeq.current) setCopied(false);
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

		// __CARD_RUNTIME__
		function CollectibleFace({ card }) {
			const ref = react.useRef(null);
			const instance = react.useRef(null);
			react.useEffect(() => {
				if (!ref.current) return;
				instance.current = mountCollectibleCard(ref.current, { family: card.key, tier: card.tier, usage: fmtTokens(card.total) });
				return () => { instance.current.destroy(); instance.current = null; };
			}, [card.key, card.tier]);
			react.useEffect(() => {
				instance.current?.update({ family: card.key, tier: card.tier, usage: fmtTokens(card.total) });
			}, [card.total, card.tier]);
			return element("div", { className: "ust-card-face", ref });
		}
		// 未制作卡面的家族显示「未揭晓卡背」：家族首字封印 + 随等级变色的边框，不套用任何模型的品牌视觉
		function CardBack({ card, tier, serial }) {
			return element("div", { className: "ust-card-back", "data-tier": tier, "aria-label": card.label + " 卡面待制作" },
				element("span", { className: "ust-card-back-grade" }, tier),
				element("span", { className: "ust-card-back-serial", "aria-hidden": "true" }, "No." + String(serial).padStart(3, "0")),
				element("span", { className: "ust-card-back-seal", "aria-hidden": "true" }, (String(card.label).match(/[A-Za-z0-9一-鿿]/) || ["?"])[0].toUpperCase()),
				element("strong", null, card.label),
				element("span", { className: "ust-card-back-state" }, "卡面待制作"),
				element("small", null, "用量持续积累；卡面完成且达标后可升级"));
		}
		function CardVisual({ card, tier, serial }) {
			return card.artwork ? element(CollectibleFace, { card: tier === card.tier ? card : { ...card, tier } }) : element(CardBack, { card, tier, serial });
		}
		// 升级过渡：卡从网格飞到屏幕中央 → 蓄力 → 加速转身、侧面朝前时换成新等级 → 扫光落印 → 飞回原位。
		// 保存请求与动画同时开始；转身前必须拿到保存结果，失败就抖一下、原样飞回。点击或 Esc / Enter / 空格跳过。
		const FLIGHT_SPIN = { R: 540, SR: 540, SSR: 900, UR: 900 };
		const flightAllowed = () => typeof document.querySelector === "function" && typeof window.matchMedia === "function"
			&& !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		// 历史卡面：等级只升不降，但获得过的每一级都能回看，也能重播那一级的升级动画。
		function TierViewer({ card, serial, tier, flying, onTier, onReplay, onClose }) {
			const face = react.useRef(null);
			const closeRef = react.useRef(null);
			const dialogRef = react.useRef(null);
			react.useEffect(() => {
				const dialog = dialogRef.current, previous = document.activeElement;
				if (!dialog) return undefined;
				// 隔离从查看器到 body 的每一层兄弟节点，覆盖卡册和宿主外壳；保留原 inert 状态。
				const isolated = [];
				for (let branch = dialog; branch && branch !== document.body; branch = branch.parentElement) {
					for (const sibling of branch.parentElement?.children || []) {
						if (sibling === branch) continue;
						isolated.push([sibling, sibling.getAttribute("inert")]);
						sibling.setAttribute("inert", "");
					}
				}
				const focusClose = () => closeRef.current?.focus();
				const onFocus = (e) => { if (!dialog.contains(e.target)) focusClose(); };
				const onTab = (e) => {
					if (e.key !== "Tab") return;
					const controls = Array.from(dialog.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'))
						.filter((node) => node.tabIndex >= 0 && !node.closest?.("[inert], [hidden]"));
					e.preventDefault();
					const index = controls.indexOf(document.activeElement);
					const next = index < 0 ? (e.shiftKey ? controls.length - 1 : 0) : (index + (e.shiftKey ? -1 : 1) + controls.length) % controls.length;
					if (controls[next]) controls[next].focus(); else focusClose();
				};
				window.addEventListener("keydown", onTab, true);
				window.addEventListener("focusin", onFocus, true);
				focusClose();
				return () => {
					window.removeEventListener("keydown", onTab, true);
					window.removeEventListener("focusin", onFocus, true);
					for (const [node, inert] of isolated) {
						if (inert === null) node.removeAttribute("inert"); else node.setAttribute("inert", inert);
					}
					if (previous?.isConnected && !previous.disabled && !previous.closest?.("[inert]")) previous.focus?.();
				};
			}, []);
			react.useEffect(() => {
				// 重播期间按键交给动画（跳过），焦点圈定与背景隔离持续到查看器卸载。
				if (flying) return undefined;
				const onKey = (e) => {
					if (e.key === "Escape") { e.preventDefault(); onClose(); }
					else if (e.key === "ArrowLeft") { e.preventDefault(); onTier(-1); }
					else if (e.key === "ArrowRight") { e.preventDefault(); onTier(1); }
				};
				window.addEventListener("keydown", onKey, true);
				return () => window.removeEventListener("keydown", onKey, true);
			}, [tier, flying]);
			const index = CARD_TIERS.indexOf(tier), current = CARD_TIERS.indexOf(card.tier);
			return element("div", { className: "ust-tierview", ref: dialogRef, role: "dialog", "aria-modal": "true", "aria-label": card.label + " 历史卡面 " + tier,
				onClick: (e) => { if (e.target === e.currentTarget) onClose(); } },
				element("div", { className: "ust-tierview-panel" },
					element("div", { className: "ust-tierview-head" },
						element("div", null, element("span", null, card.label), element("h3", null, "历史卡面")),
						element("button", { type: "button", className: "ust-btn ust-tierview-close", ref: closeRef, onClick: onClose }, "关闭")),
					element("div", { className: "ust-tierview-stage ust-card-display" + (flying ? " is-flying" : ""), inert: "", ref: face }, element(CardVisual, { card, tier, serial })),
					element("div", { className: "ust-tierview-tier", role: "group", "aria-label": "已获得的等级" },
						CARD_TIERS.map((t, i) => i <= current ? element("button", {
							key: t, type: "button", "aria-current": t === tier ? "true" : undefined, "aria-label": "查看 " + t + " 卡面",
							disabled: t === tier, onClick: () => onTier(i - index),
						}, t) : null)),
					element("p", { className: "ust-tierview-note" }, tier === card.tier ? "当前等级 · 等级只升不降" : "已获得过的等级 · 卡面按当时等级展示"),
					index > 0 ? element("button", { type: "button", className: "ust-btn ust-tierview-replay", disabled: !flightAllowed(), onClick: () => onReplay(card, CARD_TIERS[index - 1], tier, face.current) },
						"重播 " + CARD_TIERS[index - 1] + " → " + tier + " 动画") : null));
		}
		function UpgradeFlight({ flight, onDone }) {
			const { card, from, to, rect, serial } = flight;
			// 目标放大倍数：先按视口约束，再决定是否参与排版
			const zoomRaw = Math.min(1.24, (window.innerHeight * 0.8) / rect.height, (window.innerWidth * 0.88) / rect.width);
			const zoom = zoomRaw > 1.02 ? zoomRaw : 1;
			const refs = { backdrop: react.useRef(null), stage: react.useRef(null), flip: react.useRef(null), aura: react.useRef(null), flash: react.useRef(null), shine: react.useRef(null), stamp: react.useRef(null) };
			const [phase, setPhase] = react.useState("lift");
			const skipRef = react.useRef(() => {});
			react.useEffect(() => {
				let alive = true, skipped = false;
				const running = new Set(), waiters = new Set();
				const play = (node, frames, options) => {
					if (!alive || !node) return Promise.resolve();
					const animation = node.animate(frames, { fill: "forwards", ...options });
					running.add(animation);
					if (skipped) animation.finish();
					return animation.finished.catch(() => {}).then(() => { running.delete(animation); });
				};
				const wait = (ms) => new Promise((resolve) => {
					const done = () => { clearTimeout(timer); waiters.delete(done); resolve(); };
					const timer = setTimeout(done, skipped ? 0 : ms);
					waiters.add(done);
				});
				skipRef.current = () => {
					skipped = true;
					running.forEach((animation) => { if (animation.effect.getTiming().iterations !== Infinity) animation.finish(); });
					waiters.forEach((done) => done());
				};
				// 放大通过 zoom 参与排版（卡面文字与立绘按最终尺寸重新栅格），变换只做位移；
				// 静止时 1:1 像素，运动中也不会把 320px 的位图硬拉大。
				const at = (r) => ({ x: r.left - rect.left, y: r.top - rect.top, s: r.width / (rect.width * zoom) });
				const css = (p) => "translate(" + p.x + "px, " + p.y + "px) scale(" + p.s + ")";
				const vw = window.innerWidth, vh = window.innerHeight;
				const center = { x: vw / 2 - (rect.width * zoom) / 2 - rect.left, y: vh / 2 - (rect.height * zoom) / 2 - rect.top, s: 1 };
				const start = { x: 0, y: 0, s: 1 / zoom };
				const flyHome = async () => {
					if (alive) setPhase("home");
					play(refs.aura.current, [{ opacity: 1 }, { opacity: 0 }], { duration: 260 });
					const home = flight.source && flight.source.isConnected ? at(flight.source.getBoundingClientRect()) : { x: 0, y: 0, s: 1 };
					play(refs.backdrop.current, [{ opacity: 1 }, { opacity: 0 }], { duration: 480, easing: "ease-in" });
					// 落印已在揭晓结束时淡出；回位和失败返回都不能重新点亮目标等级。
					await play(refs.stage.current, [{ transform: css(center) }, { transform: css(home) }], { duration: 520, easing: "cubic-bezier(.5,0,.2,1)" });
				};
				(async () => {
					play(refs.backdrop.current, [{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: "ease-out" });
					// 先给两面的挂载与布局两帧时间；这不是图片 decode() 或材质就绪保证。
					await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
					await play(refs.stage.current, [{ transform: css(start) }, { transform: css(center) }], { duration: 480, easing: "cubic-bezier(.2,.8,.2,1)" });
					if (!alive) return;
					// 蓄力：等级色光晕呼吸、卡身轻颤，直到保存结果返回（至少 0.45 秒）
					setPhase("charge");
					const breathe = refs.aura.current.animate([{ opacity: 0.2, transform: "scale(.94)" }, { opacity: 0.95, transform: "scale(1.06)" }], { duration: 380, iterations: Infinity, direction: "alternate", easing: "ease-in-out" });
					const tremble = refs.flip.current.animate([{ transform: "rotateZ(0deg)" }, { transform: "rotateZ(-0.8deg) translateY(-1px)" }, { transform: "rotateZ(0.8deg) translateY(1px)" }, { transform: "rotateZ(0deg)" }], { duration: 160, iterations: Infinity });
					running.add(breathe); running.add(tremble);
					const [result] = await Promise.all([flight.result, wait(450)]);
					breathe.cancel(); tremble.cancel(); running.delete(breathe); running.delete(tremble);
					if (!alive || result.aborted) return;
					if (!result.ok) {
						setPhase("failed");
						await play(refs.flip.current, [{ transform: "none" }, { transform: "translateX(-12px) rotateZ(-2deg)" }, { transform: "translateX(10px) rotateZ(2deg)" }, { transform: "translateX(-6px) rotateZ(-1deg)" }, { transform: "none" }], { duration: 440, easing: "ease-out" });
						await flyHome();
						if (alive) onDone(result);
						return;
					}
					// 转身：先慢后快再回弹；转到侧面的那一刻闪白，背面就是新等级的卡
					setPhase("spin");
					const spin = FLIGHT_SPIN[to] || 540;
					const spinMs = spin > 540 ? 1150 : 900;
					play(refs.aura.current, [{ opacity: 0.6, transform: "scale(1)" }, { opacity: 1, transform: "scale(1.18)" }, { opacity: 0.5, transform: "scale(1)" }], { duration: spinMs });
					play(refs.flash.current, [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 0.9, offset: 0.52 }, { opacity: 0, offset: 0.78 }, { opacity: 0 }], { duration: spinMs });
					await play(refs.flip.current, [{ transform: "rotateY(0deg)" }, { transform: "rotateY(" + spin + "deg)" }], { duration: spinMs, easing: "cubic-bezier(.6,0,.2,1.12)" });
					if (!alive) return;
					// 揭晓：等级色扫光（UR 两遍全息）、等级落印、光点迸开
					setPhase("reveal");
					const shine = refs.shine.current, box = shine.parentElement, face = box.parentElement;
					// 飞行 zoom 和卡内景深会改变纸张投影，不能拿起飞前展示位的留白猜扫光边界。
					const paper = face.querySelector(".frame-plane, .ust-card-back");
					if (paper) {
						const bounds = paper.getBoundingClientRect(), origin = face.getBoundingClientRect();
						const scaleX = origin.width / face.offsetWidth, scaleY = origin.height / face.offsetHeight;
						const corner = parseFloat(getComputedStyle(face.querySelector(".card-stock") || paper).borderTopLeftRadius) || 0;
						Object.assign(box.style, {
							left: (bounds.left - origin.left) / scaleX + "px", top: (bounds.top - origin.top) / scaleY + "px",
							width: bounds.width / scaleX + "px", height: bounds.height / scaleY + "px", marginLeft: "0px",
							borderRadius: corner * bounds.width / paper.offsetWidth / scaleX + "px",
							// 合成光带也按同一圆角裁切，避免混合层在纸边外留下亮线。
							clipPath: "inset(0 round " + corner * bounds.width / paper.offsetWidth / scaleX + "px)",
						});
						// 落印不在 zoom 子树中，须把真实卡心换算回舞台坐标，不能沿用舞台的 50%。
						const stage = refs.stage.current, stageBounds = stage.getBoundingClientRect();
						Object.assign(refs.stamp.current.style, {
							left: (bounds.left + bounds.width / 2 - stageBounds.left) * stage.offsetWidth / stageBounds.width + "px",
							top: (bounds.top + bounds.height / 2 - stageBounds.top) * stage.offsetHeight / stageBounds.height + "px",
						});
					}
					// 位移百分比以光带自身为基准；UR 只有 90% 宽，须把斜切角也完全移出卡框。
					const overhang = Math.tan(16 * Math.PI / 180) * shine.offsetHeight / 2 + 1;
					const sweep = play(shine, [
						{ opacity: 1, transform: "translateX(" + -Math.ceil(shine.offsetWidth + overhang) + "px) skewX(-16deg)" },
						{ opacity: 1, transform: "translateX(" + Math.ceil(shine.parentElement.clientWidth + overhang) + "px) skewX(-16deg)" },
					], { duration: 760, easing: "ease-in-out", iterations: to === "UR" ? 2 : 1, fill: "none" });
					const stamp = play(refs.stamp.current, [
						{ opacity: 0, transform: "scale(2.6) rotate(-10deg)", filter: "blur(6px)", easing: "cubic-bezier(.2,1.5,.4,1)" },
						{ opacity: 1, transform: "scale(1) rotate(-6deg)", filter: "blur(0)", offset: 0.4 },
						{ opacity: 1, transform: "scale(1) rotate(-6deg)", filter: "blur(0)", offset: 0.72 },
						{ opacity: 0, transform: "scale(1.12) rotate(-6deg)", filter: "blur(2px)" },
					], { duration: 1100 });
					await Promise.all([sweep, stamp]);
					if (!alive) return;
					await flyHome();
					if (alive) onDone(result);
				})();
				const onKey = (e) => { if (e.key === "Escape" || e.key === "Enter" || e.key === " ") { e.preventDefault(); skipRef.current(); } };
				window.addEventListener("keydown", onKey, true);
				return () => {
					alive = false;
					window.removeEventListener("keydown", onKey, true);
					running.forEach((animation) => animation.cancel());
					waiters.forEach((done) => done());
				};
			}, [flight.id]);
			const sparks = react.useMemo(() => Array.from({ length: 18 }, (_, i) => element("i", { key: i, style: {
				"--a": (i * 360 / 18 + (i % 3) * 6) + "deg", "--d": (120 + (i * 41) % 130) + "px", "--t": (0.7 + (i % 5) * 0.12) + "s",
			} })), [flight.id]);
			return element("div", { className: "ust-flight is-" + phase, "data-tier": to, "aria-hidden": "true", onClick: () => skipRef.current() },
				element("div", { className: "ust-flight-backdrop", ref: refs.backdrop }),
				element("div", { className: "ust-flight-stage", ref: refs.stage, style: { left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px" } },
					element("div", { className: "ust-flight-aura ust-flight-box", ref: refs.aura }),
					element("div", { className: "ust-flight-flip", ref: refs.flip, style: { zoom } },
						element("div", { className: "ust-card-display ust-flight-face" }, element(CardVisual, { card, tier: from, serial })),
						element("div", { className: "ust-card-display ust-flight-face is-back" },
							element(CardVisual, { card, tier: to, serial }),
							element("div", { className: "ust-flight-shine ust-flight-box" }, element("i", { ref: refs.shine })))),
					element("div", { className: "ust-flight-flash ust-flight-box", ref: refs.flash }),
					element("div", { className: "ust-flight-sparks" }, sparks),
					element("strong", { className: "ust-flight-stamp", ref: refs.stamp }, to)),
				element("div", { className: "ust-flight-caption" },
					element("span", null, phase === "failed" ? "升级未完成" : "RANK UP"),
					element("strong", null, card.label + "  " + from + " → " + to)));
		}
		function ModelFamilyMapping({ value, onChange, disabled, lock, onBusy }) {
			const [query, setQuery] = react.useState("");
			const [showAll, setShowAll] = react.useState(false);
			const [drafts, setDrafts] = react.useState(() => new Map());
			const [limit, setLimit] = react.useState(20);
			const [saving, setSaving] = react.useState(null);
			const [feedback, setFeedback] = react.useState(null);
			const request = react.useRef(null);
			react.useEffect(() => () => {
				if (request.current) { request.current.abort(); lock.current = false; }
			}, []);
			const mapping = value?.mapping;
			const models = mapping?.models || [];
			const families = mapping?.families || [];
			const unresolved = models.filter((row) => !row.automatic.known && !row.manual).length;
			const needle = query.trim().toLowerCase();
			const filtered = models.filter((row) => (showAll || row.manual || !row.automatic.known)
				&& (!needle || row.model.toLowerCase().includes(needle)));
			const pick = (model, family) => setDrafts((previous) => new Map(previous).set(model, family));
			const save = async (row, family) => {
				if (disabled || saving || lock.current) return;
				lock.current = true;
				const controller = new AbortController(); request.current = controller;
				setSaving(row.model); setFeedback(null); onBusy(true);
				try {
					const response = await fetch("/api/usage-stats/cards/model-family", {
						method: "POST", credentials: "same-origin", signal: controller.signal,
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ model: row.model, family, revision: Number(value.revision) || 0 }),
					});
					const json = await response.json();
					if (controller.signal.aborted) return;
					if (json.cards) onChange(json.cards);
					if (!response.ok || !json.ok) {
						const messages = {
							"stale-revision": "归属或卡级已更新，请检查后重试。",
							"unknown-model": "未找到这个模型，请刷新后重试。",
							"unknown-family": "请选择列表中的厂商。",
							"invalid-model": "模型名称过长或无效，无法保存归属。",
							"snapshot-pending": "统计仍在加载，请稍后重试。",
						};
						setFeedback({ failed: true, text: messages[json.error] || "模型归属保存失败，请重试。" });
						return;
					}
					setDrafts((previous) => { const next = new Map(previous); next.delete(row.model); return next; });
					const label = families.find((option) => option.key === family)?.label || family;
					setFeedback({ text: family === null ? "已移除 " + row.model + " 的手动归属" : row.model + " 已归入 " + label });
				} catch (error) {
					if (!controller.signal.aborted) setFeedback({ failed: true, text: "模型归属保存失败，请重试。" });
				} finally {
					lock.current = false;
					if (!controller.signal.aborted) { request.current = null; setSaving(null); onBusy(false); }
				}
			};
			return element("details", { className: "ust-model-mapping" },
				element("summary", null, "模型归属", element("span", null, unresolved ? unresolved + " 个待归属" : "逐项指定厂商")),
				!mapping ? element("p", { className: "ust-mapping-note" }, "请重启 DSH 宿主以加载模型归属功能。") :
				element("div", { className: "ust-mapping-body" },
					element("p", { className: "ust-mapping-note" }, "匿名模型不自动推断。请选择厂商后保存；只影响当前完整模型名的卡册归属，其他相似名称仍需单独指定。"),
					element("div", { className: "ust-mapping-toolbar" },
						element("label", { className: "ust-mapping-search" }, element("span", null, "搜索模型名称"),
							element("input", { type: "search", className: "ust-search", "aria-label": "搜索模型名称", value: query,
								onChange: (event) => { setQuery(event.target.value); setLimit(20); } })),
						element("button", { type: "button", className: "ust-btn ust-btn--ghost", "aria-pressed": showAll,
							onClick: () => { setShowAll(!showAll); setLimit(20); } }, showAll ? "待归属与已指定" : "全部模型")),
					feedback ? element("p", { className: "ust-mapping-feedback" + (feedback.failed ? " is-error" : ""),
						role: feedback.failed ? "alert" : "status", "aria-live": "polite" }, feedback.text) : null,
					!filtered.length ? element("p", { className: "ust-mapping-note" }, needle ? "没有匹配的模型名称。" :
						"没有待归属或已手动指定的模型。可切换到全部模型纠正自动归属。") :
					element("div", { className: "ust-mapping-list" }, filtered.slice(0, limit).map((row) => {
						const selected = drafts.has(row.model) ? drafts.get(row.model) : row.manual ? row.family.key : "";
						const blocked = disabled || !!saving;
						return element("div", { key: row.model, className: "ust-mapping-row", "aria-label": row.model + " 模型归属" },
							element("div", { className: "ust-mapping-identity" }, element("strong", null, row.model),
								element("span", null, row.manual ? "手动归属 · " + row.family.label : row.automatic.known ? "自动识别 · " + row.automatic.label : "未指定厂商 · 独立累计"),
								element("span", null, fmtTokens(row.total) + " Token")),
							element("label", { className: "ust-mapping-target" }, element("span", null, "目标厂商"),
								element("select", { value: selected, disabled: blocked, "aria-label": "为 " + row.model + " 选择厂商",
									onChange: (event) => pick(row.model, event.target.value) },
									element("option", { value: "" }, "请选择厂商"),
									families.map((option) => element("option", { key: option.key, value: option.key }, option.label)))),
							element("div", { className: "ust-mapping-actions" },
								element("button", { type: "button", className: "ust-btn", "aria-label": "保存 " + row.model + " 的归属",
									disabled: blocked || !selected || selected === (row.manual ? row.family.key : "") || row.model.length > 512,
									onClick: () => { if (selected) save(row, selected); } }, saving === row.model ? "保存中…" : "保存归属"),
								row.manual ? element("button", { type: "button", className: "ust-btn ust-btn--ghost", disabled: blocked,
									"aria-label": "移除 " + row.model + " 的手动归属", onClick: () => save(row, null) }, "移除手动归属") : null));
					})),
					filtered.length > limit ? element("button", { type: "button", className: "ust-btn", onClick: () => setLimit(limit + 20) }, "显示更多模型") : null,
					element("p", { className: "ust-mapping-note" }, "归属保存在当前 profile。修改或移除后按当前选择重算历史用量；已获得的厂商卡级不会随模型搬到其他家族。")));
		}
		const ALBUM_SORT_KEY = "zcode-usage-stats:album-sort:v1";
		const ALBUM_SORT_OPTIONS = [
			{ id: "usage", label: "用量" },
			{ id: "tier",  label: "等级" },
			{ id: "name",  label: "名称" },
		];
		function sortCards(cards, sortBy) {
			const TIER_ORDER = { UR: 0, SSR: 1, SR: 2, R: 3, N: 4 };
			const arr = cards.slice();
			if (sortBy === "usage") arr.sort((a, b) => (b.total || 0) - (a.total || 0));
			else if (sortBy === "tier") arr.sort((a, b) => (TIER_ORDER[a.tier] ?? 9) - (TIER_ORDER[b.tier] ?? 9) || (b.total || 0) - (a.total || 0));
			else arr.sort((a, b) => (a.label || "").localeCompare(b.label || "", "zh-CN"));
			return arr;
		}
		function CardAlbum({ value, onChange }) {
			const [flight, setFlight] = react.useState(null);
			const [viewing, setViewing] = react.useState(null);
			const [busy, setBusy] = react.useState(null);
			const [message, setMessage] = react.useState("");
			const [failed, setFailed] = react.useState(false);
			const [sortBy, setSortBy] = react.useState(() => {
				try { const v = localStorage.getItem(ALBUM_SORT_KEY); return ALBUM_SORT_OPTIONS.some((o) => o.id === v) ? v : "usage"; } catch { return "usage"; }
			});
			const lock = react.useRef(false);
			const request = react.useRef(null);
			const flightDone = react.useRef(() => {});
			react.useEffect(() => () => request.current?.abort(), []);
			const changeSort = (id) => {
				setSortBy(id);
				try { localStorage.setItem(ALBUM_SORT_KEY, id); } catch {}
			};
			const save = async (card, controller) => {
				try {
					const response = await fetch("/api/usage-stats/cards/upgrade", {
						method: "POST", credentials: "same-origin", signal: controller.signal,
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ family: card.key, tier: card.next.tier }),
					});
					const json = await response.json();
					if (json.cards) onChange(json.cards);
					if (!response.ok || !json.ok) return { ok: false, message: json.error === "not-eligible" ? "尚未达到升级条件" : json.error === "artwork-not-ready" ? "卡面尚未制作，暂不可升级" : "升级未完成，请刷新后重试" };
					return { ok: true, message: card.label + " 已升级至 " + card.next.tier };
				} catch (error) {
					return error.name === "AbortError" ? { aborted: true } : { ok: false, message: "升级未完成，请刷新后重试" };
				}
			};
			const upgrade = (card, button) => {
				if (lock.current || card.artwork !== true || !card.next?.ready) return;
				lock.current = true;
				setBusy(card.key); setMessage(""); setFailed(false);
				const controller = new AbortController(); request.current = controller;
				const result = save(card, controller);
				const finish = (outcome) => {
					lock.current = false;
					if (outcome.aborted) return;
					setFlight(null); setBusy(null);
					setMessage(outcome.message); setFailed(!outcome.ok);
				};
				flightDone.current = finish;
				const source = flightAllowed() && button && typeof button.closest === "function" ? button.closest(".ust-album-item")?.querySelector(".ust-card-display") : null;
				if (source && typeof source.animate === "function") {
					setFlight({ id: Date.now(), card, from: card.tier, to: card.next.tier, rect: source.getBoundingClientRect(), source, serial: cards.indexOf(card) + 1, result });
					result.then((outcome) => { if (outcome.aborted) lock.current = false; });
				} else result.then(finish);
			};
			// 重播：不发请求、不改等级，只把卡从查看器里取出来演一遍再放回
			const replay = (card, from, to, host) => {
				const source = host && host.classList && host.classList.contains("ust-card-display") ? host : host && host.querySelector ? host.querySelector(".ust-card-display") : null;
				if (!source || typeof source.animate !== "function" || flight || !flightAllowed()) return;
				setFlight({ id: Date.now(), card, from, to, rect: source.getBoundingClientRect(), source, serial: cards.indexOf(card) + 1, result: Promise.resolve({ ok: true }), replay: true });
			};
			const openViewer = (card, tier) => { setViewing({ card, tier }); };
			const shiftViewer = (delta) => setViewing((v) => {
				if (!v) return v;
				const max = CARD_TIERS.indexOf(v.card.tier), next = Math.max(0, Math.min(max, CARD_TIERS.indexOf(v.tier) + delta));
				return { ...v, tier: CARD_TIERS[next] };
			});
			const cards = value?.cards || [];
			const readyCount = cards.filter((card) => card.artwork === true && card.next?.ready).length;
			const sortedCards = sortCards(cards, sortBy);
			return element("section", { className: "ust-album", id: "ust-album", role: "tabpanel", "aria-labelledby": "ust-tab-album" },
				element("div", { className: "ust-album-toolbar" },
					element("span", { className: "ust-album-counts" }, cards.length + " 个模型家族",
						readyCount > 0 ? element("span", { className: "ust-album-ready" }, readyCount + " 张可升级") : null),
					element("div", { className: "ust-tabs ust-album-sort", role: "group", "aria-label": "卡片排序" },
						ALBUM_SORT_OPTIONS.map((opt) => element("button", {
							key: opt.id, type: "button",
							className: "ust-tab" + (sortBy === opt.id ? " active" : ""),
							"aria-pressed": sortBy === opt.id,
							onClick: () => changeSort(opt.id),
						}, opt.label)))),
				!value ? element("div", { className: "ust-warn" }, "卡册接口尚未加载。若刚更新插件，请重启 DSH 宿主。") : null,
				value?.error ? element("div", { className: "ust-warn", role: "alert" }, value.error) : null,
				element("div", { className: "ust-album-message" + (message ? " is-visible" : "") + (failed ? " is-error" : ""), role: failed ? "alert" : "status", "aria-live": "polite" }, message),
				value && !cards.length ? element("div", { className: "ust-album-empty" },
					element(IconAlbum), element("h3", null, "你的收藏，从第一次使用开始"),
					element("p", null, "开始使用模型后，第一张 N 卡就会出现在这里。")) : null,
				element("div", { className: "ust-album-grid" }, sortedCards.map((card) => {
					const tierIndex = CARD_TIERS.indexOf(card.tier);
					const tierTrack = element("ol", { className: "ust-tier-track", "aria-label": "等级历程" }, CARD_TIERS.map((tier, i) => element("li", {
						key: tier, className: i < tierIndex ? "is-earned" : i === tierIndex ? "is-current" : "",
						"aria-current": i === tierIndex ? "step" : undefined,
					}, i <= tierIndex
						? element("button", { type: "button", className: "ust-tier-link", onClick: () => openViewer(card, tier), "aria-label": "查看 " + card.label + " 的 " + tier + " 卡面" }, tier)
						: element("span", null, tier))));
					const canUpgrade = card.artwork === true && card.next?.ready;
					return element("article", { className: "ust-album-item" + (canUpgrade ? " is-ready" : "") + (flight && !flight.replay && flight.card.key === card.key ? " is-flying" : ""), key: card.key, "aria-label": card.label + " 收藏卡" },
						element("div", { className: "ust-card-display" },
							element(CardVisual, { card, tier: card.tier, serial: cards.indexOf(card) + 1 })),
						element("div", { className: "ust-card-info" },
							element("div", { className: "ust-card-caption" },
								element("div", { className: "ust-card-identity" }, element("h3", null, card.label),
									element("button", { type: "button", className: "ust-card-tier", title: "查看历史等级卡面", "aria-label": "查看 " + card.label + " 历史卡面，当前 " + card.tier, onClick: () => openViewer(card, card.tier) }, card.tier)),
								element("span", { className: "ust-card-usage", title: "累计 Token 用量" }, fmtTokens(card.total), element("small", null, " Token"))),
							card.next ? element("div", { className: "ust-card-progress" },
								element("div", { className: "ust-card-action-row" },
									element("span", { className: "ust-card-readiness" }, card.artwork !== true ? "卡面待制作" : card.next.ready ? "已达成升级条件" : "下一等级 " + card.next.tier),
									element("button", { type: "button", className: "ust-btn" + (canUpgrade ? " ust-btn--primary" : ""),
										disabled: !!busy || !canUpgrade || !!value.error, onClick: (e) => upgrade(card, e.currentTarget) },
										busy === card.key ? "保存中…" : card.artwork !== true ? "暂不可升级" : card.next.ready ? "升级至 " + card.next.tier : "尚未达标",
										canUpgrade && busy !== card.key ? element(IconArrowUpRight) : null)),
								element("details", { className: "ust-card-growth" },
									element("summary", null, "成长进度", element("span", null, card.activeDays + " / " + card.next.days + " 活跃日")),
									tierTrack,
									element("label", null,
										element("span", { className: "ust-progress-caption" }, element("span", null, "活跃天数"), element("span", null, element("strong", null, card.activeDays), " / " + card.next.days + " 天")),
										element("progress", { max: card.next.days, value: Math.min(card.activeDays, card.next.days), "aria-label": "活跃天数" })),
									element("label", null,
										element("span", { className: "ust-progress-caption" }, element("span", null, "等效天数"), element("span", null, element("strong", null, card.equivDays.toFixed(1)), " / " + card.next.equiv + " 天")),
										element("progress", { max: card.next.equiv, value: Math.min(card.equivDays, card.next.equiv), "aria-label": "等效天数" }))))
								: element("div", { className: "ust-card-max" }, element(IconShield), element("strong", null, "UR · 已达到最高等级"))));
				})),
				element(ModelFamilyMapping, { value, onChange, disabled: !!busy || !!flight || !!value?.error, lock,
					onBusy: (saving) => setBusy(saving ? "mapping" : null) }),
				element("details", { className: "ust-album-rules" }, element("summary", null, "收藏说明", element("span", null, "规则与许可")),
					element("div", { className: "ust-rules-body" },
						element("p", null, "个人日用量基准：" + fmtTokens(value?.base || 0) + " Token。卡册按全部历史积累，不受统计日期筛选影响。"),
						element("p", null, "每个模型家族从 N 开始。活跃天数与等效天数同时达标，且已有正式卡面的家族才可手动升一级；已获得的等级不会回退。"),
						element("p", null, "基准 B 为全部有用量日子的单日总量中位数。家族某日用量达到 B 的 1% 才记一个活跃日；等效天数 = 家族累计用量 ÷ B。"),
						element("div", { className: "ust-rule-tiers" }, [["R", "7", "5"], ["SR", "15", "15"], ["SSR", "40", "50"], ["UR", "90", "150"]].map(([tier, active, equiv]) => element("div", { key: tier },
							element("strong", null, tier), element("span", null, active + " 活跃日"), element("span", null, equiv + " 等效日")))),
						element("p", null, "两项条件同时满足后，每次手动升一级。未完成正式卡面的家族继续积累用量，但暂不可升级；卡面完成后可按已有历史用量逐级升级。等级保存在当前 profile 的插件状态文件中；状态文件丢失会回到 N。"),
						element("p", null,
							element("a", { href: "/api/usage-stats/card-assets/SOURCE.md", target: "_blank", rel: "noopener" }, "DeepSeek 素材与许可", element(IconArrowUpRight)),
							" · ",
							element("a", { href: "/api/usage-stats/card-assets/SOURCE.claude.md", target: "_blank", rel: "noopener" }, "Claude 素材与许可", element(IconArrowUpRight)),
							" · ",
							element("a", { href: "/api/usage-stats/card-assets/SOURCE.gpt.md", target: "_blank", rel: "noopener" }, "GPT 素材与许可", element(IconArrowUpRight))),
						element("p", null, "GPT 角色由 ZipZipPipe 创作；原图来源、改图说明与作者声明记录见「GPT 素材与许可」。"))),
				viewing ? element(TierViewer, {
					key: viewing.card.key,
					card: viewing.card, tier: viewing.tier, serial: cards.indexOf(viewing.card) + 1, flying: !!flight,
					onTier: shiftViewer, onReplay: replay, onClose: () => setViewing(null),
				}) : null,
				flight ? element(UpgradeFlight, { key: flight.id, flight, onDone: (outcome) => (flight.replay ? setFlight(null) : flightDone.current(outcome)) }) : null);
		}

		const INSIGHTS = "/api/usage-stats/insights";

		// 分布和榜单可同时读取同一代快照。各自保留最后一次成功结果，返回上一级时可以复用。
		function useSnapshotRows(url, field, generation, refreshSeq, recover, offset = 0) {
			const [result, setResult] = react.useState(null);
			const [retry, setRetry] = react.useState(0);
			const cached = react.useRef(null);
			const recoveryAttempt = react.useRef(null);
			const scope = JSON.stringify([url, refreshSeq, retry]);
			const paged = field === "sessions";

			react.useEffect(() => {
				// 离开这一层后再回来是新查询；它可以加入页面上仍在进行的快照恢复。
				if (!url || !generation) { recoveryAttempt.current = null; return; }
				if (recoveryAttempt.current?.scope !== scope) recoveryAttempt.current = null;
				const previous = cached.current;
				const sameList = previous?.scope === scope && previous.generation === generation;
				if (sameList && previous.offset === offset) {
					setResult(previous);
					return;
				}
				const controller = new AbortController();
				const { signal } = controller;
				const append = paged && offset > 0 && sameList;
				const pending = { ...(append ? previous : emptySessions()), scope, generation, error: null, loading: !append, loadingMore: !!append };
				setResult(pending);
				const pageUrl = url + "&generation=" + encodeURIComponent(generation) + (paged ? "&offset=" + offset : "");
				const fetchPage = () => fetch(pageUrl, { credentials: "same-origin", signal });
				(async () => {
					let res = await fetchPage();
					if (signal.aborted) return;
					if (res.status === 409 && !recoveryAttempt.current) {
						recoveryAttempt.current = { scope };
						const next = await recover(generation);
						if (signal.aborted) return;
						if (!next) throw new Error("数据已过期，请重试");
						// 换代会重跑所有可见查询，并从第一页开始。相同代次只原地重试一次。
						if (next !== generation) return;
						res = await fetchPage();
					}
					if (res.status === 409) throw new Error("数据正在更新，请稍后重试");
					if (res.status === 404 && url.startsWith(INSIGHTS + "?")) throw new Error("请重启 DSH 宿主以加载新的用量接口，然后重试");
					if (!res.ok) throw new Error("HTTP " + res.status);
					const json = await res.json();
					if (signal.aborted) return;
					if (!json?.ok || json.generation !== generation || !Array.isArray(json[field])) throw new Error("快照响应异常，请重试");
					const rows = paged ? applySessionTitles(json.sessions, json.titles) : json[field];
					const complete = { ...emptySessions(), scope, generation, offset,
						rows: append ? mergeSessionRows(previous.rows, rows) : rows, nextOffset: json.nextOffset ?? null };
					cached.current = complete;
					recoveryAttempt.current = null;
					setResult(complete);
				})().catch((err) => {
					if (signal.aborted) return;
					recoveryAttempt.current = null;
					setResult({ ...pending, loading: false, loadingMore: false, error: String(err.message || err) });
				});
				return () => controller.abort();
			}, [url, field, generation, scope, paged, offset, recover]);

			const visible = result?.scope === scope && result.generation === generation ? result : {
				...emptySessions(), loading: !!url && !!generation, error: url && !generation ? "数据快照不可用，请刷新后重试" : null,
			};
			return [visible, () => setRetry((n) => n + 1)];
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
			const [dimension, setDimension] = react.useState("model");
			const [detail, setDetail] = react.useState(emptyDrill);
			const [refreshSeq, setRefreshSeq] = react.useState(0);
			const recoveryRef = react.useRef(null);
			const publishedGenerationRef = react.useRef(null);
			const summaryRequestSeqRef = react.useRef(0);
			const publishedRequestSeqRef = react.useRef(0);
			const forcedLoadSeqRef = react.useRef(0);
			const activeForcedLoadRef = react.useRef(null);
			const viewAbortRef = react.useRef(null);
			// 实测整页宽度：模型用量在中宽屏采用环图 + 完整名称列表；趋势始终独占一行。
			const [pageRef, pageW] = useMeasure();
			const version = useVersionInfo();
			const [pageTab, setPageTab] = react.useState("stats");

			const resetPaging = react.useCallback(() => {
				setDetail((d) => d.offset || d.expandedSessionId !== null ? { ...d, offset: 0, expandedSessionId: null } : d);
			}, []);

			// 返回解析后的 JSON：detail 命中 409 时要读重载 summary 的新 generation
			const load = react.useCallback(async (force, signal) => {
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
						const latest = requestSeq > publishedRequestSeqRef.current;
						// SWR：refreshing 也先发布手里的旧快照；气泡负责说明数据尚未更新。
						// 后发出的 summary 已发布时，迟到的旧响应只能结束自己的轮询，不能覆盖数据。
						if (latest && json.pending !== true) {
							publishedRequestSeqRef.current = requestSeq;
							const generation = typeof json.generation === "string" ? json.generation : "";
							if (publishedGenerationRef.current !== generation) resetPaging();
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
					if (requestSeq < publishedRequestSeqRef.current) json = null;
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
			}, [resetPaging]);

			react.useEffect(() => {
				const controller = new AbortController();
				viewAbortRef.current = controller.signal;
				load(true, controller.signal);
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

			// 两个可见面板同时遇到 409 时，合用一次 summary 读取。它属于页面，即使用户已经返回也能发布新快照。
			const recover = react.useCallback((staleGeneration) => {
				if (publishedGenerationRef.current !== staleGeneration) return Promise.resolve(publishedGenerationRef.current);
				if (!recoveryRef.current) {
					recoveryRef.current = load(false, viewAbortRef.current)
						.then((fresh) => fresh?.generation || (publishedGenerationRef.current !== staleGeneration ? publishedGenerationRef.current : null))
						.finally(() => { recoveryRef.current = null; });
				}
				return recoveryRef.current;
			}, [load]);
			const generation = data?.generation || "";
			const windowUrl = (path, filters) => pageTab === "stats" && hasData && fromKey && toKey
				? path + "?" + new URLSearchParams({ from: fromKey, to: toKey, ...filters }).toString() : null;
			const distributionUrl = dimension === "project" ? windowUrl(INSIGHTS, { view: "projects" }) : null;
			const [projectDistribution, retryDistribution] = useSnapshotRows(distributionUrl, "projects", generation, refreshSeq, recover);
			let groupsUrl = null, sessionsUrl = null;
			switch (detail.level) {
				case "projects": groupsUrl = windowUrl(DETAIL_PROJECTS, { model: detail.model, q: detail.projectQuery }); break;
				case "models": groupsUrl = windowUrl(INSIGHTS, { view: "models", project: detail.projectKey, q: detail.projectQuery }); break;
				case "sessions": sessionsUrl = windowUrl(DETAIL_SESSIONS, { model: detail.model, project: detail.projectKey, q: detail.sessionQuery }); break;
				case "ranking": sessionsUrl = windowUrl(INSIGHTS, { view: "sessions", q: detail.sessionQuery }); break;
			}
			const [groups, retryGroups] = useSnapshotRows(groupsUrl, detail.level === "models" ? "models" : "projects", generation, refreshSeq, recover);
			const [sessions, retrySessions] = useSnapshotRows(sessionsUrl, "sessions", generation, refreshSeq, recover, detail.offset);

			const clearSelection = () => setDetail(emptyDrill());
			const changeRange = (next) => {
				const value = validateRange(next);
				if (!value) return;
				storeRange(value);
				setRange(value);
				setShowCustom(false);
				clearSelection();
			};
			const changeDimension = (next) => {
				if (dimension === next) return;
				setDimension(next);
				clearSelection();
			};
			const selectModel = (model) => setDetail((d) => d.model === model ? emptyDrill() : { ...emptyDrill(), level: "projects", model });
			const projectFields = (row) => ({ projectKey: row.key, projectLabel: row.label, projectCwd: row.cwd, legacyProject: !!row.legacy });
			const selectProject = (row) => setDetail((d) => d.projectKey === row.key ? emptyDrill() : { ...emptyDrill(), level: "models", ...projectFields(row) });
			const openSessions = (selection) => setDetail((d) => ({ ...d, ...selection, level: "sessions", sessionQuery: "", offset: 0, expandedSessionId: null }));
			const backDetail = () => {
				if (detail.level !== "sessions") return clearSelection();
				setDetail((d) => ({ ...emptyDrill(), projectQuery: d.projectQuery, ...(dimension === "model"
					? { level: "projects", model: d.model }
					: { level: "models", projectKey: d.projectKey, projectLabel: d.projectLabel, projectCwd: d.projectCwd, legacyProject: d.legacyProject }) }));
			};
			const changeProjectQuery = (value) => setDetail((d) => ({ ...d, projectQuery: value }));
			const changeSessionQuery = (value) => setDetail((d) => ({ ...d, sessionQuery: value, offset: 0, expandedSessionId: null }));
			const toggleSession = (sessionKey) => setDetail((d) => ({ ...d, expandedSessionId: d.expandedSessionId === sessionKey ? null : sessionKey }));
			const loadMoreSessions = () => {
				const next = sessions.nextOffset;
				if (next === null || next === undefined) return;
				setDetail((d) => ({ ...d, offset: next }));
			};
			const retryDetail = () => {
				resetPaging();
				if (detail.level === "sessions" || detail.level === "ranking") retrySessions();
				else retryGroups();
			};
			// 手动刷新即使仍发布同一代次，也重取当前明细；真正换代时由 load 同步作废缓存。
			const refreshAll = () => {
				const before = publishedGenerationRef.current;
				load(true, viewAbortRef.current).then((json) => {
					if (!json) return;
					const after = typeof json.generation === "string" ? json.generation : "";
					if (before === after) { resetPaging(); setRefreshSeq((n) => n + 1); }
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
			const rangeControls = element("div", { className: "ust-rangebox" },
				element("div", { className: "ust-tabs ust-range-tabs", role: "group", "aria-label": "统计日期范围" },
					RANGES.map((r) => element("button", {
						key: r.id, type: "button", "aria-pressed": range.id === r.id,
						className: "ust-tab" + (range.id === r.id ? " active" : ""),
						onClick: () => changeRange({ id: r.id }),
					}, r.label)),
					element("button", {
						type: "button", "aria-pressed": range.id === "custom", "aria-expanded": showCustom,
						className: "ust-tab" + (range.id === "custom" ? " active" : ""),
						onClick: () => setShowCustom((v) => !v),
					}, "自定义")),
				showCustom ? element("div", { className: "ust-custom", onKeyDown: (e) => { if (e.key === "Escape") setShowCustom(false); } },
					element("div", { className: "ust-custom-row" },
						element("input", { className: "ust-date", type: "date", value: from, max: to || undefined, "aria-label": "开始日期", onChange: (e) => setFrom(e.target.value) }),
						element("span", { className: "ust-custom-sep" }, "至"),
						element("input", { className: "ust-date", type: "date", value: to, min: from || undefined, "aria-label": "结束日期", onChange: (e) => setTo(e.target.value) })),
					invalidDate ? element("div", { className: "ust-warn" }, "请输入有效日期") : null,
					reversed ? element("div", { className: "ust-warn" }, "结束日期不能早于开始日期") : null,
					element("div", { className: "ust-custom-actions" },
						element("button", { type: "button", className: "ust-btn ust-btn--ghost", onClick: () => { setShowCustom(false); setFrom(""); setTo(""); } }, "取消"),
						element("button", { type: "button", className: "ust-btn ust-btn--primary", disabled: !(from && to) || invalid,
							onClick: () => changeRange({ id: "custom", from, to }) }, "应用"))) : null);
			const pageTabs = [["stats", "统计", IconStats], ["album", "卡册", IconAlbum]];
			// 两个视图共用一个滚动容器：切换时回到顶部，卡册首屏总能看到第一排卡面。
			const switchPageTab = (next) => {
				if (next === pageTab) return;
				if (pageRef.current) pageRef.current.scrollTop = 0;
				setPageTab(next);
			};
			const onPageTabKeyDown = (e) => {
				if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
				e.preventDefault();
				const next = e.key === "Home" ? "stats" : e.key === "End" ? "album" : pageTab === "stats" ? "album" : "stats";
				switchPageTab(next);
				requestAnimationFrame(() => document.getElementById("ust-tab-" + next)?.focus());
			};
			return element("div", { className: "ust-root ust-page", ref: pageRef },
				loading && data ? element(RefreshBubble) : null,
				element("header", { className: "ust-header" },
					element("div", { className: "ust-brand" },
						element("span", { className: "ust-brand-mark", "aria-hidden": "true" }, element(pageTab === "album" ? IconAlbum : IconStats)),
						element("h1", { className: "ust-page-title" }, pageTab === "album" ? "模型卡册" : "使用统计")),
					element("div", { className: "ust-tabs ust-page-tabs", role: "tablist", "aria-label": "使用统计视图", onKeyDown: onPageTabKeyDown },
						pageTabs.map(([id, label, Icon]) => element("button", {
							key: id, id: "ust-tab-" + id, type: "button", role: "tab", "aria-selected": pageTab === id,
							"aria-controls": "ust-" + id, tabIndex: pageTab === id ? 0 : -1,
							className: "ust-tab" + (pageTab === id ? " active" : ""), onClick: () => switchPageTab(id),
						}, element(Icon), label)))),
				pageTab === "album" ? element(CardAlbum, { value: data.cards, onChange: (cards) => setData((previous) =>
					previous?.cards && (Number(previous.cards.revision) || 0) > (Number(cards?.revision) || 0)
						? previous : { ...previous, cards }) }) : null,
				pageTab === "stats" ? element("div", { className: "ust-stats-content", id: "ust-stats", role: "tabpanel", "aria-labelledby": "ust-tab-stats" },
					element(SummaryMetrics, { summary: data.summary }),
					element("div", { className: "ust-analysis-head" },
						element("div", null, element("h2", { className: "ust-h2" }, "用量分析"),
							element("div", { className: "ust-sub" }, fromKey && toKey ? fromKey === toKey ? fmtDayLabel(fromKey) : fromKey + " — " + toKey : "选择日期，查看你的使用轨迹")),
						rangeControls),
					element("div", { className: "ust-metrics ust-window" },
						element(Metric, { icon: element(IconToken), label: "窗口 Token", value: fmtTokens(stats.total), sub: wnd.label }),
						element(Metric, { icon: element(IconCalendar), label: "活跃天数", value: String(stats.activeDays) + " 天", sub: "有用量的天" }),
						element(Metric, { icon: element(IconTrend), label: "日均", value: fmtTokens(avgPerActive), sub: "按活跃天平均" }),
						element(Metric, { icon: element(IconChat), label: "会话累计", value: fmtFull((data && data.sessionCount) || 0), sub: "全部历史" }),
						element(Metric, { icon: element(IconMail), label: "消息累计", value: fmtFull((data && data.messageCount) || 0), sub: "全部历史" }),
						element(Metric, { icon: element(IconBolt), label: "最常用模型", value: topName, sub: topSub, text: true })),
					wnd.dateKeys.length === 0 ? element("div", { className: "ust-warn" }, "当前时间范围没有数据") : null,
					data.warnings && data.warnings.length > 0 ? element("div", { className: "ust-warn" }, data.warnings.join("；")) : null,
					element("div", { className: "ust-analysis-grid" },
						hasData && dateKeys.length > 0 ? element(Trend, { days, window: wnd }) : null,
						element(Donut, { days, window: wnd, wide: (pageW || 0) >= 620, dimension, onDimension: changeDimension,
							projectDistribution, onRetryProjects: retryDistribution, onSelectModel: selectModel, onSelectProject: selectProject,
							selectedModel: detail.model, selectedProjectKey: detail.projectKey })),
					element(Drilldown, {
						level: detail.level, dimension, model: detail.model,
						projectLabel: detail.projectLabel, projectCwd: detail.projectCwd, legacyProject: detail.legacyProject,
						projectQuery: detail.projectQuery, sessionQuery: detail.sessionQuery, expandedSessionId: detail.expandedSessionId,
						projects: groups, sessions, onBack: backDetail, onClear: clearSelection,
						onProjectQuery: changeProjectQuery, onSessionQuery: changeSessionQuery,
						onOpenProject: (row) => openSessions(projectFields(row)), onOpenModel: (row) => openSessions({ model: row.key }),
						onToggleSession: toggleSession, onRetry: retryDetail, onLoadMore: loadMoreSessions,
					}),
					hasData ? element(Heatmap, { days, window: wnd }) : element("div", { className: "ust-stats-empty" },
						element(IconStats), element("h2", { className: "ust-h2" }, "还没有使用记录"),
						element("p", null, "在 DSH 中开始一次会话，再刷新这里。你的模型用量与使用轨迹将自动汇总。")))
					: null,
				version && version.updateAvailable && version.latest ? element(UpdateBar, { info: version }) : null,
				element("footer", { className: "ust-footer" },
					element("div", { className: "ust-meta" },
						element("span", { className: "ust-sync-dot" + (loading ? " is-loading" : ""), "aria-hidden": "true" }),
						loading ? "正在重新扫描全部会话…" : (data.generatedAt ? "数据更新于 " + fmtClock(data.generatedAt) : "本地会话统计"),
						version && version.current ? element("span", { className: "ust-ver", title: "当前版本 zcode-usage-stats v" + version.current }, "v" + version.current) : null),
					element("button", { type: "button", className: "ust-btn ust-btn--ghost", disabled: loading, onClick: refreshAll, title: "重新扫描本机全部会话记录" },
						element("span", { className: "ust-btn-ico" + (loading ? " is-spin" : "") }, element(IconRefresh)), loading ? "刷新中" : "刷新")));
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
