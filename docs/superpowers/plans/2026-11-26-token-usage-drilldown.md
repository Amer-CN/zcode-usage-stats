# Model-to-Project Token Usage Drilldown Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `subagent-driven-development` (recommended) or `executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a searchable, date- and model-scoped drilldown from model totals to working-directory projects and retained session usage, without losing captured totals when a session is archived, moved, or deleted.

**Architecture:** Extend the existing session-log parser to retain session identity and working-directory metadata, then persist a per-session ledger as the source of truth for both existing headline totals and detail. Keep mutable scan progress separate from an immutable published snapshot; authenticated on-demand endpoints serve project and session pages from one generation. The client adds exact-model selection, searchable project/session rows, and expandable token buckets while keeping the current date-range dashboard.

**Tech Stack:** Node.js ESM host plugin, React IIFE client, hand-written SVG/CSS, Node CJS tests, existing bash acceptance script; no new runtime dependencies.

**Spec:** [`docs/superpowers/specs/2026-11-26-token-usage-drilldown-design.md`](../specs/2026-11-26-token-usage-drilldown-design.md)

## Global Constraints

- Preserve the plugin's DSH compatibility floor `>=0.2.1-rc.1` and Web-only client target.
- Keep usage parsing, aggregation, project paths, and session detail local; do not transmit session data or add network calls.
- Every new HTTP endpoint must use the existing `connection.requestRejection` trust fence.
- Keep current token totals as input + output + cache-read + cache-write and use the exact selected date-key window from the dashboard.
- Keep every captured session contribution after archive, move, permanent log deletion, process restart, and cache rebuild; no automatic expiry or new clear-history UI in this version.
- Use stable session IDs to deduplicate files; retain current parent/child/fork accounting semantics rather than changing headline counts in this feature.
- Do not include all session rows in the initial dashboard payload; request details on demand from one published snapshot generation.
- Keep project identity as recorded `cwd`; display folder name plus full path, keep different full paths distinct, and keep missing-`cwd` usage in a clearly identified group.
- Keep exact model identities selectable even when the chart folds some models into “Other”; never treat that visual fold as a real model.
- No costs/pricing, budgets, exports, tool-cost analysis, session-opening action, or new live-usage capture.

## File Map

- `lib/scan-core.mjs` — parse the stable session ID and `cwd` from the existing session header.
- `lib/usage-core.mjs` — new pure helpers for path identity, canonical same-ID source selection, date/model bucket selection, project/session aggregation, and legacy-state reconciliation.
- `lib/index.mjs` — schema migration, retained ledger, scan candidate/published snapshot lifecycle, summary/detail routes, and response validation.
- `build/body.js` — exact-model selection, breadcrumb/back state, project/session search and rows, expandable token buckets, loading/empty/stale/error states.
- `build/panel.css` — responsive styles for drilldown tables, paths, search, and bucket details.
- `lib/client.js` and `build/client.new.js` — generated client artifacts; update only through `node build/assemble.cjs` then copy the assembled output.
- `tests/usage-core.cjs` — pure helper/parser/migration tests.
- `tests/host-scan.cjs` — host routes, retained ledger, snapshots, cache migration, restart, deletion/move/duplicate cases.
- `tests/client-harness.cjs` (new) and `tests/drilldown-ui.cjs` (new) — reusable client render/interaction harness and behavior checks; refactor `tests/harness.cjs` only as needed to share it.
- `tests/acceptance.sh` — run new pure/client checks alongside existing UI geometry, theme, and slot checks.
- `README.md` — document model→project→session flow, retained-history semantics, unavailable legacy attribution, and exact commands.

## Review Focus

