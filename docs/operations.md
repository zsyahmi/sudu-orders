# Operating boundaries

## Local configuration

npm run dev explicitly enables two synthetic public accounts and binds to 127.0.0.1 on PORT (default 3000). Match APP_ORIGIN exactly to the browser origin. npm start uses the environment directly. DEMO_MODE=true enables demo account initialization, credential discovery and reset. With demo mode off a fresh empty database has no login accounts. This milestone has no private account provisioning.

NODE_ENV=production requires an HTTPS APP_ORIGIN, DATA_DIR on durable local storage and APP_SECRET of at least 32 characters. Generate a high-entropy secret externally and retain it separately. Never rotate it without a plan to update demo password hashes and revoke sessions. The local secret is generated only for development. NODE_ENV=test requires an isolated DATA_DIR and uses an ephemeral secret. The browser harness supplies a new temporary directory.

## Security evidence

Passwords use salted Argon2id. The demo login choices are public by design. Database sessions store token hashes. Cookies are host-only, HttpOnly, SameSite Strict and Secure for HTTPS. Writes require the configured origin and a session-bound CSRF token. Sign-in rotates the token. The login limiter is process-local. Verify trusted proxy configuration and client IP behavior before hosting. No production security certification is claimed.

The session tests cover account switching, generic password rejection and 30-minute idle and eight-hour absolute deadlines. HTTP tests cover origin and CSRF rejection, session expiration during polling and lock waits, cross-account requests, rollback boundaries and response shape. Mocked operator sequences do not measure concurrent capacity.

## Recovery and growth

Schema v1 uses SQLite WAL, FULL synchronization and foreign keys. A newer schema blocks startup. Tests cover process interruption and transaction rollback. They do not prove power-loss safety. Do not copy a live database file on its own. Preserve the database and WAL together if recovering filesystem state.

Planned hosting uses one Railway Hobby service, a persistent volume, a private Railway bucket with seven-day retention and an independent backup heartbeat. The [backup runbook](backup.md) covers scheduled online and pre-migration backups, remote integrity checks, heartbeat and local restore. Verify the bucket and complete a timed hosted drill before deployment approval. The target recovery point is 24 hours and the target recovery time is 30 minutes with the provider available. Restore to a separate volume with writes paused, verify integrity, foreign keys, identity sequences and both workspaces, revoke sessions and invalidate stale browser state before reopening. These targets remain unmeasured.

Profile the browser, network and database separately at 14, 1,000 and 10,000 rows. Normal acceptance is 1,000 orders per workspace and 10 active sessions, with 50 sessions for stress. Target 500 ms p95 confirmation per mutation, 200 ms p95 queue interaction and a usable queue in two seconds. See [API workload results](benchmarks.md) and [browser interaction results](ui-benchmark.md).

If multiple hosts must write or persistent writer contention remains after profiling, move shared state to PostgreSQL. Pause writes, take a verified backup, migrate rows with IDs, high-water marks, unique keys and counters, then verify parity and replay behavior. Roll back before accepting new writes or reconcile changes first. Only then add replicas and a single scheduled-job owner. PostgreSQL is a future design.

## Hosting rehearsal

Build with npm ci and npm run build before npm start. The [private rehearsal](acceptance.md#private-rehearsal) used Railway Free. For continuous scheduled backups use an always-on instance or an independent scheduler and verify missed-run alerts. Set production mode, the exact HTTPS origin, a persistent volume path, a separate secret and explicit demo mode. Keep the private Railway bucket variables and heartbeat URL in the provider secret store. Test the root bundle and authenticated reads through the public origin. Check memory, CPU, volume use and failed backup logs. Trigger a missed heartbeat on a test monitor, verify alert receipt and restore the expected schedule. Block release if identity checks, backup verification, restored ID allocation or the reboot smoke fails. No cloud resources are created by these commands.

## Preflight before opening traffic

Leave `TRUSTED_PROXY_IPS` unset for direct connections. Behind a proxy, list only verified peer IP addresses separated by commas. Confirm every ingress path and how forwarded addresses are overwritten using the [Express reverse proxy guide](https://expressjs.com/guide/behind-proxies/). Without this verification a shared proxy can cause unrelated visitors to consume the same 15 logins per minute. Test two independent clients and the limit through the deployed origin. Local HTTP tests cover exact trusted peers and cookie attributes. Provider behavior remains open.

Before the first hosted write, reserve and independently record the first `ORDER_ID_CEILING` as described in [backup and restore](backup.md). Keep exactly one writer. Retire the entire reserved range after volume loss. Without evidence of the allocation boundary keep writes paused. The [browser timing exercise](confirmation.md) covers local action through the next frame after confirmation.
