# Decision index

Accepted 2026-12-30 for the integrated assessment.

## ADR 001 · One application and one database

Managers need a consistent queue with minimal setup. Express and SQLite allow atomic operations on one persistent host. Separate services would add coordination and deployment work. Profile write contention before deciding on PostgreSQL. Multiple writing hosts require revisiting this choice. See [database tests](../../server/database.test.ts).

## ADR 002 · Repeat versus retry

Matching by product and quantity could suppress legitimate repeat batches. Store one creation key per workspace generation and order. The first payload wins and a correction returns a conflict if the original already committed. Clients must preserve the key before submitting and use a fresh key for Repeat. [HTTP recovery tests](../../server/http.test.ts) drop replies after commit. Revisit retention if individual deletion becomes possible.

## ADR 003 · Independent edits and safe resets

Global queue version checks would reject unrelated edits. Compare order versions for status changes and Undo. Record the last mutation ID to identify lost replies. Compare revision and generation on reset. This requires explicit conflict handling. A full audit trail would need more than the last mutation. See [order tests](../../server/orders.test.ts).

## ADR 004 · Server sessions and ownership

One tab can switch accounts while another retains a draft. A cookie identifies the session. Scope headers detect stale tabs. Never authorize a workspace using a client-supplied ID. Server sessions support immediate revocation but require expiry handling. Revisit one-to-one ownership before introducing teams. See [session tests](../../server/sessions.test.ts).

## ADR 005 · Durable writes and recovery

Use WAL and FULL synchronization. The extra synchronization can increase write latency. A verified independent copy is needed for volume loss. Railway bucket storage simplifies operations but shares provider risk. Local scheduled backups and a restore drill are implemented. The [private rehearsal](../acceptance.md#private-rehearsal) verified bucket retrieval and a local restore. Hosted cutover remains open.

## Further decisions

- [Operation payloads and headers](../../api/openapi.json)
- [Polling, midnight, recovery and client compatibility](../api.md)
- [Security, backups, load targets and migration](../operations.md)
- [Verification commands and evidence](../../README.md)
- [AI assistance and corrections](../../AI_USAGE.md)

| Decision | Reason and cost | Evidence |
| --- | --- | --- |
| F17.1 supersedes F16 and F17 | Bound mounted rows at 25 and keep inspection aligned with the matching page. Native Find sees one page. | [Paging](../../e2e/paging.spec.ts) |
| Server business day, flexible status and historical dates | Keep the same deadlines across devices. Both demo workspaces use Malaysia time. Reviewers may correct statuses in either direction. | [Session and calendar](../../e2e/session.spec.ts) |
| Client ranking and filtering | Make counts and suggestions consistent with the complete queue. Transfer cost grows with total orders. | [UI benchmark](../ui-benchmark.md) |
| Latest matching quantity vs explicit repeat | New work can use history. An explicit repeat always uses the selected source and requires a new date. | [History](../../e2e/history.spec.ts) |
| Multiple tab-scoped drafts | Recover interruptions and require a durable submission record before POST. Closing the tab limits recovery. | [Automation](../../e2e/automation.spec.ts) |
| Confirmed queue and conditional refresh | Delay routine movement while a manager types. Preserve the verified queue on invalid data. Conditional reads still require a session check. | [Recovery](../../e2e/recovery.spec.ts) |
| Generated transport types and runtime checks | Detect schema drift in development and reject malformed network data at runtime. | [Contract](../../api/openapi.json) |
| Railway service, volume and private bucket | One operational provider simplifies a demo. A provider outage affects both copies. The earlier Cloudflare R2 proposal is superseded. | [Runbook](../backup.md) |
| Explicit sign-out across connected tabs | Public demo credentials make residual drafts accessible. Sign-out clears both accounts. Switching and expiry preserve owner-scoped work. | [Session boundaries](../api.md) |
| Required reads take priority over polling | A delayed poll can otherwise displace write confirmation. A stale or malformed snapshot pauses editing. | [Regression cases](../../e2e/hardening.spec.ts) |
| Reserve an ID range before hosting | Losing a volume destroys the latest sequence. An independent ceiling trades unused numbers after recovery for permanent identifiers. | [Recovery drill](../backup.md) |
