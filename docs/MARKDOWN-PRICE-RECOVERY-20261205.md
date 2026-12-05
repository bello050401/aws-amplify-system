# Markdown price recovery — 2026-12-05

Task: `task_aece4ca7704a26d2cc`. Isolated branch `codex/markdown-price-recovery-20261205`, base production commit `065646b6d5a3cdb0db5fe2d7965c15d9a3ed4a99`.

## User flow

1. A stale catalog displays a prominent update/revalidation step. Only an explicit click calls the existing catalog refresh action; loading the page never refreshes or queues all products. Failed refresh stays blocked.
2. The user selects products from the refreshed, revalidated list and requests their authenticated current prices. Existing role, inventory-version, snapshot, binding and busy-target guards remain.
3. The screen waits for evidence from each actual queued or joined read generation. It polls reads only, never re-enqueues while checking results. Waiting is bounded to about three minutes; the result-check button resumes read-only polling. Changed inventory clears selection. Conflicting generations return a deliberate refusal, not a false receipt.
4. Each successful channel displays its current observed price even if another channel failed. Matching but expired observations appear separately as timestamped past prices. The selected row offers a reference-only calculation using verified prices, past prices, and an explicitly entered bound public Mercari price. Missing values remain unknown. These calculations do not authorize price changes.

The actual staff-app Web link explicitly opens this update → price check → waiting → trial flow. Web UI testing covers desktop and iPhone-sized viewports; no physical iPhone run is claimed.

## Safety and diagnostics

- Actual price changes still require verified fresh prices for every active target, valid integer changes, final review and explicit terms acceptance. Public/past/reference prices never enter that authorization path.
- Mercari diagnostics distinguish expired connection, authentication refusal, missing configuration, confirmed shop mismatch and unverified/network outcomes. Only known deliberate request-refusal messages are serialized to the client; unexpected errors remain redacted by Next.
- Independent Sol/medium review found two P2 issues (receipt-generation race and unverified-shop misclassification); both were repaired, tested and re-reviewed without remaining P1/P2 findings.
- Narrow Terra/low read-only production worker audit at 2026-12-05 07:07 UTC: one-minute schedule enabled, Lambda active, four hourly invocation buckets 61/60/60/61 with zero errors, active read jobs 0, completed reads 255 all indexed, active price jobs 0, global lock released, latest recorded run 150 ms. Bounded error/timeout log searches were empty. This snapshot proves no current backlog or scheduler failure; it does not establish authentication health. Other queues precede markdown in the worker, so contention remains a possible rather than demonstrated cause.

## Verification

- 50 focused tests pass: server/action, actual adapter status mocks, price calculations, selected-generation progress, queue deduplication/recovery, authorization and mutation guards.
- 15 actual Web component browser cases pass at 1440/390/320 px: partial success, all-channel success, refresh failure, inventory change, timeout/resume. Only the selected ID is requested and zero price sends occur.
- Actual StaffApp preview navigation passes at 320/390 px with the Web destination intercepted locally.
- Clean production mobile export passes. Local production Web build uses the existing font-only fixture; cloud normal-font build is required before final delivery.
- No production catalog refresh, authenticated marketplace price request, Lambda invocation, sync, credential change, price update or business-data mutation was performed by implementation/QA. Direct delegated work is recorded; no managed eco run is claimed.

Evidence is under `artifacts/price-recovery/` in the isolated worktree and the desktop task folder `artifacts/markdown-price-recovery-20261205/`. Worker-audit evidence is preserved in the prior worktree's `artifacts/markdown-read-worker-20261205/`.
