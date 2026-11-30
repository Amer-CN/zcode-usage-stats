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
