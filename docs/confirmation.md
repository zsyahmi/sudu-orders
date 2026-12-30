# B8.3 · Browser confirmation timing

The corrected build met the **500 ms p95 target** for each operation in this local workload. Ten active sessions completed 50 verified mutations in 300.002 seconds. Both workspaces finished with 1,010 orders. The run recorded no write retries or additional SQLite lock attempts.

| Action | Samples | Confirmation p50 | Confirmation p95 |   Max | DOM p95 | First request p95 | API p95 | Transaction p95 |
| ------ | ------: | ---------------: | ---------------: | ----: | ------: | ----------------: | ------: | --------------: |
| Create |      20 |            48.20 |            49.50 | 50.00 |   34.50 |              2.10 |    1.22 |            0.79 |
| Status |      20 |            33.30 |            49.60 | 50.40 |   31.70 |              5.70 |    1.85 |            1.02 |
| Undo   |      10 |            46.00 |            50.30 | 50.30 |   33.80 |              6.30 |    2.12 |            1.50 |

Times are milliseconds. Nearest-rank p95 equals the maximum for ten Undo samples. The [raw observations](../bench/confirmation.jsonl) cover `index-BzbX7omQ.js` on Apple M5, Chrome 159.0.8154.113, Node 24.18.0 and SQLite 3.53.1. During the timed interval, 109 order reads returned snapshots and 20 returned HTTP 304. Twenty-nine actions observed multiple order requests, including reads.

## Reproduce

Use Node 24.18 and an installed Chrome. After `npm ci` and `npm run build`, leave `dist/` unchanged during each run.

```sh
node bench/confirmation.ts --smoke
node bench/confirmation.ts
```

The [driver](../bench/confirmation.ts) starts a local Express server with a temporary SQLite file and the built Vue client. The 40-second smoke check compresses the schedule to one action per session every eight seconds. Both modes use ten separate Chrome contexts, each signed in through the demo account selector. Five sessions share each workspace. Both start with 14 demo orders and 986 low-priority synthetic orders. New orders are due today to keep them on the first page.

After warm-up each session operates once per minute for five minutes. The sessions stagger their work six seconds apart. Each creates an order, starts it, undoes that change, creates another order and starts it. All dashboards keep the normal refresh behavior. Mutations run sequentially and are never skipped. This models concurrent active users with spaced writes. The [burst tests](benchmarks.md) exercise simultaneous writes.

## Earlier failure

The first five-minute attempt on `index-CqDMkaXP.js` stopped after 32 successful mutations. During the second creation for session 2, the browser failed to confirm the order within ten seconds near a scheduled refresh. This timeout alone could not identify whether the server saved the order.

The [regression case](../e2e/hardening.spec.ts) reproduces the timing hazard by advancing the workspace revision, holding the snapshot needed to reconcile the next create and triggering a background refresh. On the earlier build the background read could supersede the required read. The [store](../src/stores/orders.ts) now postpones routine polls while a required read is in flight. The regression checks that the creation dialog closes, the confirmation appears and the other session's order is present.

A compressed diagnostic completed 50 mutations during a rebuild but failed the asset stability check. Neither incomplete run contributes to the reported distribution.

## Reading the samples

- **Confirmation** starts in Chrome on the capture phase of a click on Create order or Undo, or a change on the status selector. Form entry, scheduler delays and time spent finding controls are excluded. Playwright changes the actual select without opening the native picker.
- **DOM** records the first animation frame with the expected row in layout and its status field enabled and set to the saved value. Create and status also require feedback for the product. Undo requires the transition back to Pending. The following animation frame supplies `paintMs`, a proxy for one paint opportunity. This cannot establish when physical pixels changed.
- **First request** uses Chrome Resource Timing for the first observed order request after the action. A background read can overlap a mutation. The count of order requests can include reconciliation reads and polls.
- **API** spans the final mutation request reaching the server through the response finish event. **Transaction** spans its successful SQLite BEGIN IMMEDIATE through COMMIT, including application logic. These durations overlap. The driver observes SQL boundaries on the disposable connection, leaving the application's retry decisions in place. Extra write requests and additional lock attempts are counted separately.
- After every mutation the driver checks the response status and matches the displayed ID to exactly one stored product in the intended workspace. It checks quantity, date, status and version. Final checks cover order counts, revision increments, database integrity, uncaught browser errors and the build asset. A trailing record with `checks` set to `passed` confirms completion. The latency target is assessed separately.

This is one local headless Chrome run at 1280 × 850 with reduced motion. Network distance, production hosting, background tab throttling and hardware variation remain unmeasured. No faults are injected. See [API workload results](benchmarks.md) for prior variability.
