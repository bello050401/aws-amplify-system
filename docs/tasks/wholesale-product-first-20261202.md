# Product-first wholesale screen — 2026-12-02

- BELLO task: `task_b4ed9cdfbba21f0a02`, registered through Orchestrator add-task.
- Base `775a3424`; branch `codex/wholesale-product-first-20261202`; isolated worktree `E:/bello-worktrees/wholesale-product-first-20261202`.
- Implementation: desktop Codex `gpt-6.1-sol / medium`, explicit parent route; no managed eco-run claimed.
- User screenshot showed no product in first viewport with previous receipt, repeated notices, warning exclusions and large sticky footer.

## Changes

- Native starts with product count, compact refresh, a collapsed information control and sorting/selection, followed by product cards.
- Introductory text, warnings, excluded counts, formatted Japan-time check date and detailed notices are behind “表示・連携情報”. Raw ISO timestamp is no longer displayed.
- Previous selected records and historical server receipts remain below products.
- Footer contains one compact state/total and one action. A pending receipt appears once, with the existing identical-request result-check action. Removed repeated recovery messages and explanatory paragraphs from footer.
- Web information is collapsed; pending receipt is a single block without a second disabled footer operation. Core confirmation explanation remains at confirmation.
- Receipt identity, locking, durable recovery, save controller and external-service boundaries are unchanged.

## Developer checks

- Root and mobile typecheck passed; targeted web lint passed with existing image and recovery-effect warnings.
- Mobile selection browser fixture passed; recent seven-selection web/mobile fixture passed; 23 mobile controller/recovery tests passed.
- `git diff --check` passed.
- No business/live data writes. Release push is specifically authorized by parent after independent review; deployment evidence to follow.

## Independent screenshot/recovery verification

- Independent Codex review: native first-viewport PASS at320/390px with80px bottom navigation reserved. Mixed original7receipt(3saved+4unknown), original4all-saved and original4(3saved+1unknown) cases passed.
- Product title starts at y287; full title ends y353 at320px and y331 at390px, before any scroll. Reviewer and implementer visually inspected320px screenshot. Compact footer ~85px; one recovery message and one44px action; no page overflow.
- Expanding details exposes29 excluded +9 ambiguous counts; original previous items remain reachable below products. Refresh/load make zero business saves; recheck submits exact original ordered request once and clears the same receipt once.
- Reproducible synthetic test: `node scripts/qa/wholesale-product-first-ui.cjs`. Evidence `artifacts/wholesale-screenshot-independent/first-320.png`, `first-390.png`, `result.json`. Native uses react-native-web, not physical iPhone.

- Final root typecheck passed after moving current web outcomes below products; targeted lint retains only the same two pre-existing warnings. Independent native screenshot gate is complete. Independent web visual follow-up runs concurrently with release; no known blocking source findings remain after outcome relocation.
