"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHarness } = require("./client-harness.cjs");
const { contentWidth } = require("./layout.cjs");

// Test the real client helper without exporting it from the production IIFE.
// Start at its declaration and scan balanced braces so nested blocks are safe.
const source = fs.readFileSync(path.join(__dirname, "..", "build", "body.js"), "utf8");
const declaration = /\bfunction\s+fmtTokens\s*\([^)]*\)\s*\{/.exec(source);
assert.ok(declaration, "build/body.js defines fmtTokens");
let depth = 1;
let cursor = declaration.index + declaration[0].length;
while (depth > 0) {
	assert.ok(cursor < source.length, "fmtTokens declaration is complete");
	const char = source[cursor++];
	if (char === "{") depth++;
	else if (char === "}") depth--;
}
const helper = source.slice(declaration.index, cursor);
const fmtTokens = vm.runInNewContext("(" + helper + ")");

const cases = [
	// Approved spec table.
	[0, "0"],
	[0.4, "<1"],
	[999, "999"],
	[1234, "1,234"],
	[9999, "9,999"],
	[10000, "1万"],
	[12345, "1.23万"],
	[99999999, "1亿"],
	[100000000, "1亿"],
	[22341000000, "223.41亿"],
	[223410000000, "2234.1亿"],
	[1000000000000, "1万亿"],

	// Exact brief additions: precision, zero trimming, promotion, and invalid values.
	[12340, "1.23万"],
	[100000, "10万"],
	[100001, "10万"],
	[123400000, "1.23亿"],
	[999999999999, "1万亿"],
	[-1, "0"],
	[NaN, "0"],
	[Infinity, "0"],
	[-Infinity, "0"],
	[undefined, "0"],
	["bad", "0"],

	// Additional rounding boundaries.
	[0.99, "<1"],
	[1, "1"],
	[1.5, "2"],
	[1234.5, "1,235"],
	[9999.5, "1万"],
	[99994999, "9999.5万"],
	[99999950, "1亿"],
	[120000000, "1.2亿"],
	[1000000000, "10亿"],
	[999999999995, "1万亿"],
	[1200000000000, "1.2万亿"],
];

for (const [input, expected] of cases) {
	assert.equal(fmtTokens(input), expected, `fmtTokens(${String(input)})`);
}

console.log(`ok  fmtTokens boundary cases — ${cases.length} passed`);

// Source audit: token quantities must not fall back to the old compact formatter
// or the full-count formatter. Read balanced call arguments so nested count
// expressions are checked as complete expressions rather than partial strings.
function callArguments(name) {
	const calls = [];
	const pattern = new RegExp("\\b" + name + "\\s*\\(", "g");
	let match;
	while ((match = pattern.exec(source))) {
		if (source.slice(Math.max(0, match.index - 9), match.index) === "function ") continue;
		let depth = 1;
		let cursor = pattern.lastIndex;
		const start = cursor;
		while (depth > 0 && cursor < source.length) {
			const char = source[cursor++];
			if (char === "(") depth++;
			else if (char === ")") depth--;
		}
		assert.equal(depth, 0, name + " call has balanced parentheses");
		calls.push(source.slice(start, cursor - 1).replace(/\s+/g, " ").trim());
		pattern.lastIndex = cursor;
	}
	return calls;
}

assert.equal(/\bfmtLarge\b/.test(source), false, "obsolete fmtLarge formatter and call sites are removed");
assert.deepEqual(callArguments("fmtFull").sort(), [
	"(data && data.sessionCount) || 0",
	"(data && data.messageCount) || 0",
	"row.sessionCount",
].sort(), "fmtFull is reserved for session/message counts, never token quantities");
console.log("ok  token display source audit — fmtLarge removed; fmtFull limited to counts");

// The compact peak can be much wider than the old raw-number label. Keep its
// anchored box inside even the smallest trend SVG at both layout branches.
// Tabbit measured 223.41亿 at 44.23px in the installed 11px font; 53px leaves
// a conservative cross-platform budget without requiring a browser in Node.
const peakAxis = /\belement\("text",\s*\{\s*key:\s*"t0",\s*className:\s*"ust-axis",\s*x:\s*([^,]+),\s*y:\s*([^,]+),\s*textAnchor:\s*"([^"]+)"\s*\},\s*fmtTokens\(peakTotal\)\)/.exec(source);
assert.ok(peakAxis, "trend peak axis uses the compact formatter");
const padding = /const PAD_L = narrow \? ([\d.]+) : ([\d.]+), PAD_R = narrow \? ([\d.]+) : ([\d.]+), PAD_T = ([\d.]+), PAD_B = ([\d.]+);/.exec(source);
assert.ok(padding, "trend layout exposes narrow/wide padding");
const estimatedPeakLabelWidth = 53;
for (const narrow of [false, true]) {
	const PAD_L = Number(narrow ? padding[1] : padding[2]);
	const PAD_R = Number(narrow ? padding[3] : padding[4]);
	const PAD_T = Number(padding[5]);
	const PAD_B = Number(padding[6]);
	const scope = { narrow, PAD_L, PAD_R, PAD_T, PAD_B, topY: PAD_T };
	const x = vm.runInNewContext("(" + peakAxis[1] + ")", scope);
	const y = vm.runInNewContext("(" + peakAxis[2] + ")", scope);
	const anchor = peakAxis[3];
	const left = anchor === "end" ? x - estimatedPeakLabelWidth : x;
	const right = anchor === "end" ? x : x + estimatedPeakLabelWidth;
	const minSvgWidth = PAD_L + 80 + PAD_R; // plotW has an 80px floor
	const minSvgHeight = PAD_T + 80 + PAD_B;
	assert.ok(left >= 0 && right <= minSvgWidth && y >= 0 && y <= minSvgHeight,
		`compact peak axis fits ${narrow ? "narrow" : "wide"} SVG: ` +
		`x=[${left},${right}] within [0,${minSvgWidth}], y=${y} within [0,${minSvgHeight}]`);
}
console.log("ok  compact peak axis geometry — narrow and wide layouts fit");

// Dense layouts put interior peaks close to both SVG edges. The compact label
// can be as wide as 999.99万亿, so edge anchoring must account for the whole
// conservative label box rather than only the first/last point indices.
const TREND_CALLOUT_LABEL_WIDTH = 72;
const TREND_CALLOUT_INSET = 4;
const WIDEST_COMPACT_LABEL = "999.99万亿";

function localDateKey(date) {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function summaryWithDays(h, days) {
	const total = days.reduce((sum, day) => sum + day.total, 0);
	const body = h.summaryBody("gen-1");
	body.summary = { ...body.summary, totalTokens: total, peakDayTokens: Math.max(...days.map((day) => day.total)) };
	body.grandTotal = total;
	body.days = days;
	body.totals = [{ model: "model-a", color: "#1D5FD0", total, input: total, output: 0, cacheRead: 0, cacheWrite: 0 }];
	body.topModel = { name: "model-a", color: "#1D5FD0", tokens: total, percent: 100 };
	return body;
}

function denseTrendDays(kind, peakIndex) {
	const peak = 999_990_000_000_000; // 999.99万亿
	if (kind === "hour") {
		const date = localDateKey(new Date());
		const hours = Array.from({ length: 24 }, (_, hour) => {
			const total = hour === peakIndex ? peak : 1;
			return { hour, total, byModel: [{ model: "model-a", total }] };
		});
		const total = hours.reduce((sum, item) => sum + item.total, 0);
		return [{ date, total, turns: 1, hours, byModel: [{ model: "model-a", total }] }];
	}
	return Array.from({ length: 30 }, (_, index) => {
		const total = index === peakIndex ? peak : 1;
		return {
			date: `2026-11-${String(index + 1).padStart(2, "0")}`,
			total,
			turns: 1,
			byModel: [{ model: "model-a", total }],
		};
	});
}

async function trendCalloutFailure({ viewport, kind, peakIndex }) {
	const h = createHarness({ panelWidth: contentWidth(viewport) });
	try {
		const body = summaryWithDays(h, denseTrendDays(kind, peakIndex));
		h.setResponder((req) => req.path === "/api/usage-stats" ? { status: 200, body } : null);
		await h.mount();
		await h.click(kind === "hour" ? "今天" : "全部");

		const svg = h.find((node) => node.host === "svg" && node.props["aria-label"] === "用量趋势柱状图");
		assert.ok(svg, `${kind} @${viewport}: trend SVG exists`);
		const callout = h.find((node) => h.hasClass(node, "ust-callout") && h.textOf(node) === WIDEST_COMPACT_LABEL);
		assert.ok(callout, `${kind} @${viewport}: widest compact peak callout exists`);

		const x = Number(callout.props.x);
		const anchor = callout.props.textAnchor;
		const left = anchor === "end" ? x - TREND_CALLOUT_LABEL_WIDTH : anchor === "middle" ? x - TREND_CALLOUT_LABEL_WIDTH / 2 : x;
		const right = anchor === "end" ? x : anchor === "middle" ? x + TREND_CALLOUT_LABEL_WIDTH / 2 : x + TREND_CALLOUT_LABEL_WIDTH;
		const svgWidth = Number(svg.props.width);
		if (left < TREND_CALLOUT_INSET || right > svgWidth - TREND_CALLOUT_INSET) {
			return `${kind} @${viewport} peak ${peakIndex}: label x=[${left.toFixed(2)},${right.toFixed(2)}] outside safe SVG [${TREND_CALLOUT_INSET},${(svgWidth - TREND_CALLOUT_INSET).toFixed(2)}] (anchor=${anchor})`;
		}
		return null;
	} finally {
		h.unmount();
	}
}

(async () => {
	const failures = [];
	for (const viewport of [320, 390]) {
		for (const kind of ["hour", "day"]) {
			for (const peakIndex of [1, kind === "hour" ? 22 : 28]) {
				const failure = await trendCalloutFailure({ viewport, kind, peakIndex });
				if (failure) failures.push(failure);
			}
		}
	}
	assert.deepEqual(failures, [], "dense trend callouts keep the widest compact label inside both SVG edges");
	console.log("ok  compact trend callout geometry — 8 dense edge cases fit");

	assert.equal(fmtTokens(Symbol("tokens")), "0", "fmtTokens(Symbol) is invalid rather than throwing");
	assert.equal(fmtTokens({
		valueOf() { throw new Error("valueOf rejected"); },
		toString() { throw new Error("toString rejected"); },
	}), "0", "fmtTokens returns 0 when numeric coercion throws");
	console.log("ok  fmtTokens invalid coercion — Symbol and throwing object return 0");
})().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
