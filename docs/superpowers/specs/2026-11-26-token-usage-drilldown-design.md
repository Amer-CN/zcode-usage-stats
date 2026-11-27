# Token usage model → project → session drilldown

**Status:** Approved for planning  
**Date:** 2026-11-26  
**Repository:** `token-usage-stats/dsh-usage-stats` (v0.2.0)

## Intent

When inspecting a selected day or date range, let the user choose a model and see which local projects and sessions account for that model's token usage. Preserve the current usage totals and archive behavior. This is a local analytics drilldown, not a session navigator.

## Why

The existing dashboard already supports date ranges, daily/hourly trends, a per-model view, and token buckets. The user wants to explain a model's total by its source projects and sessions, rather than only seeing the aggregate.

## Goals

- Preserve the selected date range while navigating **date range → model → project → session**.
- Group projects by the session log's recorded working directory (`cwd`), not by project-name guesses.
- Render the folder name as the project label and its full working-directory path as secondary information. Different full paths remain distinct even when folder names match.
- Sort project and session rows by the selected model's token total, descending.
- Show the selected model's total per session. Allow expanding a session to inspect input, output, cache-read, and cache-write token counts.
- Allow searching the visible project/session list by the available label and path fields.
- Show recent activity and other counts only where supported by an unambiguous persisted field; label message and turn counts accurately rather than calling them request counts.
- Retain each locally captured session's usage when it is archived, moved, or permanently deleted; source-file disappearance must not subtract it from totals. Do not add an automatic expiry or a new clear-history control in this version. Previously deleted sessions can only be restored where the existing persisted scan state still has their per-file totals; if neither logs nor stored state remain, disclose that the old detail cannot be reconstructed rather than inventing it.
- Keep scanning, aggregation, and display local; do not transmit session paths or usage data.

## Non-goals

- Opening or navigating to an original session.
- Cost or billing estimates, provider pricing, budget alerts, CSV/JSON export, tool-cost analysis, or new live-usage capture.
- Replacing the existing dashboard charts or date-range controls.
- Grouping distinct working directories into one project based on folder name.
- Automatically expiring retained per-session usage records. Keep locally captured usage until the user deliberately clears the plugin's statistics data.
- Recovering exact project/session attribution for data that is absent from both session logs and persisted per-session state before this feature is installed. Where the existing aggregate cache still contains such usage, preserve the known date/model totals in a clearly labeled “historical attribution unavailable” bucket; do not fabricate project or session identities.

## Approaches considered

1. **A — Lightweight drilldown:** Add only the model → project → session hierarchy and token breakdown. Lowest scope, directly meets the request, but offers fewer conveniences for finding entries.
2. **B — Searchable details (selected):** Add the hierarchy, searchable project/session lists, recent activity and accurately named existing counts where available, with usage-descending default ordering. Balances discoverability and scope without introducing uncertain cost accounting.
3. **C — Expanded analytics:** Add B plus cache-hit analysis, export, estimated costs and potentially budget alerts. More capability, but adds price-data maintenance and figures that can diverge from actual bills; broader than the current need.

**Selected approach:** B. The user selected this option after confirming the directory grouping, summary/detail token presentation, sorting, and click-through flow.

## Current-state constraints

