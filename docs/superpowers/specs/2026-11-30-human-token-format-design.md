# Human-readable token formatting

**Status:** Approved by user on 2026-11-30  
**Scope:** client display only (`build/body.js`, generated `lib/client.js`, tests, README). No host/API/accounting changes.

## Intent

Token usage should be understandable at a glance. Users should not need to count digits, parse long raw numbers, or hover to discover a second unformatted copy.

## Display contract

All token quantities use one formatter:

| Input | Output |
|---:|---:|
| `0` | `0` |
| `0 < n < 1` | `<1` |
| `999` | `999` |
| `1234` | `1,234` |
| `9999` | `9,999` |
| `10000` | `1万` |
| `12345` | `1.23万` |
| `99999999` | `1亿` |
| `100000000` | `1亿` |
| `22341000000` | `223.41亿` |
| `223410000000` | `2234.1亿` |
| `1000000000000` | `1万亿` |

Rules:

- Below 10,000: exact integer, with thousands separators only for short numbers.
- 10,000–99,999,999: 万.
- 100,000,000–999,999,999,999: 亿.
- 1,000,000,000,000+: 万亿.
- At most two decimal places; trim trailing zeros.
- Round first, then promote units if rounding crosses a boundary (`99,999,999 → 1亿`, never `10000万`).
- Positive fractional averages below 1 display `<1`; zero and invalid values display `0`.
- Token suffix remains `tokens` where the UI already has it; no new suffix is added to compact KPI/list values.
- Percentages, dates, durations, session counts and message counts keep their existing semantics.

## Coverage

Replace token-number output in all of these, including hidden/collapsed/tooltip paths:

- Summary KPI values and exact-value sublabels.
- Window Token and daily average.
- Heatmap peak label and hover body (daily/weekly/cumulative).
- Trend Y-axis, peak label, hover total and per-model rows.
- Donut center, hover body, model rows and folded child rows.
- Project and session totals, including native `title` attributes.
- Expanded session input/output/cache-read/cache-write buckets.
- Any aria-label or other user-facing string that contains a token quantity.

Do not show raw long token numbers in tooltips as an escape hatch.

## Approaches considered

1. **Unified Chinese compact formatter everywhere (chosen).** One source of truth, consistent across charts/tables/tooltips, matches Chinese UI and the user's examples.
2. Compact primary value plus raw exact value in tooltip. Rejected because it still exposes the long number the user explicitly does not want.
3. Locale compact notation (`1.2M`, `223.4B`). Rejected because Chinese 万/亿 is immediately clearer for this audience.

## Acceptance

- Boundary tests cover every unit transition, rounding promotion, trailing-zero trim, fractional average and invalid input.
- Rendered-output tests prove representative large values are compact in visible text and `title`/aria attributes.
- A source audit fails if any token display call still uses the old raw formatter.
- Existing 29 acceptance checks remain green; new formatter/display checks are added.
- Generated `lib/client.js` matches `build/client.new.js`.
