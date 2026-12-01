# Wholesale usability — 2026-12-02

- BELLO task: `task_15c46ed2472d190921` (Orchestrator add-task).
- Base: `3b867eb3`; isolated branch `codex/wholesale-usability-20261201`, worktree `E:/bello-worktrees/wholesale-usability-20261201`.
- Assigned and actual implementation worker: desktop Codex `gpt-6.1-sol / medium` (parent's explicit route). No managed eco run executed or claimed.
- Scope: wholesale web and native UI feedback, synthetic local staging/fixtures only. No live inventory, EC, authentication, billing or infrastructure mutations.

## Observed usability problems and changes

- Invalid quantities previously disabled submission without explaining why. Both views now show the permitted integer range beside each editable quantity and a warning beside submission. Invalid selections no longer display a seemingly valid total cost.
- Full quantity and partial quantity effects now appear at the input before confirmation. The web footer includes selected units as well as records.
- Saving previously left the web action label unchanged. Web now shows processing feedback and busy state; native shows a spinner and persistent save/result/error feedback beside submission.
- Historic results previously preceded the actionable list. They remain accessible below the list, without duplicating web history. Native current outcomes precede historical results.
- Web confirmation focuses Cancel, traps Tab within its actions, supports Escape and returns focus to the original trigger.
- Updated the old mobile browser fixture's stale retail-count wording and its obsolete expectation that a successful internal-only split must leave an EC pending lock. It now asserts the parent remains selectable, as intended since 3b867eb3.

## Verification

- `node mobile/test/wholesale-selection-ui.cjs`: passed, Chromium 390x844; actual 44px touch targets, invalid partial amount explanation, exact quantities, cancel/no save, internal split residual availability, unknown/mixed receipts and exact retry, no external requests or horizontal page overflow.
- `node scripts/qa/wholesale-recent-ui.cjs`: passed, original seven selections, receipt-only import, no business saves, current category/detail navigation and 390px layout.
- `node --import tsx --test mobile/test/wholesale.test.ts lib/listing/wholesaleRecovery.test.ts`: 23 passed.
- `node --import tsx --test scripts/verify-wholesale-save.mjs scripts/verify-wholesale-resume.mjs scripts/verify-wholesale-request-first.mjs`: 33 passed, preserving inventory-only/immutable receipt boundaries.
- Root and mobile `npm run typecheck`: passed. Root initially lacked ignored `amplify_outputs.json`; copied existing prior-worktree configuration locally and reran successfully.
- Targeted Next lint: passed with existing image-optimization and recovery-effect dependency warnings. `git diff --check`: passed.
- Synthetic browser artifacts: `artifacts/wholesale-selection-review`, `artifacts/wholesale-recent-review`, independent review evidence under `artifacts/wholesale-independent-review` (untracked local evidence).
- Independent QA/review and release results are recorded below when complete. Browser emulation is not physical iPhone validation. Parent release task owns any remote staging/deployment; no remote deployment claimed here.

## Independent review / local staging result

- Independent Codex QA/review: PASS, no remaining blocking findings. Final source exercised in real headless Chromium with synthetic ports at 320, 390 and 1360px, web and react-native-web.
- Reviewer caught duplicate web historical records, result ordering, and an unselectable unknown-quantity input that misleadingly offered a 1〜0 range. All were corrected, and the reviewer reran final cases successfully.
- Checks: invalid amount blocking and correction/effect, cancellation without write, web modal focus/Tab/Escape, immediate delayed-save feedback, one exact submission, split inventory link, no horizontal page overflow and no external requests. Unknown-quantity fields are disabled without an invalid-state warning.
- Web action feedback: 43/42/45ms at 320/390/1360px; native 74/58/60ms. Native selection: 59/42/74ms. These are local synthetic-browser observations. End-to-end fixture completion around 1.4s contains a deliberate 900ms fake response delay and polling overhead and does not measure backend latency.
- Evidence: `artifacts/wholesale-independent-review/web.json`, `native.json` and web/native screenshots for each width. Local synthetic staging passed. Physical iPhone and remote deployment remain outside this worker's verification; parent owns release delivery.