- The dashboard currently returns date-level and model-level aggregates; the browser receives `days` and `totals`, not project/session breakdowns (`lib/index.mjs`, `buildCache`).
- The scan state currently stores message count, turn/date counts, daily model usage, hourly model usage, last activity, creation time, and format version. It does not currently retain `cwd` or session ID in its per-file aggregate (`lib/scan-core.mjs`, `newSessionState` and header parser).
- The parser already has the per-session usage buckets needed to derive a selected model's usage over a date range. Preserve event-time attribution: sum only usage events in the chosen date range, even when the same session spans dates.
- Usage is sourced from `assistant/message` event usage, with model resolved per message; streaming chunk usage is not separately counted. Preserve the four disjoint buckets and the current total-token definition.
- The existing file scanner traverses the session tree and removes cached entries whose files are no longer discovered. The user explicitly requires usage to remain after both archiving and permanent session deletion. Persist a per-session usage ledger keyed by the stable session ID in the session header; a missing or moved source file must not subtract an already captured contribution. If multiple files with the same ID exist (including moves/copies), retain one canonical contribution, not a sum; update that contribution from the best available source revision. Keep the recorded `cwd`, model/date buckets, activity metadata, and reliable session label with the retained record. For legacy sessions with no stable ID, use a documented fallback identity and clearly surface limitations.
- New retention begins when this feature first captures a session. For earlier sessions, migration uses current logs, persisted per-session scan state, and the existing aggregate cache. If exact session/project attribution is gone but the aggregate cache still has known date/model usage, preserve that amount in an explicit unattributed legacy bucket; if all sources are gone, report that the historical amount itself cannot be reconstructed. Do not fabricate detail.
- Preserve existing token accounting behavior for parent and child/fork sessions in this change: each distinct session ID continues to contribute according to today's scanner, including any currently counted inherited events. Do not silently deduplicate fork ancestry in only the new detail view or change headline totals as part of this feature. Deduplicate repeated files for the same session ID only. Any future correction to inherited-event billing semantics must update headline totals and detail together as a separate explicit change.
- The dashboard's model visualization can fold tail models into “Other”. Drilldown must bind to a specific model identity; do not silently treat a folded visual “Other” bucket as one model. Use the complete model list or an explicit exact-model chooser.
- Large local corpora already require a cold scan of roughly 20–30 seconds. Do not add all session rows to the initial dashboard response; load detail only when the user drills down, and avoid rescanning on each interaction.

## Proposed user experience

1. User selects any existing date range (including a custom range).
2. User selects an exact model from the model-usage list. Keep the date range unchanged.
3. Show a breadcrumb/back action and a project table. Each row contains folder name, full path, selected-model token total, and session count when derivable. Project rows are ordered by token total descending.
4. Search filters project names/paths without changing the underlying totals. Expanding a project reveals its sessions, also ordered by selected-model token total descending.
5. A session row shows a durable label (title if reliably available from already-read session data; otherwise a stable session identifier/folder fallback), selected-model token total, and recent activity when available. It does not offer an open-session action.
6. Expanding a session shows input, output, cache-read, and cache-write token totals for the selected model and selected date range. Search filters the displayed session list; it does not change the date range.
7. Back navigation returns to the prior level while preserving the selected date range and model. Clear empty, missing-`cwd`, and scan-warning states; use a distinct “working directory unavailable” group rather than dropping usage with no `cwd`.

## Data and implementation boundaries

- Make the retained per-session ledger the authoritative source for both headline aggregates and drilldown data. Store one contribution per stable session ID, including per-date/per-model four-bucket totals, recorded `cwd`, last activity, creation metadata, and a reliable label when available. When a source is present, refresh that ID's contribution from the selected canonical log; when it is missing, keep its last captured contribution. When files move or duplicate, update the same ID rather than creating another contribution. Keep aggregate summary totals reconcilable to the ledger.
- Group with a stable normalized working-directory key. Normalize equivalent separators/trailing separators and apply platform-appropriate path case behavior, while keeping distinct paths separate. Preserve the display path from recorded metadata.
- Keep date filtering based on usage event date, not session creation date or project path. For both summary and detail, use the exact date-key window already selected by the dashboard (including its existing local-date behavior); do not independently recompute “today”, timezone boundaries, or “all” on the host detail endpoint. This feature does not change the dashboard's existing timezone semantics.
- Publish scan results as immutable generations. The current dashboard summary and each on-demand detail response must read the same published generation; a refresh builds a candidate generation without mutating the one currently served, then atomically publishes it when ready. Responses include a generation identifier, and if that generation is no longer available the client reloads the summary before requesting details. Never combine a summary from one scan generation with project/session rows from another.
- Update cache/state schema versioning and migrate old state without silently discarding contributions. Existing per-file contributions that can be associated with an ID should be mapped to it; if older data has no ID/`cwd`, use available logs to rebuild metadata, otherwise preserve numeric contribution where possible and show attribution as unavailable. A cache rebuild must not remove retained ledger entries merely because source logs disappeared.
- Provide a stable session-label fallback; if titles are not in available persisted fields, do not add fragile dependencies on unrelated APIs just to fetch them.
- Preserve the current summary endpoint and initial panel behavior for existing users.

