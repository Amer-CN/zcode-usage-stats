# Usage Stats UX Follow-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add readable session titles with ID copy, remembered date ranges, non-blocking automatic refresh feedback, and a lighter back control.

**Architecture:** The host enriches each session page with titles from DSH's local `session_projcache`; the client consumes the batch `titles` map. Client-only range persistence uses validated `localStorage`. The existing summary loader is refactored to publish snapshots immediately while polling background refreshes, with a status bubble driven by `loading && data`.

**Tech Stack:** Node ESM host, zero-build IIFE React client, custom renderer test harness, Playwright/Tabbit browser verification.

**Spec:** [2026-11-29-usage-stats-ux-followup.md](../specs/2026-11-29-usage-stats-ux-followup.md)

## Global Constraints

- Do not edit `lib/client.js` directly; assemble from `build/body.js` + `build/panel.css`.
- Do not change token accounting, drilldown semantics, privacy boundaries or session-open behavior.
- No new runtime dependencies, CDN requests, package/lock/profile edits, push, tag, version bump or release.
- Keep the approved modern-workbench visual language and existing dark/light tokens.
- All text remains Chinese; aria labels must name the action and target.
- Storage or title-read failures must degrade silently to safe fallbacks, never break usage data.
- Host changes require a DSH process restart to load; do not restart the user's app without explicit approval.

## Review Focus

- `session_projcache` missing/corrupt/unsafe IDs: usage rows still render with ID fallback and no path traversal.
- Clipboard unavailable or rejected: no false “已复制” state.
- `localStorage` unavailable/corrupt/quota-limited: panel mounts on today and range changes still work in memory.
- Refresh returns old `generation` with `refreshing=true`, then new generation: old data stays usable, bubble disappears, drilldown resets without mixed rows.
- Fast refresh / reduced motion / 320–390 px screens: no stuck bubble, no spinner animation under reduced motion, no horizontal overflow.

---

### Task 1: Host-side session title enrichment

**Files:**
- Create: `lib/session-title-core.mjs`
- Modify: `lib/index.mjs`
- Create: `tests/session-title-core.cjs`
- Modify: `tests/host-scan.cjs`

**Interfaces:**
- Consumes: DSH home root from existing `dshHome()`, session page rows from `sessionPage()`.
- Produces: `readSessionTitles(root, ids) -> Promise<Record<string, string>>`; `/api/usage-stats/detail/sessions` adds `titles`.

- [ ] **Step 1: Write failing pure-function tests for title extraction and safe fallback**

Create `tests/session-title-core.cjs` with a temporary DSH home. Assert:
- `record.rows.title.val` wins.
- missing title uses `record.rows.titleInput.val.first.text`.
- exact filename wins; otherwise `session-` prefixed/stripped variant is tried.
- missing/malformed/oversized files return no entry.
- `../escape`, absolute paths and empty IDs are ignored.
- duplicate candidate IDs are read once and unknown IDs are absent from the result.

- [ ] **Step 2: Run the test and verify it fails**

Run: `node tests/session-title-core.cjs`  
Expected: FAIL because `lib/session-title-core.mjs` does not exist.

- [ ] **Step 3: Implement `lib/session-title-core.mjs`**

Implement `readSessionTitles(root, ids)`:
- Resolve only `<root>/storages/session_projcache/sessions/<safe-candidate>.json`.
- Accept only basename-safe IDs; reject separators, `.`/`..`, absolute paths and NUL.
- Try exact ID first, then the `session-` prefixed/stripped variant.
- Read files with a 1 MiB cap, parse JSON, extract title then first-message fallback.
- Trim text, collapse whitespace, cap at 240 characters.
- Catch all per-file failures and continue.

- [ ] **Step 4: Run the title test and verify it passes**

Run: `node tests/session-title-core.cjs`  
Expected: PASS.

- [ ] **Step 5: Write failing host-route test**

In `tests/host-scan.cjs`, create title cache files under the existing temporary `HOME`, then call `/api/usage-stats/detail/sessions`. Assert the response has `titles["session-aaa"]` equal to the generated title and existing session rows/totals are unchanged.

- [ ] **Step 6: Run host test and verify it fails**

Run: `node tests/host-scan.cjs`  
Expected: FAIL because the route does not return `titles`.

- [ ] **Step 7: Enrich the session route in `lib/index.mjs`**

Import `readSessionTitles`; after `sessionPage()`, call it with `dshHome()` and page session IDs; add `titles` to the JSON response. Do not change pagination or row shape.

- [ ] **Step 8: Run host and title tests and verify they pass**

Run: `node tests/session-title-core.cjs && node tests/host-scan.cjs`  
Expected: both PASS.

- [ ] **Step 9: Commit**

```bash
git add lib/session-title-core.mjs lib/index.mjs tests/session-title-core.cjs tests/host-scan.cjs
git commit -m "feat: enrich session details with DSH titles"
```

---

### Task 2: Session title tooltip and copy interaction

