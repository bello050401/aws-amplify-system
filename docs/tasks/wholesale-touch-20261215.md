# Wholesale touch selection — 2026-12-15

- BELLO Orchestrator task: `task_9ea409e660fbd495cc` (registered by parent).
- Base: `0ccf9bd0`, latest fetched `origin/claude/inventory-management-system-5vbvc7`.
- Isolated branch/worktree: `codex/wholesale-touch-20261215`, `E:/bello-worktrees/wholesale-touch-20261215`.
- Implementation and independent review: separate parent-dispatched Codex workers, both `gpt-6.1-sol / medium` (confirmed by parent dispatch). No managed eco execution or staging deployment is claimed here.

## Request and acceptance

The iPhone wholesale screen showed an outlined square becoming selected text while an older unresolved receipt locked all selection controls. Available rows must respond to the first tap, without dropping the original receipt or replaying an old mutation automatically.

## Change

- Render the checkbox and checkmark as bordered views inside the existing 44×48 touch target; no selectable checkbox text glyph remains.
- Permit the first tap on an unrelated eligible row to load fresh stock, verify the same account/edit permission, then archive and read back the complete original request/results before clearing the active local slot. The tap selects only the fresh row and performs no business save.
- Preserve archived receipt identities across app restart and expose an explicit same-request result confirmation action when the new draft is empty. Unknown or missing outcomes block the overlapping inventory IDs in individual selection, select-all, refresh and the save boundary. Terminal failed/saved/already outcomes follow normal fresh eligibility.
- Explain why unresolved rows are disabled. Disable clear while an active receipt is retained. Archive/storage/account failures preserve the active receipt and do not submit a new business mutation.
- Keep existing server idempotency, conditional inventory updates and external-service boundaries unchanged.

## Verification

- `node --import tsx --test mobile/test/wholesale.test.ts lib/listing/wholesaleRecovery.test.ts`: 26/26 passed.
- `npm run typecheck --prefix mobile`: passed.
- `node mobile/test/wholesale-selection-ui.cjs`: passed at 390×844 with touch enabled. Checks include first-touch archival without save, blocked unresolved IDs, no checkbox text glyph, and exact archived retry identity.
- `npm run export:web --prefix mobile`: passed; final main bundle `index-437395107682b9c2f617c38299d7599a.js`. Initial export exposed a Windows cross-drive dependency-junction font-path problem; materializing the local vector icon package resolved the environment issue without a source/config change.
- `git diff --check`: passed.
- Independent Codex reviewer inspected the final selection/recovery paths and independently verified the outcome status matrix; no blocking finding remained.
- Synthetic browser evidence: `artifacts/wholesale-selection-review/result.json`, `mobile-touch-selected-390.png`, `mobile-touch-archive-390.png`. Physical iPhone verification and deployment are pending parent delivery. No production data was changed.

The unrelated missing `scripts/qa/inventory-edit-ui/empty.cjs` was left untouched and excluded from this change.
