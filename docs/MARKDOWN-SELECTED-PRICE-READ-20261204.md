# Selected authenticated markdown price reads — local verification 2026-12-04

Base: production remote branch `claude/inventory-management-system-5vbvc7`, verified by `git ls-remote` at `a0ba996f76918f525b89e26c0979b3ea02dd522b`. Canonical local checkout was older and was not used as the repair base.

Isolated branch/worktree: `codex/markdown-selected-auth-read-20261204`, `E:/bello-worktrees/markdown-selected-auth-read-20261204`.

Opening/reloading the markdown table still requests no authenticated observations. An explicit desktop selection can now request read-only authenticated observations for up to 50 linked, fresh, non-busy Yahoo-active inventory items, even before verified prices exist. Verified access and ADMIN/EDITOR role, inventory updatedAt, catalog version/TTL, binding consistency and busy-target checks precede queue insertion. Existing durable read generation deduplication and price-write authorization/freshness gates remain unchanged. No wake invocation is added; the existing scheduled worker handles durable jobs.

Verification:
- `node --test lib/listing/markdownServer.test.mjs`: 3/3 passed.
- `node --test lib/listing/markdownPublicServer.test.mjs`: 3/3 passed.
- `node scripts/qa/run-verify-with-server-only-noop.cjs --test scripts/qa/verify-markdown-queue.ts lib/listing/markdown.test.ts lib/listing/markdownAdapters.test.ts lib/listing/markdownPublic.test.ts`: 31/31 passed.
- `node node_modules/typescript/bin/tsc --noEmit --pretty false`: passed. Initial attempt lacked ignored outputs/generated masters/mobile dependencies; existing local files/dependency junctions restored these. No dependency installation or charges.
- `node scripts/qa/markdown-selected-price-read-mock.cjs`: passed in local Playwright mock: zero initial reads, only explicitly selected inventory ID submitted, price input remains disabled, zero mutation sends. Screenshot: `artifacts/selected-price-read/desktop-mock.png`.
- Independent gpt-6.1-sol / medium review: no actionable findings; separately ran server tests 3/3.
- `git diff --check`: passed.

This is local mock staging only. No production deployment, business-data write, live external price read, sync, billable service invocation or API-billing switch was performed. Existing authentication failures still remain explicit; this change provides the missing request path and does not repair expired marketplace credentials. A managed eco execution was not claimed.

Release follow-up:
- Registered existing delegated work and checkpoints as `task_afeec5d03d21dbf1b8` in the established BELLO Orchestrator state. Registration occurred after implementation because the correct state path was supplied later; no managed eco execution is claimed.
- Staff app's existing Web link now explicitly names authenticated and public prices. Actual StaffApp preview navigation passed at 320/390px, with destination intercepted locally and no external business operation.
- Follow-up independent gpt-6.1-sol/medium review passed.
- Local production Web build passed using the existing font-only fixture after external font retrieval stalled. Cloud build must verify normal font retrieval.
- Clean staff production export passed after replacing a cross-drive shared dependency junction with a local dependency install. The junction was preserved under an alternate name; unrelated Defender removal of `scripts/qa/inventory-edit-ui/empty.cjs` was excluded.