1. **Missing or malformed session identity / `cwd`:** never drop token usage; use a stable path fallback when the ID is absent and an explicit unavailable-project group when `cwd` is absent. Pin with `testLegacyIdentityAndMissingCwdRemainVisible` in Task 1.
2. **Same-ID duplicate or moved files:** one session contributes once, keeps its original recorded `cwd`, and survives source disappearance. Pin with `testSameIdSourcesChooseOneContribution`, `testMoveAndDeleteRetainSession`, and restart assertions in Task 2.
3. **Old state/cache migration with partial metadata:** do not lose known totals or count the old aggregate and migrated session ledger twice; aggregate-only remainder is explicitly unattributed. Pin with `testMigrateV3StateAndCacheReconcilesWithoutDoubleCounting` in Task 2.
4. **Refresh overlap, timeout, or stale detail request:** summary and detail must come from one complete generation; failed/partial refresh must not publish mixed or incomplete data. Pin with `testRefreshServesOldThenAtomicallyPublishesNewSnapshot` and `testStaleGenerationReturnsConflict` in Task 3.
5. **Date boundaries, hidden “Other” models, and interaction state:** selected exact model/date range must survive search, expand/collapse, and back navigation; rows reconcile with summary. Pin with `testExactModelDateWindowAndNavigationPreserveSelection` in Task 4.

---

### Task 1: Parse Session Identity and Add Pure Usage Helpers

**Files:**
- Modify: `lib/scan-core.mjs`
- Create: `lib/usage-core.mjs`
- Create: `tests/usage-core.cjs`

**Interfaces:**
- `newSessionState()` adds `id: null` and `cwd: null`; `parseHeaderLine()` fills them from the header's `id` and `cwd` without changing existing `m`, `t`, `u`, `h`, `last`, `created`, or `ver` fields.
- `normalizeProjectKey(cwd, platform = process.platform) -> string | null` returns a normalized identity key; the display path remains the original recorded `cwd`.
- `usageForWindow(session, model, from, to) -> { input, output, cacheRead, cacheWrite, total }` sums the exact model's four buckets across inclusive `YYYY-MM-DD` keys.
- `selectCanonicalSource(candidates) -> candidate` accepts `{ id, path, ver, size, mtimeMs, rev }` records and ranks by session format version descending, file size descending, mtime descending, then path ascending for deterministic tie-breaking.
- `projectRows(sessions: SessionRecord[], model, from, to, query = '') -> ProjectRow[]` accepts records shaped as `{ id, cwd, label, created, last, ver, m, t, u, h }`; rows are `{ key, label, cwd, total, input, output, cacheRead, cacheWrite, sessionCount }`. It groups by normalized `cwd`, uses a separate missing-path group, filters by folder/path substring, and sorts totals descending.

- [ ] **Step 1: Write failing parser and helper tests** in `tests/usage-core.cjs`: assert header ID/`cwd` survive parsing; missing fields remain null; `testLegacyIdentityAndMissingCwdRemainVisible`; `testUsageForWindowUsesExactModelAndInclusiveDates`; `testSameBasenameDifferentPathsStaySeparate`; `testProjectRowsSortByTotalAndSearchPath`; `testSameIdSourcesChooseOneContribution`.
- [ ] **Step 2: Run the tests and verify they fail** with missing exports/metadata, not syntax errors.

Run: `node tests/usage-core.cjs`  
Expected: FAIL on the new assertions.

- [ ] **Step 3: Implement the parser metadata and pure helper signatures** in `lib/scan-core.mjs` and `lib/usage-core.mjs`. Use `path.win32` rules for Windows identity and `path.posix` rules for POSIX identity; collapse equivalent separators and trailing separators, apply case-folding only for Windows keys, and never merge different normalized paths.
- [ ] **Step 4: Run the focused test and verify it passes.**

Run: `node tests/usage-core.cjs`  
Expected: PASS for all new helper/parser checks.

- [ ] **Step 5: Commit the independently tested core helpers.**

```bash
git add lib/scan-core.mjs lib/usage-core.mjs tests/usage-core.cjs
git commit -m "feat: add session usage grouping core"
```

### Task 2: Persist a Retained Session Ledger and Migrate Existing Data

**Files:**
- Modify: `lib/index.mjs`
- Modify: `lib/usage-core.mjs`
- Modify: `tests/usage-core.cjs`
- Modify: `tests/host-scan.cjs`

