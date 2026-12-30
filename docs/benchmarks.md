# B8.2 · Local API performance

At 10 sessions the quieter five-minute repeat kept all three HTTP mutation p95 values below 500 ms. The first run missed it at 678 ms p95 for creates. Hosting capacity remains unverified. At 1,000 orders and 10 simultaneous creates, the first run reached 524 ms p95 and the repeat reached 87 ms. Both runs share a development machine with other work. The difference warrants a controlled repeat with separate load generation before making a capacity claim.

## Reproduce

After `npm ci`, run each command from the repository root. No existing database or running service is needed.

```sh
node bench/backend.ts
node bench/backend.ts --paced
node bench/backend.ts --paced --stress
```

The [driver](../bench/backend.ts) runs Express on a temporary loopback port and creates a disposable SQLite file per profile with WAL and FULL synchronization. Two workspaces start with 14 demo orders each, extended with short synthetic records to the indicated size. Sessions alternate between owners. Setup uses the session service directly to exclude credential verification and single-IP login throttling. Each distinct cookie is checked through the session endpoint. Subsequent requests exercise HTTP, CSRF, scoped queries and normal transactions.

Recorded during integration on Apple M5, macOS, Node 24.18.0, SQLite 3.53.1. Each JSONL file starts with environment metadata. Per operation and status, it records count, nearest-rank p50, p95 and maximum in milliseconds and total response body bytes excluding headers. HTTP timing spans request preparation through JSON parsing. The client and server share an event loop, so concurrent parsing can delay unrelated requests. These timings exclude browser rendering, external network and TLS. There is no retry or automatic latency gate. A failed assertion or timeout stops the run.

## Five-minute workload

At 1,000 initial orders per workspace, 10 staggered sessions each poll every 30 seconds and issue one mutation per minute. Every session creates, starts, undoes, creates again and starts the second order. The schedule uses fixed offsets and awaits all operations. Latencies start at dispatch and exclude scheduling delay. The [paced run](../bench/paced.jsonl) overlaps the burst runs on the same host, using independent databases.

The 300,001 ms schedule completed all 50 writes and 100 polls. No correctness check failed. The small sample makes tail estimates sensitive to individual slow requests. The polling workload transferred 11.67 MB because both workspaces kept changing.

| Operation      | Samples | p50 ms | p95 ms | Max ms |
| -------------- | ------: | -----: | -----: | -----: |
| Create         |      20 |  51.39 | 677.94 | 843.82 |
| Status         |      20 |  16.86 | 119.81 | 202.90 |
| Undo           |      10 |  15.03 | 231.27 | 231.27 |
| Changed poll   |      97 |  20.29 | 406.46 | 961.05 |
| Unchanged poll |       3 |  24.06 | 839.89 | 839.89 |

## Simultaneous bursts

The table shows p95 milliseconds for the [first run](../bench/bursts.jsonl) and [repeat](../bench/repeat.jsonl). Each profile warms every session, samples 20 sequential SQLite list calls and 20 sequential full HTTP reads, then sends an unchanged conditional read from each session. Each wave creates one order per session, updates all those orders and undoes each update before the next wave. There are 100 calls per mutation type. Reconnect means every session requests the updated snapshot at once. In the JSONL, elapsed time covers the mutation waves or paced schedule only.

| Orders / sessions | Run | SQLite list | Full GET | GET 304 | Create |  Status |   Undo | Reconnect |
| ----------------- | --- | ----------: | -------: | ------: | -----: | ------: | -----: | --------: |
| 14 / 1            | 1   |        0.39 |   169.97 |    8.38 | 181.33 |  154.25 | 152.59 |     24.94 |
| 14 / 1            | 2   |        0.25 |     9.61 |    7.16 |  34.55 |   16.21 |  20.08 |     23.28 |
| 1,000 / 10        | 1   |       51.41 |   233.64 |   45.55 | 523.63 |  472.14 | 350.78 |    344.26 |
| 1,000 / 10        | 2   |       14.87 |    41.54 |   15.39 |  86.57 |   81.55 | 128.46 |     92.40 |
| 10,000 / 10       | 1   |      167.20 |   338.65 |   53.05 | 149.86 |  618.47 | 229.36 |   4385.46 |
| 10,000 / 10       | 2   |      122.73 |   159.13 |   26.40 | 102.35 |  115.70 | 253.38 |   1031.55 |
| 1,000 / 50        | 1   |       98.08 |   240.94 |  458.22 | 788.57 | 1014.44 | 959.37 |   1015.90 |
| 1,000 / 50        | 2   |       13.23 |    82.90 |  148.12 | 425.98 |  191.76 | 234.82 |    982.56 |

The 304 and reconnect columns have one sample per session. With ten or fewer sessions their p95 equals the maximum. At 10,000 orders, a full snapshot averaged 1.22 MB versus 119 kB at 1,000. Unchanged reads carried zero body bytes. If reconnect delays persist with realistic product names and separate clients, stagger refreshes and measure server-side filtering and pagination alongside the cost of preserving queue totals and selection. See the [migration plan](operations.md#recovery-and-growth) for sustained writer contention.

## Correctness

Each profile verifies workspace scope, creation IDs, status versions and mutation IDs. After the workload it replays a create with the original key and expects the same order. Two writes using the same version must yield one success and one conflict. With both owners active, a foreign update must return 404. After reopening the file the driver verifies all order IDs and owners, exact revision increments, unchanged generations, SQLite integrity and foreign keys. These probes test deliberate conflicts separately from latency samples.

## Repeat with the other benchmark drivers stopped

The [second five-minute run](../bench/paced-repeat.jsonl) completed 50 writes and 100 polls in 300,002 ms. Create, status and Undo HTTP p95 measured 8.50, 8.41 and 8.53 ms respectively. There were 20, 20 and 10 observations. Integrity, replay, revision and isolation checks passed. Both paced runs use a local process and synthetic data. The large difference warrants separate machines and repeated hosted tests before guaranteeing a service level. See the separate [browser confirmation benchmark](confirmation.md) for the time from a user action to the confirmed interface.

## Five-minute stress workload

The [50-session run](../bench/paced-50.jsonl) used 25 sessions per workspace with 1,000 initial orders in each. The same staggered schedule completed all 250 writes and 500 polls in 300,001 ms. All integrity, isolation, replay and conflict checks passed. Other browser measurements ran on the same machine with separate databases during part of this run.

| Operation      | Samples | p50 ms | p95 ms | Max ms |
| -------------- | ------: | -----: | -----: | -----: |
| Create         |     100 |   6.45 |  10.92 |  17.67 |
| Status         |     100 |   8.83 |  11.31 |  12.57 |
| Undo           |      50 |   4.55 |  10.91 |  11.47 |
| Changed poll   |     498 |   6.73 |  10.98 |  12.91 |
| Unchanged poll |       2 |   1.54 |  16.87 |  16.87 |

At one write per session per minute the aggregate rate was 0.83 writes per second. Use the burst tests above to judge simultaneous writes. Polling returned full snapshots 498 times, transferring 61.61 MB of response bodies in five minutes. Conditional reads save little traffic when many sessions share frequently changing workspaces. If hosted traffic becomes a constraint, compare a revision-based changes feed with full resynchronization on gaps or generation changes.
