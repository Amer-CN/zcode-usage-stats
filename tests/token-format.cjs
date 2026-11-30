"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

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