**Interfaces:**
- Bump `STATE_SCHEMA` from `3` to `4`. The v4 working state is `{ schema: 4, sources, sessions, legacy }`:
  - `sources[path] = { rev, sessionKey }` indexes current source files for incremental reuse.
  - `sessions[sessionKey] = { id, cwd, label, created, last, ver, m, t, u, h, sourcePath, sourceRev }` holds exactly one retained contribution per stable session ID; when `id` is absent use a namespaced normalized source-path key and leave `cwd` unavailable if not known.
  - `legacy = { u, t, messageCount, sessionCount }` holds only aggregate-only amounts that cannot be attributed to a session; its per-date/per-model usage arrays use the same four-bucket order as `u`.
- `migrateV3State({ stateV3, cacheV3, liveSessions }) -> StateV4` accepts schema-3 `stateV3.files[path]` entries and the schema-3 public cache; `liveSessions` is `[{ path, rev, size, mtimeMs, id, cwd, label, parsed }]` for source files successfully parsed during migration. It maps readable rows to session IDs/paths, retains missing source rows with a fallback identity, and stores only positive per-date/model/count residuals from the old cache in `legacy` so known totals are not dropped or double-counted.
- `pruneMissingSources(state, discoveredPaths)` removes missing entries from `sources` but never removes their `sessions` ledger contribution.

- [ ] **Step 1: Add failing migration/retention tests** to `tests/usage-core.cjs` and `tests/host-scan.cjs`: `testMigrateV3StateAndCacheReconcilesWithoutDoubleCounting`; `testMoveAndDeleteRetainSession`; verify old schema-3 `files` state maps to schema 4; verify an aggregate-only residual is labeled unavailable; verify deletion does not lower model/day totals, message count, or retained session count.
- [ ] **Step 2: Run the targeted tests and verify the failures expose current data loss.**

Run: `node tests/usage-core.cjs` and `node tests/host-scan.cjs`  
Expected: new migration/retention assertions fail against the current schema-3 implementation.

- [ ] **Step 3: Implement v4 ledger storage, schema migration, and source refresh logic.** Reparse unchanged old files once when identity metadata is missing; key new records by session header ID; record each source path/revision; choose one canonical record for duplicate IDs with `selectCanonicalSource`; update a moved session by ID; remove only stale source-index entries; retain the session contribution after source removal. Track event-date usage, turns, message count, last/created timestamps, and format version so existing summary metrics remain available.
- [ ] **Step 4: Reconcile v3 cache totals during migration.** Compute the migrated ledger's per-date/model and known count sums; preserve only positive differences from the v3 aggregate cache as `legacy` values. If no old data source contains a historical value, expose no fabricated value. Make all headline totals sum retained ledger + legacy, not just currently discoverable files.
- [ ] **Step 5: Run the core and host tests and verify they pass.** Update the existing `host-scan.cjs` expectation: after deleting `session-bbb`'s file, `grandTotal` remains `61`, model-b remains `36`, and retained session count remains `2`; after a fresh module import/restart it remains unchanged. A moved or duplicated file with the same ID must not add another contribution.

Run: `node tests/usage-core.cjs` and `node tests/host-scan.cjs`  
Expected: PASS; totals reconcile to retained sessions plus the unattributed legacy residual.

- [ ] **Step 6: Commit the ledger and migration.**

```bash
git add lib/index.mjs lib/usage-core.mjs tests/usage-core.cjs tests/host-scan.cjs
git commit -m "feat: retain usage by session id"
```

### Task 3: Publish Immutable Snapshots and Serve Authenticated Detail APIs

**Files:**
- Modify: `lib/index.mjs`
- Modify: `lib/usage-core.mjs`
- Modify: `tests/host-scan.cjs`

