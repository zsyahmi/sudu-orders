# Local integration evidence

The frozen input was F17.1, archive SHA-256 `a2b86f0547eca9029e74b9eeaa4811750f5b0987065914de950dc4c38f4f3242`. The original is retained outside this repository. The integrated copy replaces simulated authentication, local order arrays, device time and URL fault injection. Compare [visual tests](../e2e/visual.spec.ts) with the frozen PNGs. All visible order IDs and dates are checked against the API first. Only dynamic IDs and dates are substituted for the screenshot, then restored. The fixed references are platform sensitive.

## Engineering decisions and verification

| Area | Implementation and reproducible evidence | Scope limit |
| --- | --- | --- |
| B1 architecture | Express routes coordinate feature operations and SQLite transactions. Vue uses one session-scoped Pinia store. [Decisions](decisions/README.md) | One service host |
| B2 storage | [Database tests](../server/database.test.ts) check migration version, WAL, FULL, isolation and process exit. Permanent IDs survive reset. | Power-loss and provider outages require separate drills |
| B3 contract | Seven operations in [OpenAPI](../api/openapi.json). Type generation drift check and [HTTP tests](../server/http.test.ts) cover payloads, errors and conditional reads. | Major-version incompatibility has a guarded reload path |
| B4 identity | [Security checks](security.md), scoped cookie, explicit activity and tab switching. Anonymous screen has no mounted queue. | Public demo accounts, same-tab local recovery |
| B5 recovery | [Live fault tests](../e2e/recovery.spec.ts) drop real replies, race submissions, force stale changes and verify reset fencing. | A lost confirmation may still need review. No unbounded write replay |
| B6 integration | [Automation](../e2e/automation.spec.ts), [sessions](../e2e/session.spec.ts), [history](../e2e/history.spec.ts), [paging](../e2e/paging.spec.ts) and layout suites | Scripted synthetic journeys |
| B7 quality | Fast verification, broader coverage and seeded release run, Chrome and [secondary engines](browser-check.md). CI configuration is local. | CI execution and manual assistive technology checks outstanding |
| B8 operations | [Confirmation](confirmation.md), [UI](ui-benchmark.md), [API](benchmarks.md), [backup](backup.md), [migration](operations.md). | Private smoke only. Alert delivery, actual expiry and full recovery timing remain open |
| B9 review | README walkthrough, five ADRs, decision index and [AI log](../AI_USAGE.md) | Private practice notes are excluded from the deliverable repository |

## A1–A8 administrative work

Use Chrome and one isolated backend. Each paired trial resets the same demo workspace, starts at the active queue and verifies saved data via the API. Counts describe scripted button activations and field edits. Field focus, text keystrokes and calendar internals are excluded. The new deadline is required in all creation trials.

| Case | Manual path | Assisted or recovery path | Outcome checked |
| --- | --- | --- | --- |
| A1 unfamiliar product | 2 buttons, 3 fields | Same form, no suggestion accepted | Blank quantity and due date, one Pending job |
| A2 second 5,000-unit Motor casing | 2 buttons, 3 fields | Inspect, Repeat, Create and 1 field | Separate number and unchanged source |
| A3 repeat for 600 | 2 buttons, 3 fields | 3 buttons, 2 fields including one quantity replacement | Original remains 5,000 |
| A4 interruption | No equivalent lossless manual baseline | New order, 2 fields, Save for later, A3, reload, Resume. Zero re-entry | Steel bracket remains at 2,000 |
| A5 three updates | 3 status selections | Reload, open first item, Undo | Other two changes survive. Stale Undo cannot overwrite a remote edit |
| A6 lost response | No second manual creation | Automatic lookup, zero extra clicks on successful lookup. Reload case uses Resume | One creation and one revision. Failed local protection sends zero POSTs |
| A7 concurrent edits | Conflicting selection | One explicit Apply action after reviewing current state | Latest value preserved until review. Independent orders use separate versions |
| A8 returning manager | Valid cookie needs no login | After session loss select account and sign in, then resume | Other account sees no draft. Idle polling never extends the session |

A2 trades one extra click for two fewer fields. A3 saves one field. Neither establishes a human completion time or a company-wide automation percentage.

## Integration gate

- I01–I05 cover login, restoration and isolation in session.spec.ts, persistent creation and field rejection in orders.spec.ts and server/http.test.ts.
- I06–I10 cover status counts, independent Undo, duplicate replay, lost responses and conflicts in orders, automation, recovery and HTTP tests.
- I11–I15 cover atomic reset, drafts, interaction-aware refresh, midnight and expiry. The browser rollover test supplies the next server day. The HTTP test advances an injected clock across Malaysia midnight and checks the real ETag.
- I16–I20 cover a real five-second lock, restart persistence, invalid snapshot fallback, both correction winners and unavailable storage in release, session and recovery tests.

