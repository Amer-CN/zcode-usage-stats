# Usage stats UX follow-up — titles, remembered range, auto refresh, back navigation

**Status:** Approved by user on 2026-11-29  
**Scope:** `lib/index.mjs` / new title helper, `build/body.js`, `build/panel.css`, generated `lib/client.js`, tests and README. No release, push, profile, package or dependency changes.

## 1. Session names and copy interaction

### Data source

DSH conversation titles live in the host storage, not in session logs:

```text
<DSH_HOME>/storages/session_projcache/sessions/<candidate>.json
```

The generated title is `record.rows.title.val`. If absent, use `record.rows.titleInput.val.first.text` as a short fallback. If both are absent, keep the stable session ID.

The host reads titles only for the IDs in the current 50-row session page and adds:

```json
{
  "sessions": [/* existing rows */],
  "titles": {
    "session-abc": "本次任务简报：修复连接池泄漏"
  }
}
```

No per-row HTTP requests. Missing, malformed, oversized or unsafe title files silently resolve to no title; usage data is unaffected. For compatibility with both observed DSH filename forms, the host tries the exact ID, then the `session-` prefixed/stripped variant, in that order.

### Interaction

- The session row shows the title when available, otherwise the existing label or ID.
- Hover or keyboard focus on the name opens a small tooltip containing the title and full stable ID.
- Clicking the name copies the stable ID to the clipboard, closes the tooltip, and shows an inline “已复制” status for 1600 ms.
- The existing “查看明细” button remains separate and unchanged.
- Clipboard failure does not show a false success message.
- Search continues to match the existing label / ID / path contract; title search is not added in this scope.

## 2. Remembered date range

- Storage key: `zcode-usage-stats:range:v1`.
- First use defaults to **今天**.
- Every successful range change stores `{ id }`, or `{ id: "custom", from, to }`.
- Dynamic presets (“今天”, “昨天”, “近 7 天”) are recomputed from the current local date on each mount.
- Custom dates restore exactly, including the custom date inputs.
- Unknown IDs, malformed JSON, invalid custom dates, inaccessible storage and quota errors fall back to today without breaking the panel.

## 3. Automatic refresh with non-blocking bubble

- Mounting the panel calls the existing summary loader with `force=true`.
- The loader publishes the first valid snapshot immediately, even when `refreshing=true`, then polls every 1200 ms until the new generation is published.
- First install still shows the existing skeleton and scan progress because there is no old snapshot to display.
- While `loading && data` is true, show a fixed bottom-right bubble:

```text
正在获取最新统计数据…
当前显示上次结果
```

- The bubble has `role="status"`, does not capture pointer events, and has no minimum display duration. Fast updates may only flash.
- New data replaces the old snapshot and the bubble disappears. The manual refresh button remains.
- If the snapshot generation changes while the user is drilling down, reset project/session caches and pagination to the first page of the new generation; never mix generations.
- No periodic timer runs after the panel is idle. Only the open-panel refresh and existing manual refresh trigger scans.

## 4. Back button visual adjustment

Replace the bordered ghost-button capsule with a lightweight text link:

- SVG left arrow + “返回模型” / “返回项目”.
- Transparent background, no border, muted default text.
- Cobalt accent on hover; visible 2 px focus ring.
- Same `onBack` behavior and aria-label as today.
- Mobile touch target at least 44 px high.

## Non-goals

- No model-card album work.
- No new metrics or changes to token accounting.
- no session-open navigation.
- No title-based search.
- No CDN, new runtime dependency, package/lock/profile edits.
- No push, tag, version bump or release.

## Acceptance

1. A real `session_projcache` title appears in the session list; hover/focus shows title + full ID; click copies the exact ID and dismisses the tooltip.
2. Missing title falls back to first-message excerpt, then ID.
3. First mount selects today; yesterday and custom ranges survive remount; corrupt storage falls back safely.
4. Opening the panel shows old data immediately when available, displays the update bubble, then swaps to the new generation and removes the bubble.
5. A fast refresh does not leave a stale bubble; reduced-motion disables spinner animation.
6. Generation changes during drilldown reset to first page and use the new generation.
7. Back control is a borderless text link with arrow, accent hover, keyboard focus and mobile touch target.
8. `usage-core`, `host-scan`, title tests, `drilldown-ui`, acceptance, artifact identity and `git diff --check` all pass.
9. Browser verification at 1280 and 390 px in both themes: no horizontal overflow, tooltip/bubble readable, no blocked interaction.