**Files:**
- Modify: `build/body.js`
- Modify: `build/panel.css`
- Modify: `tests/client-harness.cjs`
- Modify: `tests/drilldown-ui.cjs`

**Interfaces:**
- Consumes: session row `title` from Task 1's `titles` map, existing row `id`/`label`.
- Produces: `SessionName` component; `copyText(text) -> Promise<boolean>`; tooltip and inline copied status.

- [ ] **Step 1: Extend the harness with deterministic clipboard support**

In `tests/client-harness.cjs`:
- Add `copiedText` array and `clipboardError` option.
- Sandbox `navigator.clipboard.writeText` records text or rejects.
- Expose `h.copiedText`.
- Add `hover(target)` and `focus(target)` helpers that invoke `onMouseEnter`/`onFocus` and flush.
- Add `blur(target)` helper.

- [ ] **Step 2: Write failing UI tests**

In `tests/drilldown-ui.cjs`, assert:
- Session name displays `row.title` when present, otherwise ID.
- Hover and focus show `.ust-sess-tip` containing title and full ID.
- Clicking the name writes the exact ID to `h.copiedText`, hides tooltip and shows “已复制”.
- Clipboard rejection does not show success.
- “查看明细” still expands buckets independently.

- [ ] **Step 3: Run UI tests and verify they fail**

Run: `node tests/drilldown-ui.cjs`  
Expected: FAIL because title tooltip/copy UI is missing.

- [ ] **Step 4: Implement title mapping and `SessionName` in `build/body.js`**

- Merge response `titles` into session rows when loading pages, preserving pagination dedupe.
- Add `copyText` with clipboard API and existing textarea fallback.
- Add `SessionName({ row })` with hover/focus tooltip state and 1600 ms copied status.
- Use a real `<button>` for the name; keep aria-label explicit.
- Tooltip uses `role="tooltip"` and is hidden on mouse leave, blur, Escape and successful copy.

- [ ] **Step 5: Add tooltip/copy styles in `build/panel.css`**

Use existing surface/border/ink tokens, 12 px radius, max-width 320 px, `overflow-wrap:anywhere`, high z-index, no layout shift. Add mobile width cap and reduced-motion-safe transitions.

- [ ] **Step 6: Assemble and run UI tests**

Run: `node build/assemble.cjs && node tests/drilldown-ui.cjs`  
Expected: PASS.

- [ ] **Step 7: Commit source and generated artifact**

```bash
cp build/client.new.js lib/client.js
git add build/body.js build/panel.css lib/client.js tests/client-harness.cjs tests/drilldown-ui.cjs
git commit -m "feat: show session titles and copy stable IDs"
```

---

### Task 3: Remembered date range

**Files:**
- Modify: `build/body.js`
- Modify: `tests/client-harness.cjs`
- Modify: `tests/drilldown-ui.cjs`

**Interfaces:**
- Produces: `readStoredRange() -> object`, `storeRange(range) -> void`; key `zcode-usage-stats:range:v1`.

- [ ] **Step 1: Add localStorage sandbox to harness**

Add an in-memory `Storage` implementation to `tests/client-harness.cjs`, expose `h.storage`, and support `storageError` to simulate denial.

- [ ] **Step 2: Write failing range-memory tests**

Assert:
- empty storage selects today.
- stored `{id:"yesterday"}` restores yesterday.
- stored custom `{id:"custom",from:"2026-11-20",to:"2026-11-21"}` restores tab and inputs.
- malformed JSON, unknown ID, reversed/invalid custom dates fall back to today.
- storage read/write exceptions do not prevent mounting or changing ranges.
- changing range writes the new value.

- [ ] **Step 3: Run tests and verify they fail**

Run: `node tests/drilldown-ui.cjs`  
Expected: FAIL because current default is last30 and no persistence exists.

- [ ] **Step 4: Implement validated range persistence in `build/body.js`**

Add `RANGE_STORAGE_KEY`, `readStoredRange`, `storeRange`, safe date validation, and lazy `useState(readStoredRange)`. Initialize custom inputs from restored custom range. Persist inside `changeRange` after validation.

- [ ] **Step 5: Assemble and run tests**

