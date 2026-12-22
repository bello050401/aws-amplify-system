# Yahoo procurement Gmail read performance

Task: `task_26cb511696b4ba23f5`

The purchase-notice reader authenticated a new Gmail reader for each eight-message server action. The browser stopped on rate-limit errors and required manual continuation. Gmail requests themselves were paced, but authentication, locking, state reads, and browser/server round trips repeated for every small batch.

The revised reader processes up to24 notices within a10-second loop budget, preserving the500ms Gmail request spacing and a20-second reader deadline. In the paced synthetic138-notice case, read actions fall from18 to7 while all138 distinct notices are still fetched exactly once. This is a round-trip reduction, not a claim about measured production wall-clock time or Gmail quota increases.

On a Gmail rate limit, the Yahoo flow stops requesting immediately and saves the completed prefix plus the next allowed retry time. It honors Retry-After and exponential backoff. The browser resumes from that persisted point, with at most five automatic waits and120seconds total scheduled waiting. Longer or persistent limits still require later manual continuation; authentication failures are not retried as quota errors. Other Gmail reader callers retain bounded retry behavior for short limits.

The change does not register inventory, modify purchase amounts, or weaken authentication. Tests use synthetic messages and mocked AWS/Gmail responses only.

## Production follow-up

User-authorized production deployment of PR5 succeeded in Amplify job834 (merge0f7a5f7a). The same2026-12-15 through2026-12-22 range contained68 notices. Baseline mail reading took34.888s and final result47.346s; the warmed revised reader took35.649s and47.522s. Both results excluded8 already-imported products and returned no new products. This demonstrated no material wall-clock improvement from larger actions alone: the500ms per-message spacing dominates.

The follow-up retains that spacing and adds a7-day cache of parsed purchase events keyed by Gmail message ID, parser version and a SHA256 namespace of the configured OAuth connection. Bodies, buyer contacts and OAuth credentials are never cached. Every run still queries Gmail for the current IDs, so new notices and purchase changes are read normally and deleted messages are not introduced from the cache. Expired entries are ignored even before DynamoDB TTL cleanup; conditional-write races are harmless. Parser changes require a cache-version bump. Successful parsed fields and unrecognized-notice counts can be reused across runs; failed Gmail reads are never cached. A connection credential rotation causes a conservative cache miss.

This reduces repeated reading and quota consumption, rather than increasing Gmail's allowance. First-time uncached notices still incur normal paced reading. Google's current limits are documented at https://developers.google.com/workspace/gmail/api/guides/quotas . Live cache timings will be recorded separately after deployment.

Follow-up validation:28 tests passed, scoped TypeScript passed, independent cache/batch/retry review reran12 passing tests with no blockers. An expired item awaiting DynamoDB TTL removal may be reread until physical deletion; no result is lost.

Implementation and independent review used Codex `gpt-6.1-sol`, medium effort. Orchestrator intake and execution checkpoints are recorded; its background service was offline, and no cooperative eco execution is claimed. Existing queued tasks were left untouched.

Validation:24 tests passed across the new batch/retry tests and existing purchase-parser/amount regressions. A scoped TypeScript check of the changed action, panel, helpers and their dependencies passed. The full repository type check is blocked by five existing mobile React Native/Expo dependency/type errors; no dependency or unrelated source changes were included. Independent review found and verified the fix for zero-progress deadline exhaustion. Persistence and component lifecycle wiring were reviewed by inspection; a deployed integration test has not run.
