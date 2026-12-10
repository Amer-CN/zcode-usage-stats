# Compact Ranking Pagination Implementation Plan

> **For agentic workers:** Implement this plan inline with a test-first cycle.

**Goal:** Reduce the vertical footprint of the ranking card's “查看更多排名” action while preserving its visibility and accessibility.

**Architecture:** Mark the ranking view separately in `Drilldown`, render its pagination action as a borderless, right-aligned button, and tighten only the ranking card's list/footer spacing. Project and session detail pagination keeps its existing button treatment.

**Tech Stack:** Self-contained React IIFE, hand-written CSS, Node.js harness tests.

**Spec:** Approved direction in this conversation, aligned with `dsh-usage-stats/.impeccable/surfaces/build-body-js.md`.

## Global Constraints

- Edit frontend sources in `build/body.js` and `build/panel.css`, then regenerate `lib/client.js` with `node build/assemble.cjs`.
- Preserve a 36px minimum action height and visible keyboard focus.
- Leave project, model, and session detail pagination behavior unchanged.

## Review Focus

- Ranking view keeps “查看更多排名” visible, right-aligned, and scoped to a compact footer.
- Detail views retain their existing “加载更多” button styling.
- Existing loading, error, and exhausted-pagination states continue to govern whether the action appears.

### Task 1: Compact the ranking pagination action

**Files:**
- Modify: `dsh-usage-stats/tests/drilldown-ui.cjs`
- Modify: `dsh-usage-stats/build/body.js`
- Modify: `dsh-usage-stats/build/panel.css`
- Generate: `dsh-usage-stats/lib/client.js`

- [x] Add a regression test for ranking-only compact action styling and verify it fails before implementation.
- [x] Add the ranking-specific class and light button treatment, then tighten the footer and card-bottom spacing without changing detail pagination.
- [x] Assemble the client and run `node tests/drilldown-ui.cjs` and `bash tests/acceptance.sh`.