## Data semantics

- Selected-model project/session total = `inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens` for that model's usage events whose existing dashboard date keys fall in the selected date-key window.
- Session expanded breakdown uses the same published snapshot, model identity, date-key boundaries, and disjoint buckets as the summary.
- Message count, turn count, and model-call count are distinct concepts. Only expose a count if its source and label are exact. Do not report existing assistant-message count as request count.
- If an event has no resolvable model, keep it in the existing `other` model bucket; it must not leak into another exact model's drilldown.
- Missing `cwd` must not exclude usage; place it in a separate clearly named project group.
- Each stable session ID contributes once even if multiple source files exist. Distinct child/fork session IDs continue to contribute under the same existing scanner semantics as before this feature; do not make the detail sum differ from the headline total.
- Once captured, a session contribution remains in the statistics when archived, moved, or permanently deleted, and remains across process restarts and cache rebuilds. This version does not add a UI action to clear the statistics ledger.

## Privacy and compatibility

- Continue using the plugin's local session-log reading and authenticated host route. Do not add network access for session/project data.
- Never send absolute working-directory paths outside the local DSH profile.
- Preserve DSH compatibility declarations and existing Web-only client target unless implementation review uncovers a real incompatibility.

## Acceptance criteria

1. For synthetic sessions with multiple models, projects, and dates, the selected model/date-key window yields exact project totals and nested session totals using the same date keys as the existing dashboard.
2. A session spanning selected date boundaries contributes only usage events whose event dates fall inside the selected window.
3. For every project/session, input + output + cache-read + cache-write equals its displayed total; session totals reconcile to project totals, and project totals plus any explicitly unattributed legacy bucket reconcile to the selected-model headline aggregate for the same window.
4. Different working-directory paths with the same folder name remain separate; equivalent path representations do not create duplicate projects under the platform normalization rules.
5. Search, expansion, and back navigation do not change totals or lose the date/model selection.
6. Detail identifies an exact model and does not combine distinct models behind the chart's “Other” visual fold.
7. After a session has been captured, archiving or permanently deleting its source log does not reduce totals or remove its detail, including after process restart and cache rebuild.
8. Moving a session file or encountering duplicate files with the same stable session ID updates one canonical contribution and never doubles it; distinct child/fork session IDs preserve the current headline accounting semantics.
9. A refresh in progress continues to serve one coherent old snapshot; after atomic publication, headline and detail use the new snapshot. A stale detail-generation request reloads the summary instead of mixing data.
10. Legacy migration preserves existing aggregate-cache totals; when only aggregate-only data remains, it appears under an explicit unavailable-attribution group. If source files and all persisted stats are gone, the limitation is disclosed.
11. Old cache/state formats migrate or rebuild without dropping retained usage; missing `cwd`, ID, or label is represented honestly rather than guessed.
12. Initial dashboard payload/performance is not materially worsened; detailed project/session data is fetched on demand from the published snapshot.
13. Existing host scan tests and full acceptance suite pass; add coverage for date/model/project/session reconciliation, archive and permanent-delete retention, moved/duplicate IDs, snapshot consistency, migration, missing fields, and UI navigation.

## Builder decisions

- Exact API route/schema, pagination threshold, and implementation details of path normalization may be chosen by the implementer, provided the above user-visible behavior and reconciliation rules hold.
- Session title source must be verified from existing persisted data. Prefer it when available; otherwise use a stable fallback label without making the session uninspectable.
- Any additional field that cannot be derived with an exact, stable definition should be omitted or explicitly identified as unavailable rather than guessed.

## Calls made so far

- Project identity is recorded working directory (`cwd`), not folder-name merging.
- Project label uses folder name plus full path; full path disambiguates same-name directories.
- The model → project → session path is an explicit click-through that preserves the current date range.
- Lists default to selected-model token usage descending.
- Session rows show total first, expandable four-bucket breakdown second.
- No session-opening action; once captured, session usage remains after archive, move, or permanent deletion.
- B is the selected scope. Cost estimates, budget alerts, and exports remain outside this version.