**Interfaces:**
- Bump `CACHE_SCHEMA` from `3` to `4`; accept schema-3 cache only as migration input, never as a v4 detail snapshot.
- Add `GET /api/usage-stats/detail?generation=<id>&model=<exact-model>&from=<date>&to=<date>&q=<project-search>` returning `{ ok, generation, model, from, to, projects }`. Use inclusive date keys; derive them from the dashboard's currently selected window, not a new host “today” calculation.
- Add `GET /api/usage-stats/detail/sessions?generation=<id>&model=<exact-model>&from=<date>&to=<date>&project=<projectKey>&q=<session-search>&offset=<n>` returning `{ ok, generation, sessions, nextOffset }`; each session contains label, stable ID, latest activity, total, and the four token buckets. Page size is 50; cap `offset` at a nonnegative integer and return an empty page past the end.
- Return HTTP 409 `{ ok: false, stale: true }` if a detail request names a generation that is no longer published; client reloads summary and retries once.
- Every route calls the existing `rejectStatus(req)`/`rejectResponse(res, status)` trust fence before reading query parameters or data.
- Persist a complete immutable snapshot at `<profile-cache>/usage-stats-snapshot.json` with `{ schemaVersion: 1, generation, generatedAt, summary, sessions, legacy }`. Keep mutable scan/checkpoint state in `usage-stats-state.json`. Generate the ID with `crypto.randomUUID()`.

- [ ] **Step 1: Add failing host tests** for `testDetailGroupsExactModelByDateAndCwd`, `testSessionPageIncludesBucketsAndStableSort`, `testLegacyResidualAppearsAsUnattributedProject`, `testRefreshServesOldThenAtomicallyPublishesNewSnapshot`, and `testStaleGenerationReturnsConflict`. Assert endpoints reject unauthorized requests before returning project paths.
- [ ] **Step 2: Run host tests and verify they fail on missing routes/generation behavior.**

Run: `node tests/host-scan.cjs`  
Expected: FAIL on the new detail route and generation assertions.

- [ ] **Step 3: Implement pure query helpers** in `lib/usage-core.mjs`: `projectRows(...)` from Task 1 and `sessionPage(sessions, { model, from, to, projectKey, query, offset, limit = 50 }) -> { sessions, nextOffset }`. Keep model and date filtering identical across project and session totals; sort by total descending, then label and stable ID for deterministic ties.
- [ ] **Step 4: Implement the published snapshot lifecycle and detail routes** in `lib/index.mjs`. Load/migrate v3 state/cache without discarding known totals; serve the prior complete snapshot during a scan; write candidate state/checkpoints separately; atomically write the completed snapshot file before swapping the in-memory published pointer. A timed-out/failed scan must not replace the published generation with a partial snapshot.
- [ ] **Step 5: Run host tests and verify all new route, auth, migration, and snapshot checks pass.**

Run: `node tests/host-scan.cjs`  
Expected: PASS; summary and both detail responses report the same generation and reconcile exactly.

- [ ] **Step 6: Commit the host API/snapshot work.**

```bash
git add lib/index.mjs lib/usage-core.mjs tests/host-scan.cjs
git commit -m "feat: add snapshot-consistent usage detail API"
```

### Task 4: Add the Model → Project → Session Client Flow

**Files:**
- Modify: `build/body.js`
- Modify: `build/panel.css`
- Create: `tests/client-harness.cjs`
- Create: `tests/drilldown-ui.cjs`
- Modify: `tests/harness.cjs` (only to use shared fixtures/render helpers)

**Interfaces:**
- Add client request helpers `loadProjects({ generation, model, from, to, query })` and `loadSessions({ generation, model, from, to, projectKey, query, offset })`; include same-origin credentials and handle HTTP 409 by reloading `/api/usage-stats` and retrying once.
- Client drilldown state is `{ level: 'models' | 'projects' | 'sessions', model, projectKey, projectQuery, sessionQuery, offset, expandedSessionId }`. A date-range change resets the detail level; search and expand/collapse do not alter the date/model selection.
- Keep the chart's aggregate “Other” visual; expose all child model IDs in an accessible chooser so each exact model can be selected separately.

