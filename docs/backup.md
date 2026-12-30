# Backup and recovery

Target at most 24 hours of data loss and 30 minutes from incident to reopening while Railway is available. One always-on service owns the SQLite volume and schedule. Local copies alone cannot survive volume loss. Keeping the bucket on Railway simplifies operations but shares provider outage and administrative risks.

## Schedule and setup

The service checks at startup and every five minutes. It starts a daily snapshot when the last verified copy is at least 23 hours 55 minutes old. A missing marker, missing local copy or changed destination forces a fresh run. Only one scheduled copy runs at a time. An existing older schema with tables needs a verified pre-migration copy before the application opens it for writing.

Run `npm run backup` with the service's `DATA_DIR` (default `.data`) and backup settings to take a manual online snapshot. The command prints the filename. The [SQLite backup API](https://www.sqlite.org/backup.html) includes committed WAL changes. Each copy passes SQLite integrity and foreign key checks. With a bucket configured the service uploads, reads back and compares SHA-256 before publishing locally in `DATA_DIR/backups`. The filename includes the digest to detect accidental corruption. Anyone able to replace objects can also change filenames. Protect access as strictly as the database. Snapshots contain order data and password and session hashes. Verification buffers whole copies in memory, so remeasure memory and latency as the database grows.

Local development needs no credentials. For hosted service use a dedicated private [Railway bucket](https://docs.railway.com/storage-buckets). Reference its variables in the service secret manager.

| Service variable         | Bucket variable or setting                                |
| ------------------------ | --------------------------------------------------------- |
| BACKUP_BUCKET            | BUCKET                                                    |
| BACKUP_ENDPOINT          | ENDPOINT, HTTPS base without bucket or credentials        |
| BACKUP_REGION            | REGION, defaults to auto                                  |
| BACKUP_ACCESS_KEY_ID     | ACCESS_KEY_ID                                             |
| BACKUP_SECRET_ACCESS_KEY | SECRET_ACCESS_KEY                                         |
| BACKUP_PATH_STYLE        | Set true only for path-style buckets                      |
| BACKUP_HEARTBEAT_URL     | Independent HTTPS success ping URL without trailing slash |

Set a seven-day expiration rule for the `sudu/` prefix. Confirm expiration in the bucket independently. Local snapshots older than seven days are pruned on the next successful daily copy. Preserve the original `APP_SECRET` separately, or the private `session.key` for local development. Never put these in the bucket.

Configure [a daily independent check](https://healthchecks.io/docs/configuring_checks/) with a short grace period and tested notifications. Only verified daily runs send a success POST. Snapshot failures log locally, [POST to the failure URL](https://healthchecks.io/docs/signaling_failures/) ending in `/fail` and retry on the next tick. A failed heartbeat delivery logs separately. Treat a missing ping as an incident even if Railway shows a healthy service. Inspect volume free space, time since last verified copy, bucket permissions and connectivity. Check Railway logs and alerts for restarts and resource exhaustion. Verify recovery with a manual backup and confirm the next scheduled ping. Keep the ping URL secret.

## Hosted ID protection

For a new hosted service set `ORDER_ID_CEILING=1000000000` before the first write. Keep the current value in service configuration and a separate recovery record **outside the SQLite volume**. This optional policy reserves a billion consecutive values for the single writer. Before accepting traffic the server checks the persisted order sequence and workspace generations against the configured range. Temporary SQLite triggers reject inserts and generation changes past the ceiling. A reset that would cross it rolls back, including all deleted orders.

A restored writer starts in a fresh range. All previously acknowledged orders, including those absent from the snapshot, had IDs at most equal to the prior ceiling. The first new order and the new workspace generations start at the previous ceiling plus one. This deliberately leaves a gap after recovery, preserves backed-up IDs and avoids relying on a clock or a remote call for every write. A second recovery must use the **latest** service ceiling even when restoring an older backup.

The guarantee depends on one writer, no direct database edits and an intact record of each reservation. Never allow an empty replacement volume to seed a new demo under the old identity. Pause automatic restarts before replacing storage. A missing setting disables this policy for compatibility with local stores. Treat missing or ambiguous hosted range history as a recovery blocker. Compare `SELECT seq FROM sqlite_sequence WHERE name='orders'` and the highest workspace generation with the ceiling during operational checks. Before exhaustion, take a fresh verified snapshot with writes paused and follow the range rotation procedure below. Exhaustion blocks further allocations and service restart. Migrate the identifier scheme before a new reservation would exceed JavaScript safe integers.

## Restore drill and incident procedure

1. Start the incident clock, pause writes and stop the original service. Preserve the old volume and WAL. For a drill, isolate the target and leave production untouched. Choose a trusted snapshot and the matching schema release. Compare the snapshot timestamp with the incident and identify potentially lost work.
2. Restore into a new directory under an existing private parent. Set `SNAPSHOT` to the full local filename or `sudu/<filename>` for a bucket restore, and `NEW_DATA_DIR` to the unused path. Prefer read-only bucket credentials for retrieval.
3. For protected deployments, run with the old service's verified `ORDER_ID_CEILING` in the environment. Record the **new** value printed by the command outside the volume and set it for the restored service before permitting writes. Never lower it or reuse a retired range.

   ```sh
   npm run restore -- "$SNAPSHOT" "$NEW_DATA_DIR"
   ```

   For unprotected local stores, leave `ORDER_ID_CEILING` unset and run `npm run restore -- "$SNAPSHOT" "$NEW_DATA_DIR" "$HIGH_WATER"`. Supply a proven upper bound on every ID ever issued, including deleted orders and post-snapshot writes. Read the latest sequence on the paused original or consult independent records. Without that evidence keep writes paused. This mode uses a millisecond timestamp to advance generations. Check for clock regression before reopening.

4. The command checks the digest, schema, integrity, relationships and sequence. It clears sessions, advances workspace revisions and generations, updates order generations and sets the allocation floor before final validation. An incomplete target containing `restore.pending` blocks startup. On failure preserve evidence and retry in another unused directory.
5. Supply the original application secret. Start the matching build privately with the recovered directory and isolated monitoring and backup destinations. Verify both accounts, order counts, representative statuses and deadlines, rejection of old sessions and stale drafts, and the next ID in a disposable copy. Reconcile lost writes with operators. Preserve the previous volume for investigation. A rollback after range rotation also needs a fresh reservation.
6. Point the sole writer at the verified directory, restore the intended bucket and heartbeat configuration, confirm a fresh verified copy, reopen traffic and stop the clock. After reopening, reconcile any new writes before rollback. Record elapsed time, age of recovered data and discrepancies.

## Evidence boundary

Run `node_modules/.bin/vitest run --root server backup.test.ts` for isolated backup, range exhaustion, partial reset rollback and failure drills. Run `node bench/restore.ts` for the disposable loopback exercise.

The timed local exercise on Node 24.18 measured **282 ms** from initiating service shutdown to successful verification after restart. It copied a verified online snapshot outside the temporary source directory, committed one later write, then deleted that source directory. It invoked the CLI, restarted the server against a separate recovered directory, compared every backed-up order in both accounts (14 each), verified both old sessions returned 401 and both stale generations returned 409, and confirmed the first new ID was 1,000,000,001. The one simulated post-snapshot write was lost. A second run took 220 ms and a clean-package repeat took 223 ms with the same outcome.

This small local run excluded incident detection, operator decisions, volume provisioning, network retrieval and production traffic cutover. Object storage and heartbeat tests use doubles. A [separate private rehearsal](acceptance.md#private-rehearsal) used real bucket storage. Lifecycle expiry, alert delivery, provider recovery, the 24-hour recovery point and the full 30-minute objective still require a hosted exercise.
