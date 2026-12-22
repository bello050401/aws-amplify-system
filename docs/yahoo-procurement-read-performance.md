# Yahoo procurement Gmail read performance

Task: `task_26cb511696b4ba23f5`

The purchase-notice reader authenticated a new Gmail reader for each eight-message server action. The browser stopped on rate-limit errors and required manual continuation. Gmail requests themselves were paced, but authentication, locking, state reads, and browser/server round trips repeated for every small batch.

The revised reader processes up to24 notices within a10-second loop budget, preserving the500ms Gmail request spacing and a20-second reader deadline. In the paced synthetic138-notice case, read actions fall from18 to7 while all138 distinct notices are still fetched exactly once. This is a round-trip reduction, not a claim about measured production wall-clock time or Gmail quota increases.

On a Gmail rate limit, the Yahoo flow stops requesting immediately and saves the completed prefix plus the next allowed retry time. It honors Retry-After and exponential backoff. The browser resumes from that persisted point, with at most five automatic waits and120seconds total scheduled waiting. Longer or persistent limits still require later manual continuation; authentication failures are not retried as quota errors. Other Gmail reader callers retain bounded retry behavior for short limits.

The change does not register inventory, modify purchase amounts, or weaken authentication. Tests use synthetic messages and mocked AWS/Gmail responses only. Production Gmail performance and a deployed UI remain unverified until an approved deployment.

Implementation and independent review used Codex `gpt-6.1-sol`, medium effort. Orchestrator intake and execution checkpoints are recorded; its background service was offline, and no cooperative eco execution is claimed. Existing queued tasks were left untouched.

Validation:24 tests passed across the new batch/retry tests and existing purchase-parser/amount regressions. A scoped TypeScript check of the changed action, panel, helpers and their dependencies passed. The full repository type check is blocked by five existing mobile React Native/Expo dependency/type errors; no dependency or unrelated source changes were included. Independent review found and verified the fix for zero-progress deadline exhaustion. Persistence and component lifecycle wiring were reviewed by inspection; a deployed integration test has not run.
