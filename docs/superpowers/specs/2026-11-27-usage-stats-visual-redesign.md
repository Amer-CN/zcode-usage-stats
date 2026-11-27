# Usage stats visual redesign — workbench + editorial scale

**Status:** Approved direction (user picked the recommended direction: “B 打底，借 A 的大数字/标题气质”)  
**Date:** 2026-11-27  
**Scope:** client visual layer only (`build/body.js` markup grouping + `build/panel.css`); no data, API, interaction, retention or privacy changes.

## Intent

The 0.2.0 dashboard reads like a monitoring dump: the page title is smaller than the numbers, five top metrics and six window metrics carry equal weight, every section is separated by a hairline on a flat background, and the new drilldown looks like a debug list. The redesign gives the page a clear hierarchy and a surface system without changing what it does.

## Direction

Modern workbench (cards, one accent, familiar controls) with the editorial temperament borrowed for scale: a strong page title, oversized KPI numbers, and section titles that read as headings rather than labels.

Rejected alternatives: an editorial paper-style layout (A) as the whole world — characterful but low density and requires rethinking the dark theme; a precision-instrument layout (C) — sharp but the smallest type and coldest tone hurt long reading.

## Visual system

- Dark: page `#0B0D10`, card `#14171C`, border `#2E343E`, ink `#E8EAED`, muted `#9BA1AB`, faint `#6E7480`, accent `#6E8BFF`.
- Light: page `#F5F6F8`, card `#FFFFFF`, border `#C9D0DA`, ink `#14161B`, muted `#5F6672`, faint `#7A828E`, accent `#2F5FD0`.
- Data colors: the existing six model colors and four ordinal heat levels are kept (they are the identity system); only their surrounding surfaces change. Contrast floors: body ≥4.5:1, secondary ≥4.5:1, faint/quiet ≥3:1/1.2:1 by rule, category ≥3:1, ramp monotonic.
- Shape: cards 16 px radius, controls 8–11 px, 1 px borders, no drop shadows; one soft accent wash on KPI cards.
- Type: system sans, tabular numerals. Page title 30 px / 680; KPI value 27 px / 660; window readout 18 px; section title 16 px / 650; labels 11 px; body 13 px / 12 px.

## Layout

1. **Hero** — page title, one-line privacy subtitle, range control at the right (wraps under the title on narrow screens).
2. **KPI row** — 累计 Token is the two-column hero number (38 px); 单日峰值 / 最长会话 / 当前连续 / 最长连续 are four secondary cards.
3. **Window strip** — one card with six readouts: 窗口 Token / 活跃天数 / 日均 / 会话累计 / 消息累计 / 最常用模型.
4. **Chart areas** — 活跃分布 is a calendar band between two rules (not a card); 用量趋势 and 模型用量 are cards. The model list carries a tinted share bar proportional to each model's percentage. Charts keep their existing SVG drawing and scale to the container width.
5. **Drilldown card** — breadcrumb/back, search, project/session rows, four-bucket expansion, paging; row hover and spacing make it read as a table.
6. **Update bar and footer** keep their behavior, restyled to match.

Responsive: 5-column KPI and 6-column window strip at ≥980 px; 3 columns at 980–681 px; 2 columns at 680–421 px; 2 tighter columns at ≤420 px. Cards lose padding and radius step-wise; the range control becomes full-width and the drill search takes its own line.

## Non-goals

No new metrics, no chart redesign, no interaction changes, no copy changes beyond the hero subtitle, no new dependencies, no version/release change, no profile or package edits.

## Verification

- Existing acceptance gates must stay green: `node tests/usage-core.cjs`, `node tests/host-scan.cjs`, `node tests/drilldown-ui.cjs`, `bash tests/acceptance.sh` (28 checks), assembled `lib/client.js` byte-identical to `build/client.new.js`.
- Update `tests/contrast.cjs` to the new palette values (thresholds unchanged).
- Render previews at 1280 / 900 / 620 / 410 / 320 in both themes for visual inspection; check no `NaN`, no horizontal overflow at 320, and that the drilldown rows stack at narrow widths.

## What was left to the builder

Exact card paddings, hover treatment, the soft accent wash, and the breakpoints above; the hero subtitle copy (“全部数据留在本机 · 按日期、模型与项目追溯”).
