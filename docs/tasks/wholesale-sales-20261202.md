# 業販売上と販売先別表

- Task: `task_05e72f21549d9bd9ba`; isolated branch `codex/wholesale-sales-20261202`, release base `ffa9945163b8f530af5e52b624f07d6a9382ce12`.
- Actual implementation routing: root-delegated `gpt-6.1-sol / medium`. Root independently reviewed accounting, main-screen mounting and table changes; accepted 2026-12-02. No Claude or API billing; no successful managed eco run claimed.
- Request: sales donuts followed by 業販売上, selected period, recorded destinations リステージ/トレファク業者間/バッタヤ only, net sales/cost/profit/cost rate, per-market table with total, and daily sales/cost lines. Desktop and iPhone staff PWA.

The existing published analysis captures now include `saleCommission` and minimal per-sale wholesale facts. A version marker keeps old generations in an explicit waiting state. Both main sales screens mount the existing sales donut analysis above wholesale results, pinned to their monthly aggregate generation. No inventory scans are added to page requests. The PWA uses its selected month; desktop also supports the existing analysis period choices and custom dates.

Accounting: saved sale totals less recorded commission once; no guessed rates or quantity multiplication. Saved purchase amounts already represent the sale record's final cost; shipping is not added. Missing amounts remain unknown. Selected JST sales-end dates, deletion and future-date exclusions use the existing immutable generation rules. Zero-sales days show zero; unknown days interrupt their respective line. The table always includes all three destinations plus total; at phone widths it stacks each row.

Evidence outside Git: workspace `artifacts/wholesale-sales-20261202/`.

- `live-source.json`: bounded field projection of 255 matching saved records; actual destination labels verified.
- `reconciliation.json`: Restage 2026-11-27 four lines gross 139,150 less commission 18,090 = net 121,060; cost 10,790; profit 110,270. Trefac 2026-12-02 eight lines saved net 266,926, cost 139,187, profit 127,739; no second deduction. December total matches this eight-line slice; November total 476,079 net, cost 239,340, profit 236,739.
- Dedicated `scripts/verify-wholesale-sales.ts`: net/gross contracts, per-market reconciliation, unknown cost, refunds, JST/day boundaries, saved totals, selected period, future and deleted exclusions, old-generation behavior, publication round trip.
- Existing `verify-sales-inventory-analysis.ts` and publication verification passed.
- Root and mobile TypeScript passed with installed root and mobile compilers respectively.
- `staging-ui.json`, `web-{320,390,1280}.png`, `native-{320,390,1280}.png`: six local staging checks passed using actual result components. Period change and native short-period day selection reset verified, no horizontal overflow or page exceptions. Physical iPhone not operated.
- Production release and refreshed-generation verification follow in external completion evidence.

Business records and external marketplace listings are untouched by this feature. Aggregate regeneration uses the existing scheduler after deployment.
