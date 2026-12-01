# Wholesale inventory-only implementation — 2026-12-01

- BELLO task: `task_88c1c10395dd1cabd6` (registered with Orchestrator `add-task`).
- Base: fetched `origin/claude/inventory-management-system-5vbvc7`, commit `b0ab78a8`.
- Isolated branch/worktree: `codex/wholesale-internal-20261201`, `E:/bello-worktrees/wholesale-internal-20261201`.
- Actual implementation worker: Codex `gpt-6.1-sol`, `medium`, explicitly selected by parent. Execution used a desktop-delegated worker; no managed eco run was executed or claimed successful.
- Scope: local source changes and deterministic synthetic tests. No deployment, live inventory migration, external EC mutation, reversal, billing change, or production data write was performed by this worker.

## Acceptance and resulting behavior

Wholesale changes internal inventory only. Selecting the whole quantity, including one unit, appends the wholesale category and preserves all current selling categories and external listings. Selecting part of the quantity splits internal stock transactionally, preserves the retail parent's listings and quantity-independent fields, and creates a wholesale child without external product ownership. The split parent records `INTERNAL_ONLY`; no EC quantity job or locks are created.

Every new request retains the complete ordered selection before inventory writes. Version and snapshot fences, categories, actor authorization, history, exact retry receipts and count-cache invalidation remain in place. Historic split receipts reconcile their existing internal result without duplicating stock.

Historic external-stop finish receipts are retained and reported as unknown requiring evidence review. They never authorize new external work or a replacement internal operation. Resume, direct wholesale finish, direct Yahoo wholesale cancellation, the generic Yahoo adapter's wholesale purpose, quantity enqueue, persisted quantity execution, scheduled drain, Mercari wholesale adapter, eConveni wholesale adapter, and the HTTP wholesale stock-only method cannot send writes. The scheduled drain returns zero without touching old jobs. Existing jobs, markers and uncertain ownership locks remain intact; this change does not assume an unsent or reversed outcome. Old pending quantity markers remain visible as requiring manual result verification. Those markers have no guard in the general inventory editing path.

## Verification

All fixtures use synthetic data and no live service credentials or writes.

- `node --import tsx --test scripts/verify-wholesale-save.mjs scripts/verify-wholesale-resume.mjs scripts/verify-wholesale-request-first.mjs lib/listing/wholesaleRecovery.test.ts`: 38 passed.
- `node scripts/with-server-only-stub.cjs scripts/verify-stock-split.ts`: 23 passed; conserved quantities/cost, history/category atomicity, duplicate and concurrent requests, failed writes and photo cleanup.
- `node --import tsx --test scripts/verify-wholesale-finish-server.mjs scripts/verify-wholesale-yahoo-stop.mjs`: 3 passed; retired finish and Yahoo entrypoints load no external writers, make no writes and preserve receipts.
- `node scripts/with-server-only-stub.cjs scripts/verify-wholesale-quantity.ts`: 3 passed; old queue states/targets unchanged for normal and reconciliation calls, new enqueue rejected, scheduler inert.
- `node scripts/with-server-only-stub.cjs scripts/verify-wholesale-stock-adapters.ts`: 4 passed; direct adapters refuse and the HTTP stock-only path performs no remote read/send.
- `node --import tsx --test scripts/verify-wholesale-recent.mjs`: 7 passed.
- `node scripts/qa/verify-automatic-yahoo-stop-runtime.cjs`: passed; existing separately authorized automatic sale stop regression fixtures plus explicit wholesale-purpose rejection, with no receipt or remote changes for wholesale.
- Direct-adapter test used optional dependencies from `NODE_PATH=E:/bello-qa-v22/wholesale-internal-deps/node_modules` after an initial shared-dependency failure (`parse5` missing). No package/lock changes made.
- Independent Codex review reported no actionable backend defects and independently passed 33 save/resume/request-first tests. Its unused-import comment was resolved by changing retired adapter imports to type-only and removing account/credential imports.
- Staging, build/type checks, UI validation and delivery state are owned and recorded by the parent release task. This backend record does not claim staging was deployed or validated.
