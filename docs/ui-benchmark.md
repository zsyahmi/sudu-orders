# B8.1 · Queue benchmark

From the repository root with dependencies and Chrome installed, run `npm run bench:ui`. If the production bundle has already been built, run `node bench/ui.ts`. The command uses the production bundle and starts a disposable Node server on an ephemeral loopback port with its own SQLite database. It prints environment metadata, the Vite asset filenames and one JSON line per dataset. Keep the build unchanged until the command exits. All times are in milliseconds.

## What counts as a pass

At 14 and 1,000 total orders, all five queue loads must finish within 2 seconds and each interaction must have a p95 at or below 200 ms. A failure sets a nonzero exit status. The 10,000-order run reports the same comparisons for stress analysis. The driver checks active and mounted counts, search results, filtered statuses and descending quantities. Each interaction must change the visible order IDs and restore the previous sequence when cleared. Any failed correctness check stops the run.

## Workloads

The 14-order demo keeps the original three completed orders. At 1,000 and 10,000 total orders the [driver](../bench/ui.ts) runs two synthetic workloads. These distributions are engineering assumptions. No customer data was used.

| Workload   | Pending | In progress | Completed | Purpose                                             |
| ---------- | ------: | ----------: | --------: | --------------------------------------------------- |
| Mixed      |     50% |         30% |       20% | Sort and filter a queue alongside completed history |
| All active |     50% |         50% |        0% | Put every returned order in the active queue        |

Each pair shares the original 14 products and the same deterministic sequence of additional products, quantities and deadlines. Additional rows use seven recurring manufactured parts across 13 sizes, quantities from 1 to 5,000, and due dates from six days ago through 30 days ahead relative to the workspace date. The status mix applies to the whole dataset. The browser fetches all orders and mounts at most 25 active rows at once.

## Method

- Five fresh Chrome contexts per dataset sign in through the API before timing begins. Queue time starts at navigation and includes session discovery, snapshot transfer, validation, rendering, enabled search, font readiness and two animation frames. With five loads, the reported nearest-rank p95 equals the maximum.
- The fifth context exercises the live search field with “Valve housing”, status filter with “Pending” and sort with “Quantity”. Each control has one warm-up cycle and 20 measured cycles of applying and clearing the choice. The summary pools both directions for 40 observations per control.
- The browser dispatches input or change events on the mounted controls and measures through two animation frames. This approximates a rendering opportunity. It excludes Playwright transport, keystroke cadence and time spent opening a native menu. It does not measure field INP.
- Chrome runs headless at 1280 × 850 with reduced motion. Disk, CPU and browser caches may warm during a run. Results describe one local browser session. See the [concurrent mutation benchmark](confirmation.md) for browser confirmation timings. Hosted network latency remains unverified.

## Paired local results

The [paired run](../bench/ui-profiles.jsonl) on Chrome 159, macOS and Apple M5 passed all count and interaction checks. Both 1,000-order profiles met the local timing gates. The 10,000-order results are stress observations. All timing columns are nearest-rank p95 in milliseconds.

| Orders | Profile    | Active | Mounted | Queue | Search | Filter | Sort |
| -----: | ---------- | -----: | ------: | ----: | -----: | -----: | ---: |
|     14 | Demo       |     11 |      11 |  85.8 |   33.8 |   34.0 | 33.9 |
|  1,000 | Mixed      |    800 |      25 |  88.2 |   34.1 |   34.1 | 33.9 |
|  1,000 | All active |  1,000 |      25 | 111.4 |   34.0 |   34.1 | 33.9 |
| 10,000 | Mixed      |  8,000 |      25 | 157.7 |   34.0 |   34.0 | 34.0 |
| 10,000 | All active | 10,000 |      25 |  93.6 |   34.1 |   34.1 | 34.1 |

The run used the production bundle `index-CqDMkaXP.js` while the [50-session API workload](benchmarks.md) ran on the same machine against a separate database. The measured control times cluster near two 60 Hz frames. This method cannot distinguish smaller differences reliably. A faster maximum for 10,000 all-active orders than for the mixed profile is insufficient evidence of a performance advantage with five loads per profile.

## Final candidate repeat

The [clean rebuild](../bench/ui-final.jsonl) used `index-BzbX7omQ.js` while the [confirmation exercise](confirmation.md) ran in separate Chrome contexts with a separate database. All five profiles met the local checks. Each value below is p95 in milliseconds.

| Total | Workload | Mounted | Queue | Search | Filter | Sort |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 14 | demo | 11 | 78.2 | 34.7 | 34.8 | 35 |
| 1000 | mixed | 25 | 86.6 | 33.4 | 33.3 | 33.4 |
| 1000 | all-active | 25 | 87.5 | 34.6 | 34.4 | 34.9 |
| 10000 | mixed | 25 | 116 | 34.8 | 34.7 | 34.7 |
| 10000 | all-active | 25 | 87 | 34.3 | 34.7 | 35.1 |

## Earlier local results

The [earlier repeat](../bench/ui-repeat.jsonl) used desktop Chrome 159 on macOS with an Apple M5. All times below are p95 in milliseconds. These earlier runs kept the original three completed orders and added only pending orders with future dates. Both smaller datasets met the local gates. The changed workload limits direct comparison.

| Orders | Mounted | Queue | Search | Filter | Sort |
| -----: | ------: | ----: | -----: | -----: | ---: |
|     14 |      11 | 171.4 |   34.4 |   34.4 | 34.4 |
|  1,000 |      25 | 206.0 |   35.1 |   35.1 | 34.8 |
| 10,000 |      25 | 290.2 |   51.9 |   34.8 | 50.4 |

The [first run](../bench/ui.jsonl) reached 300.3 ms search and 266.9 ms filter p95 at 10,000. The repeat used a shallow reactive array of immutable order objects. System load also changed between runs, so the difference cannot be attributed to one change. Keep both measurements and recheck on representative equipment.