- [ ] **Step 1: Build `tests/client-harness.cjs`** from the existing `tests/harness.cjs` stubs, with deterministic summary/project/session responses, a rerender helper, and a way to invoke captured button/input handlers.
- [ ] **Step 2: Write failing UI behavior tests** in `tests/drilldown-ui.cjs`: `testExactModelDateWindowAndNavigationPreserveSelection`; verify clicking an exact model requests projects with the current date-key window; verify the folded “Other” control exposes exact child models; verify project expansion requests sessions with the same generation/model/date window; verify searches only filter their level; verify session expansion displays all four buckets and there is no open-session action; verify stale-generation reload/retry occurs once.
- [ ] **Step 3: Run the new UI tests and verify they fail** because the existing client has no drilldown controls.

Run: `node tests/drilldown-ui.cjs`  
Expected: FAIL on missing navigation and detail requests.

- [ ] **Step 4: Implement model selection, project/session views, search, ordering, and expandable buckets** in `build/body.js`. Keep current summary/date controls intact; exact model selection uses original model IDs even if chart points are folded. Render a breadcrumb/back action, folder label plus full path, “working directory unavailable”, the historical-attribution-unavailable group, empty/loading/retry/stale states, and only show counts whose meanings are exact.
- [ ] **Step 5: Add responsive styles** in `build/panel.css` for the path secondary line, search controls, rows, bucket detail, and narrow-window stacking. Preserve the existing 320–1280 px layout and light/dark theme tokens.
- [ ] **Step 6: Run UI interaction tests and existing geometry/theme checks.**

Run: `node tests/drilldown-ui.cjs`, then `bash tests/acceptance.sh`  
Expected: PASS; generated previews remain readable and no `NaN`/overflow regressions appear.

- [ ] **Step 7: Assemble and synchronize the client artifact.**

Run: `node build/assemble.cjs`, then copy `build/client.new.js` to `lib/client.js`, then run `diff -q build/client.new.js lib/client.js`  
Expected: build succeeds and the generated deployed client matches the source exactly.

- [ ] **Step 8: Commit the client and UI tests.**

```bash
git add build/body.js build/panel.css build/client.new.js lib/client.js tests/client-harness.cjs tests/drilldown-ui.cjs tests/harness.cjs
git commit -m "feat: add usage project and session drilldown"
```

### Task 5: Document Semantics and Run Full Acceptance

**Files:**
- Modify: `README.md`
- Modify: `tests/acceptance.sh`
- Modify: `tests/host-scan.cjs` (only if a final integration assertion is still missing)

**Interfaces:**
- README's feature and data-semantics sections document the exact model→project→session path, inclusive event-date window, four-bucket total, stable-ID deduplication, retention after archive/move/deletion, lack of a clear-history action, and historical attribution limitations.
- `tests/acceptance.sh` runs `tests/usage-core.cjs` and `tests/drilldown-ui.cjs` as named gates; retain the existing separate host command `node tests/host-scan.cjs` as documented in the README.

- [ ] **Step 1: Add the new test gates** to `tests/acceptance.sh` with an individual PASS label for pure usage-core and client interaction checks.
- [ ] **Step 2: Update the README** with the new workflow, retention and legacy migration semantics; avoid claiming exact project/session attribution for historical data that only exists in aggregate form.
- [ ] **Step 3: Run all acceptance commands from the repository root.**

Run: `node tests/usage-core.cjs`, `node tests/host-scan.cjs`, and `bash tests/acceptance.sh`  
Expected: all exit 0; host scan reconciles totals across deletion/restart and the acceptance script reports zero failures.

- [ ] **Step 4: Review final source/artifact consistency and commit documentation/gates.**

```bash
git status --short
git diff --check
git add README.md tests/acceptance.sh tests/host-scan.cjs
git commit -m "docs: document usage drilldown and retention"
```

## Execution Notes

- Do not start implementation until the user approves this plan and chooses an execution approach.
- During execution, use an isolated Git worktree before changing code; preserve the current checkout and follow the repository's plugin-source/profile instructions. Do not modify profile installation, `node_modules`, or runtime configuration as part of this feature plan.
- Do not publish a release or modify profile package/lock files unless separately requested.
- When displaying per-session historical data unavailable from existing logs/state, keep totals in the explicitly unattributed bucket; never synthesize a session ID, project path, or title.
