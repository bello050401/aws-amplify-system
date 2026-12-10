# Mercari desktop receipt events

Task: `task_edf30e11e93a0f21ce`.

Authenticated Gmail import already wakes the sale Lambda. A new desktop receipt
and its outbox entry now commit together in `BelloEconveniWorkflow`. The existing
AppSync API carries an IAM-only hint to the local listener. On connection, the
listener reads a bounded pending-ID directory and exact outbox rows; it never
scans business tables on a timer.

The publisher is limited to the existing sale Lambda role. The subscription
resolver allows only `BELLO_DESKTOP_SUBSCRIBER_PRINCIPAL_ARN`, set to the reviewed
existing local AWS principal. API keys, Cognito groups and other IAM identities
cannot publish or subscribe to these fields. No new cloud service or table is
created.

Before launching a worker, the listener rereads the exact receipt and candidate
consistently. It preserves current leases, manual exclusions, cancellation,
completed/deleted records, stock results and availability deadlines. A required
`enabledAt` cutoff also considers original availability-retry history: old work
is held rather than silently migrated from the stopped periodic automation.

One local SQLite owner transaction prevents concurrent listeners and releases
automatically on process death. Interrupted dispatches remain quarantined. A new
`WRITE_STARTED` transition can start only a separate readback-only delivery.
The isolated worker uses the existing Orchestrator clean environment and explicit
`gpt-6.1-terra` / `low`, ChatGPT authentication and ordinary GUI evidence guards.
An event never supplies a title, customer data, listing identity or write approval.

## Verification and packaging

Run `node tools/bello-dev-orchestrator/scripts/verify-mercari-event-path.mjs`.
The suite compiles the real listener and tests fixture ports without cloud,
browser, model or business operations.

After the final commit, run
`node tools/bello-dev-orchestrator/scripts/package-mercari-event-listener.mjs <output>`.
The frozen package pins its files, Node and the existing packaged Codex CLI.
Create the non-secret local configuration with endpoint, region, existing profile,
candidate table, delivery directory, work directory, GUI origin, activation cutoff,
manifest CLI hash, `enabled: true` and initially `observeOnly: true`.

The private sale Lambda mode `DESKTOP_WAKE_PROBE` publishes fixed nonexistent
receipt IDs only. Verify the local result is `STALE` and no worker starts. This
does not create synthetic orders, jobs or inventory. Record subscription/probe
evidence separately from fixture tests and from real GUI completion.

Only after review and the live probe, switch observation off and use
`windows/Install-DesktopWakeListener.ps1` with the frozen package/config paths.
Its task `\BELLO\MercariDesktopEvents` starts at logon and restarts on failure;
there is no periodic business-data or model trigger. The existing `bello-pc`
heartbeat remains paused. The interactive Windows session, app/Chrome and the
existing AWS session must be available. Logs and bounded execution metadata stay
under the local listener directory; raw CLI/CUA output is not retained.

To stop this consumer, stop and disable only `\BELLO\MercariDesktopEvents`.
Preserve its delivery journal, outbox and unknown-write receipts. Do not clear
them or resume the old periodic automation as a recovery shortcut.
