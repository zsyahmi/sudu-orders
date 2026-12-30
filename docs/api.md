# Frontend handoff · API 1.0.0

Use [generated transport types](../api/generated.ts) and the [OpenAPI description](../api/openapi.json). All calls share one origin. Send X-API-Major 1. Each response includes X-API-Version. On incompatible_client, preserve pending work, pause writes and refresh when safe.

| Operation | Caller responsibility |
| --- | --- |
| GET /api/session | Obtain csrfToken, demo accounts and identity. Null identity means signed out. Expiry times are Unix milliseconds. |
| POST /api/login | Send username and password. Replace the CSRF token on success. For an existing session send only {"activity":true} after deliberate activity. Polls and retries never do this. |
| POST /api/logout | Revoke the session. Clear local drafts on explicit logout. |
| GET /api/orders | Read workspace and all orders. Revalidate with If-None-Match. Keep the current verified snapshot on 304. |
| POST /api/orders | Send product, quantity, due and an Idempotency-Key header. 201 creates. 200 returns the same current order on replay. |
| PATCH /api/orders/{id} | Send status, reviewed version and fresh mutationId. Undo uses the same operation with the prior status and current confirmed version. |
| POST /api/demo/reset | Send the confirmed revision. Replace the snapshot and invalidate pending requests from earlier generations. Never repeat an uncertain reset automatically. |

## Recovery rules

Send JSON bodies and X-CSRF-Token on writes, including login. The browser supplies Origin. Include X-Workspace-Id and X-Generation from the reviewed snapshot on create, update, reset and lookup. Both are assertions checked against session ownership. Use UUIDs for client keys and mutation IDs.

- Persist the original payload and key before creating. A correction uses the same creation key. The first saved payload wins. A 409 creation_conflict includes the winning order. A deliberate repeat always uses a new key.
- To reconcile a missing reply, GET /api/orders?lookup=creation with Idempotency-Key and the original scope headers. A null order means unseen at this instant. It cannot prove the original failed. Never put keys in URLs.
- Recover a missing status reply by comparing lastMutationId and the expected resulting version. Matching status alone is insufficient. Never reapply a stale change without review.
- An increased generation after a lost reset proves a reset occurred, without identifying who made it. Do not reuse old work automatically.
- Read businessDate from the server. The two demo workspaces are seeded with Asia/Kuala_Lumpur so visitors cannot move the shared clock. A future private workspace setup would detect and validate the IANA zone once, falling back to Asia/Kuala_Lumpur. There is no private provisioning flow in this demo. Revalidate after midnight and on return. Full-snapshot ETags include the business day.
- Discard late responses after an account or generation change. Refresh across revision gaps. Keep the last verified snapshot read-only only while identity is trusted.
- Errors use application/problem+json. Handle 401 by signing in, 403 by refreshing session context, 409 by reviewing current state, 422 by showing field errors and 429 by backing off. The server owns up to five seconds of SQLite contention retries on creates and updates. Include transport time in the client's original five-second deadline. Never start another automatic write budget. A missing response requires reconciliation.

The integrated client also sends X-CSRF-Token on GET /api/orders. This optional assertion rejects an old tab reading with another account’s new cookie. It supplements server-derived ownership. A new sign-in creates a fresh Pinia scope. The queue polls on 30-second boundaries and on return, checks identity before rendering, and waits for a brief interaction pause before applying routine changes. See [browser checks](acceptance.md).

## Session and reset boundaries

No local storage entry grants authority to a user. A cookie change causes other tabs to recheck identity. The old client scope is disposed. Session storage contains per-account drafts and recent Undo entries with a generation check. Explicit sign-out clears both accounts’ draft and Undo records in the current tab and broadcasts cleanup to active connected tabs. Expiry preserves work for the same account and generation in that tab. If storage fails, a draft can survive a session change in memory until reload or close. Sending still requires a recoverable submission record. Session expiry warnings use the browser clock, while the server enforces actual deadlines.

When a reset requires review, compare the reviewed and latest snapshots before opening a new confirmation. Never infer that a particular manager performed an interrupted reset from the generation alone. On recovery, use the new generation as the authoritative boundary.

## Overlapping requests

- A protected 401 or 403 triggers an identity check even when the response body is empty or HTML. An obsolete token cannot dismiss a newer sign-in.
- Only a conditional 304 with the matching validator can reuse a snapshot. A null or empty success, removed order, altered immutable field or unexplained revision jump pauses writes. In the same generation the revision difference must equal the sum of version increases, counting new orders from zero. Calendar rollover alone can change the business date.
- A routine poll yields to a required read across a revision gap. Otherwise the quiet period for typing can defer the poll after it has displaced the read that confirms a creation.
- Keep the previous eligible Undo while the next change is pending. Check version and mutation before using it. An uncertain Undo retains its identifier for retry. A timed-out reset gets a separately bounded read to check generation. This can take longer than the five-second write budget.

See the [browser regression cases](../e2e/hardening.spec.ts).
