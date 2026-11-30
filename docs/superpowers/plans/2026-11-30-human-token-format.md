# Human-readable Token Formatting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every user-facing token quantity compact and immediately understandable using Chinese 万/亿/万亿 units.

**Architecture:** Add one pure `fmtTokens` helper in the client source, replace every token display call site with it, and keep exact raw values out of visible text, tooltips, titles and aria labels. Add boundary tests plus rendered-output/source-audit tests.

**Tech Stack:** Zero-build IIFE React client, Node test harness, Git Bash acceptance script.

**Spec:** [2026-11-30-human-token-format-design.md](../specs/2026-11-30-human-token-format-design.md)

## Global Constraints

- Do not edit `lib/client.js` directly; assemble from `build/body.js` + `build/panel.css`.
- Do not change token accounting, API payloads, drilldown behavior, privacy or session-open behavior.
- No new runtime dependencies, CDN, package/lock/profile edits, push, tag, version bump or release.
- Keep the approved modern-workbench visual language and existing dark/light tokens.
- All visible token quantities, including collapsed/tooltip/title/aria paths, use the approved formatter.
- Percentages, dates, durations, session counts and message counts keep their existing semantics.

## Review Focus

- Unit boundaries and rounding promotion: `9999`, `10000`, `99999999`, `100000000`, `999999999999`, `1000000000000` must never produce awkward `10000万`/`10000亿`.
- Fractional averages and invalid values: `0`, `0.4`, negative/NaN/Infinity must be stable and never render `NaN`.
- Hidden surfaces: folded model children, native `title`, tooltip bodies and expanded session buckets must not leak raw long token numbers.
- Chart labels: compact text must still fit Y-axis/peak callouts at 320–1280 px without overflow.
- Regression safety: existing exact small values in tests (e.g. bucket `100`, `300`) remain unchanged.

---

### Task 1: Pure token formatter and boundary tests

**Files:**
- Modify: `build/body.js`
- Create: `tests/token-format.cjs`

**Interfaces:**
- Produces: `fmtTokens(value: number) -> string`.

- [ ] **Step 1: Write failing boundary tests**

Create `tests/token-format.cjs` that extracts and evaluates the client `fmtTokens` function from `build/body.js` (or exposes it through a test-only module boundary without changing production exports). Assert the exact table from the spec, plus:
- `12340 → 1.23万`
- `100000 → 10万`
- `100001 → 10万`
- `123400000 → 1.23亿`
- `22341000000 → 223.41亿`
- `223410000000 → 2234.1亿`
- `999999999999 → 1万亿`
- `0.4 → <1`
- `-1`, `NaN`, `Infinity`, `undefined`, `"bad"` → `0`.

- [ ] **Step 2: Run the test and verify it fails**

Run: `node tests/token-format.cjs`  
Expected: FAIL because `fmtTokens` does not exist.

- [ ] **Step 3: Implement `fmtTokens` in `build/body.js`**

Replace `fmtLarge` with `fmtTokens` using the exact unit thresholds and formatting rules. Keep `fmtFull` only for non-token counts unless Task 2 proves otherwise.

- [ ] **Step 4: Run boundary tests and verify they pass**

Run: `node tests/token-format.cjs`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add build/body.js tests/token-format.cjs
git commit -m "feat: add human-readable token formatter"
```

---

### Task 2: Replace every token display call site

**Files:**
- Modify: `build/body.js`
- Modify: `tests/drilldown-ui.cjs`
- Modify: `tests/token-format.cjs`

**Interfaces:**
- Consumes: `fmtTokens` from Task 1.
- Produces: all token-facing visible text/title/aria strings use `fmtTokens`.

- [ ] **Step 1: Add failing rendered-output and source-audit tests**

Extend `tests/token-format.cjs` with a source audit:
- No token display expression calls `fmtFull` or the removed `fmtLarge`.
- `fmtFull` remains only for session/message counts.

Extend `tests/drilldown-ui.cjs` with large-value fixtures asserting:
- Summary/window/daily-average metrics render compact values.
- Project/session total visible text and `title` use compact values.
- Expanded bucket values use compact values.
- Model list/folded child values use compact values.
- Representative tooltip/axis/callout strings contain compact values and not raw long numbers.

- [ ] **Step 2: Run tests and verify they fail**

Run: `node tests/token-format.cjs && node tests/drilldown-ui.cjs`  
Expected: FAIL on old `fmtLarge`/`fmtFull` token call sites.

- [ ] **Step 3: Replace token call sites in `build/body.js`**

Replace all token quantity output in:
- Summary/window metrics and sublabels.
- Heatmap tooltip/peak.
- Trend axis/peak/tooltip total/per-model rows.
- Donut center/tooltip/model list/folded children.
- Project/session totals and `title`.
- Session bucket values.
Remove the duplicate raw+compact trend tooltip total; show one compact total.

- [ ] **Step 4: Assemble and run focused tests**

Run: `node build/assemble.cjs && cp build/client.new.js lib/client.js && node tests/token-format.cjs && node tests/drilldown-ui.cjs`  
Expected: PASS.

- [ ] **Step 5: Run full suite**

Run: `node tests/session-title-core.cjs && node tests/usage-core.cjs && node tests/host-scan.cjs && bash tests/acceptance.sh`  
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add build/body.js lib/client.js tests/token-format.cjs tests/drilldown-ui.cjs
git commit -m "feat: format all token displays for quick reading"
```

---

### Task 3: Acceptance wiring, docs and final verification

**Files:**
- Modify: `tests/acceptance.sh`
- Modify: `README.md`

**Interfaces:**
- Consumes: completed formatter and display replacement.
- Produces: one-command acceptance includes token-format tests; docs describe the display contract.

- [ ] **Step 1: Add failing acceptance expectation**

Add `node tests/token-format.cjs` to `tests/acceptance.sh`; expected total becomes 30 checks.

- [ ] **Step 2: Run acceptance and verify the new gate is exercised**

Run: `bash tests/acceptance.sh`  
Expected: 30/30 PASS.

- [ ] **Step 3: Update README**

Document the compact token display rule and that tooltips/titles/expanded details use the same format. Do not change release/version text.

- [ ] **Step 4: Full verification**

```bash
node tests/token-format.cjs
node tests/session-title-core.cjs
node tests/usage-core.cjs
node tests/host-scan.cjs
node tests/drilldown-ui.cjs
bash tests/acceptance.sh
node build/assemble.cjs
diff -q build/client.new.js lib/client.js
git diff --check
```

Expected: all PASS; acceptance 30/30; artifact identical; clean diff.

- [ ] **Step 5: Commit**

```bash
git add tests/acceptance.sh README.md
git commit -m "docs: document compact token formatting"
```