Treat unresolved intermittent failures involving identity, core workflows, data or recovery as blockers. Investigate first-run failures before accepting any retry. Preserve comparable local measurements. Hosted deployment requires a separate decision.

## Review failures

The login test expected the original seeded row count after an earlier test created a job. It now compares the rendered count with the authenticated snapshot. A separate failure reproduced a real defect. The Check again button extended the interaction delay while the queue was stale and therefore never retried. Explicit recovery now bypasses that delay. Axe identified an empty Details column header. A visually hidden text node names it without changing the layout.

The frontend review also found a reset race. While one tab edited a new order, another reset the workspace. A stale submission correctly received 409 but refresh inside the write path left the old form visible. The regression reproduced this state before the fix. Handling generation changes at the queue boundary now retires the stale form regardless of which request detected the reset. The test checks a new edit starts with a blank quantity and due date.

## Coverage policy

The release suite instruments server modules, including untouched entry points. The first complete baseline recorded 206 of 325 branches and 351 of 441 lines. CLI and main-process smoke checks outside Vitest do not increment those counts. Per-file regression limits cap uncovered branches at 4 in orders, 3 in sessions, 21 in the HTTP app and 2 in database setup. Review changed branches even when aggregate coverage stays flat. Client verification uses named browser and component outcomes.

## Local run record

Node 24.18.0, macOS, SQLite 3.53.1 and headless Chrome 159. The original integrated release suite passed 1,037 tests including 1,000 seeded sequences. Chrome passed 72 tests in one worker. The suite includes login and mobile queue axe scans, both themes across four layouts, 320 px wrapping and doubled-text checks. Targeted Firefox and WebKit checks passed on both viewport sizes using matching installed drivers. These checks do not cover manual screen-reader use or physical touch devices.

## Hardened candidate

The following results supersede the original local counts. The frozen archive was left untouched. All 73 entries in the external F17.1 manifest verified and the 16 reference PNGs remained byte-identical. The candidate rebuilt as `index-BzbX7omQ.js`.

- A clean npm install and verification passed contract drift, formatting, lint, type checking including benchmarks, build, six frontend and 140 fast backend cases. The fast run omits one release-only case. A separate process exercised login, creation replay, status, stale reset, restart and isolation.
- All 1,041 backend release cases passed including 1,000 seeded sequences and the five-second lock case. Branch coverage was 240/362 and line coverage was 375/465. Fast and release counts overlap.
- Chrome passed 72 existing and 16 [hardening cases](../e2e/hardening.spec.ts). The first combined run exhausted the production login limiter and returned 429. The full command now starts a fresh isolated server for each group. Both keep the real limiter and zero-pixel screenshot tolerance. No retries or reference updates were used to pass.
- The new cases cover bodyless or HTML auth failures, missing and inconsistent responses, delayed focus, failed replacement and retried Undo, committed reset timeout, disconnected drafts, compact storage across manager changes, memory fallback, generation changes, logout across tabs and confirmation during polling. The earlier probe conversion failed 11 of 13 against the original. After the fixes, five consecutive runs of the focus, replacement Undo and overlapping poll cases passed all 15 executions. A later [workload](confirmation.md) prompted the separate poll regression.
- Four [secondary engine cases](browser-check.md) passed. Desktop Firefox and phone WebKit renders showed the sign-out disclosure and controls. The long order number can wrap after the prefix on desktop. This is separate from the normalized visual comparisons.
- The [workflow](../.github/workflows/checks.yml) runs focused browser checks and a local recovery exercise on pull requests. Manual dispatch adds the full macOS browser job. CI for the application passed on Ubuntu and macOS, including targeted Firefox and WebKit. Physical-device testing and manual screen-reader review remain open.

Keep public deployment on hold until the [operational checks](operations.md) and [hosted recovery](backup.md) have evidence. Local timings, including the [queue](ui-benchmark.md), [API](benchmarks.md) and [confirmation](confirmation.md) profiles, apply only to the documented workloads.

## Private rehearsal

The application from commit `88ed66a` ran on Railway Free with a persistent volume and a private bucket. After restart and same-source redeployment the 29 orders matched and retrying the creation key preserved the count. A separate recovery of the earlier snapshot restored 28 orders in 1,042 ms to isolated local storage. The later order illustrates the exposure between backups.

The private HTTP browser check initially rendered a blank page under the HTTPS policy. An isolated HTTPS proxy allowed desktop and phone checks. The first request after sleep also failed. In a separate disposable database exercise on the host, HTTP p95 at 1,000 orders and 10 sessions was 220 ms for creation, 213 ms for status and 280 ms for Undo. These times exclude public ingress and browser rendering.

Free can sleep through scheduled backups. The seven-day expiry rule was configured. Actual expiry, independent alert delivery, continuous daily coverage, public HTTPS and a timed hosted cutover remain unverified. The public deliverable is source code for local review.
