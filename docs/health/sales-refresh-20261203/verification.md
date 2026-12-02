# Sales refresh verification — 2026-12-03

Task: task_9da1ca7bf8d2614256. Isolated branch codex/sales-refresh-20261203, base production 6edc3ed9. Primary implementation/review Codex; no Claude/API billing or claimed eco run.

- Removed only sales summary card, quantity band toggle and sales donuts. Existing KPI, month/period selection, inventory/SKU charts preserved.
- Wholesale daily sales/cost paired bars use a shared currency baseline/scale; negative refunds, known zero and unknown remain distinct. Web daily table and native date stepping expose exact figures.
- Native home admin entries open existing sale management/invoice Web routes; PC navigation retains both existing entries.
- Daily purchase costs and month-scoped goals mounted below sales, independently of sale existence. Goal persistence uses conditional revision + audit; read-only users cannot save.

Checks executed:
- Web and mobile TypeScript: passed.
- `scripts/verify-sales-refresh.ts`: passed common scale, paired geometry, negative refund, null versus zero, preserved inventory/purchase charts.
- Daily purchase focused verifier: passed month/history, sale/split/import deduplication, JST, returns, unknown quantity/cost, version gate.
- Existing analysis and publication verifiers: passed independently by purchase worker/reviewer.
- Goal/store tests: four passed (derive any field; unknown/zero/invalid division; normalized inputs; month scope/CAS/audit).
- Browser preview: 19 regression tests plus two wholesale paired-bar tests passed across widths 320/390/768/1280 and actual native components rendered by React Native Web; native home actions, tabs, product return, inventory/SKU, acquisition charts checked.
- Actual Next protected-page fixtures: three passed (390 and 1440 viewport; KPI/sections/nav; goal calculation and invalid divisor). Tests used synthetic auth/data only; no customer writes.

Local environment limits:
- Full local Next production build stopped during repeated Google Font download timeouts; no successful local production build is claimed.
- Metro production JavaScript bundle compiled; Windows junction dependency asset paths prevented local Expo export artifact copying. Clean Amplify Linux build must pass before deployment is accepted.
- Windows security quarantined existing unrelated scripts/qa/inventory-edit-ui/empty.cjs; its deletion is excluded from this change.
- Browser tests emulate devices; real iPhone verification is not claimed.

Independent final reviewer approved all source, including real home links and goals allowing cost rates above 100%.

Production release and post-deploy read-only verification are recorded separately by the release owner. Aggregate refresh, if needed, is the authorized publication of computed data; no inventory, purchase or goal business records are changed by verification.