Run: `node build/assemble.cjs && node tests/drilldown-ui.cjs`  
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cp build/client.new.js lib/client.js
git add build/body.js lib/client.js tests/client-harness.cjs tests/drilldown-ui.cjs
git commit -m "feat: remember usage stats date range"
```

---

### Task 4: Automatic refresh and status bubble

**Files:**
- Modify: `build/body.js`
- Modify: `build/panel.css`
- Modify: `tests/client-harness.cjs`
- Modify: `tests/drilldown-ui.cjs`

**Interfaces:**
- Produces: `load(force)` publishes each valid snapshot immediately; `RefreshBubble` rendered when `loading && data`.

- [ ] **Step 1: Add refresh sequencing support to harness**

Allow responders to return `refreshing:true` and change `state.generation` between poll responses; expose enough fetch history to assert `?refresh=1` then plain polling.

- [ ] **Step 2: Write failing auto-refresh tests**

Assert:
- mount requests `/api/usage-stats?refresh=1`.
- old snapshot renders immediately while `refreshing=true`; `.ust-refresh-bubble` contains “正在获取最新统计数据…” and “当前显示上次结果”.
- next poll with new generation replaces data and removes bubble.
- fast `refreshing=false` response leaves no bubble after settle.
- first-install `pending:true` keeps skeleton/progress and no old-data bubble.
- generation change during session drilldown clears old rows and requests offset 0 on new generation.
- manual refresh still works; update the existing refresh-count assertion to exclude the mount-time `refresh=1` request.

- [ ] **Step 3: Run tests and verify they fail**

Run: `node tests/drilldown-ui.cjs`  
Expected: FAIL because mount uses `load(false)` and no bubble exists.

- [ ] **Step 4: Refactor `load` in `build/body.js`**

- Set data as soon as a valid non-pending JSON arrives, even if `refreshing=true`.
- Continue polling for forced refresh until `refreshing=false`.
- Keep first-install pending/progress behavior.
- On generation change, invalidate detail signatures/generations and reset paged session state before new detail effects run.
- Mount with `load(true)`; retain `refreshAll` for manual refresh.

- [ ] **Step 5: Add `RefreshBubble` and styles**

Render fixed bottom-right status bubble with spinner, two-line copy, pointer-events none, theme tokens, responsive max-width, `role="status"`, and reduced-motion rule.

- [ ] **Step 6: Assemble and run tests**

Run: `node build/assemble.cjs && node tests/drilldown-ui.cjs`  
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
cp build/client.new.js lib/client.js
git add build/body.js build/panel.css lib/client.js tests/client-harness.cjs tests/drilldown-ui.cjs
git commit -m "feat: auto-refresh usage stats with status bubble"
```

---

### Task 5: Back control visual cleanup

**Files:**
- Modify: `build/body.js`
- Modify: `build/panel.css`
- Modify: `tests/drilldown-ui.cjs`

**Interfaces:**
- Produces: `.ust-drill-back` text-link button with SVG arrow; same `onBack` and aria-label contract.

- [ ] **Step 1: Write failing markup/style contract test**

Assert the back control:
- has class `ust-drill-back` but not `ust-btn` / `ust-btn--ghost`;
- contains an SVG arrow and visible “返回模型” / “返回项目” text;
- keeps the existing aria-label and click behavior.

Add a CSS contract assertion that `.ust-drill-back` has transparent background, no border, cobalt hover and 44 px minimum mobile height.

- [ ] **Step 2: Run test and verify it fails**

Run: `node tests/drilldown-ui.cjs`  
Expected: FAIL because current control uses ghost button classes and later CSS adds a border.

- [ ] **Step 3: Implement the text-link back control**

Replace the text arrow with the existing `icon()` helper, remove generic button classes, and replace old `.ust-drill-back` rules in both base and visual-redesign sections.

- [ ] **Step 4: Assemble and run tests**

Run: `node build/assemble.cjs && node tests/drilldown-ui.cjs`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
cp build/client.new.js lib/client.js
git add build/body.js build/panel.css lib/client.js tests/drilldown-ui.cjs
git commit -m "polish: simplify drilldown back navigation"
```

---

### Task 6: Documentation and whole-branch verification

**Files:**
- Modify: `README.md`
- Modify: `tests/acceptance.sh`

**Interfaces:**
- Consumes: completed Tasks 1–5.
- Produces: documented behavior and one-command acceptance including title tests.

> Host-title browser verification requires the updated `lib/index.mjs` to be loaded. If DSH has not been restarted with user approval, verify the route through `host-scan.cjs` and report live-title browser verification as pending rather than claiming it passed.

- [ ] **Step 1: Update README**

Document title source/fallback, copy interaction, remembered range, auto-refresh bubble and back-control change. Keep release/version text unchanged.

- [ ] **Step 2: Add title tests to acceptance**

Add `node tests/session-title-core.cjs` to `tests/acceptance.sh`; expected total becomes 29 checks.

- [ ] **Step 3: Run full automated verification**

```bash
node tests/session-title-core.cjs
node tests/usage-core.cjs
node tests/host-scan.cjs
node tests/drilldown-ui.cjs
bash tests/acceptance.sh
node build/assemble.cjs
diff -q build/client.new.js lib/client.js
git diff --check
```

Expected: all pass; acceptance 29/29; artifact identical; clean diff.

- [ ] **Step 4: Browser verification**

Use Tabbit/Playwright on the running DSH page at 1280 and 390 px, both themes:
- real title tooltip and clipboard copy;
- old-data bubble during forced refresh, then disappearance;
- remembered range after remount;
- back-link hover/focus/mobile target;
- reduced-motion spinner disabled;
- no horizontal overflow or blocked controls.

- [ ] **Step 5: Commit docs and acceptance update**

```bash
git add README.md tests/acceptance.sh
git commit -m "docs: document usage stats UX follow-up"
```
