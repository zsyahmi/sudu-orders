# AI Usage Log

I wanted managers to spend their time deciding what to produce, how much and by when. That led to two questions throughout development. Which routine steps can the dashboard handle? When does it need to stop and ask the manager?

I used OpenAI Codex in two chats. I chose product priorities, architecture and acceptance criteria from the options discussed. I requested design comparisons, specific reversals and verification before integration. Codex proposed alternatives, built substantial portions of the frontend and backend, diagnosed defects, wrote and ran tests, helped rehearse deployment and assisted with documentation.

The questions below describe the problems each exchange addressed. Some came from my instructions, while others emerged in Codex’s analysis. The evidence links point to the integrated application. Prototype observations are identified separately.

## Frontend iterations

My recurring instruction was to start from the preceding prototype, compare before and after on desktop, landscape and portrait tablets and phone in both themes, and keep changes isolated until review. From F13 onward I also asked for alignment with backend decisions. The comparison method stayed consistent while the problem changed.

### F1–F5 · Finding and correcting an order

| Stage and problem | Codex output and decision |
| --- | --- |
| **F1** · How should controls behave across themes? | Codex consolidated spacing, type, colors, buttons, field feedback and focus behavior. This gave later comparisons a consistent starting point. |
| **F2** · How can a manager find urgent work without rebuilding filters? | Counts became shortcuts into the queue. Search and filtering moved together, sort direction became reversible and mobile cards became a continuous list. The compact design also removed part illustrations. |
| **F3** · How can a manager compare jobs without repeatedly closing details? | Previous and next controls let the manager move between orders and update status in the inspector. The prototype used a side panel on desktop and a sheet on phones. |
| **F4** · What happens after an accidental completion or an interrupted form? | Undo brought a completed job back into Active. Closing a form retained a draft, and creating an order preserved the manager’s search and sort. |
| **F5** · Did the compact layout remove something useful? | I asked to restore the part illustrations removed in F2. Codex put them inside the product button, preserving one keyboard target, and added screenshot comparisons. |

**F5 audit.** I asked for a review of individual controls and complete workflows. Codex found that Retry reloaded an old value, changing rows could hide Undo, and Escape could dismiss multiple layers. I continued the assessment before integration.

[Design references](docs/design/references.md) · [Order workflows](e2e/orders.spec.ts) · [Visual checks](e2e/visual.spec.ts)

### F6–F10 · Recovering without losing context

| Stage and problem | Codex output and decision |
| --- | --- |
| **F6** · Which change failed? | The error named the job and intended status. Retry attempted that change, Undo identified the affected order, and reselecting the current view preserved filters. |
| **F7** · Can someone using enlarged text or a keyboard distinguish similar jobs? | Controls reflowed, product buttons announced the order ID and the result count moved above the queue. Grouping disappeared when it had no effect. |
| **F8** · Why did controls move during a search? | Codex kept grouping visible but disabled when unavailable, stabilized the sort control and announced one result count. A compact view picker preserved selection through rotation. I also asked about Expo. The assessment stayed with responsive Vue to keep one client. |
| **F9** · Where should a failed operation be explained? | Creation errors stayed with the affected draft. Undo feedback appeared inside the active inspector. A changed workspace required another reset review. |
| **F10** · Can managers compare rows on tablets without sacrificing mobile space? | Wider tablets gained side-by-side inspection and direct row selection. Secondary phone filters could collapse while status remained accessible. |

**F8 audit leading to F9.** I requested another workflow review across devices. Codex found that an open reset prompt could overlook a newer edit, a creation error could follow the manager into an unrelated inspector, and a dialog could obscure Undo feedback. F9 addressed those cases in the prototype. B5 and B6 later checked them against server state.

[Queue and keyboard tests](e2e/queue.spec.ts) · [Recovery tests](e2e/recovery.spec.ts)

### F11–F16 · Deadlines, drafts and trustworthy suggestions

| Stage and problem | Codex output and decision |
| --- | --- |
| **F11** · Why does one job outrank another? | The inspector showed a points breakdown and comparisons with nearby jobs. On phones a manager could remove a status filter directly from the summary. |
| **F12** · Can a large future batch displace one due today? | The earlier formula allowed that. The revised rule reserves 91–100 for overdue jobs and 85–90 for today. Future jobs top out at 84. Completed jobs score zero. |
| **F13** · Whose clock determines today? | The prototype simulated a workspace calendar, rollover and inline feedback for past dates. The integrated API supplies the business date. Both demo workspaces use Malaysia time. |
| **F14** · Can a manager start a second order without losing the first? | I chose multiple automatically saved drafts, contextual suggestions and explicit repeats. The prototype retained each draft separately and required a fresh deadline for a repeat. |
| **F15** · What can the queue safely show while a save is pending? | I chose immediate feedback with confirmed counts and status. Codex simulated conflicting edits, independent Undo and background refresh during interaction. These simulations could not establish whether a database write committed. |
| **F16** · Which quantity should be reused when history arrives out of order? | In the prototype, two Steel bracket orders held 50 and 320 units. A new order suggested the newest match, 320. Repeating the older order retained 50. The suggestion showed its source ID. |

[Scoring rules](src/orders.ts) · [History tests](e2e/history.spec.ts) · [Automation scenarios](e2e/automation.spec.ts)

### F17–F17.1 · Faster paging with a selection regression

**F17.** I requested a comparison against F16 before choosing the integration baseline. With 1,000 orders, the local prototype reduced mounted active rows from 997 to 25 and search p95 from 396 ms to 33 ms. Search still covered all orders. Native browser Find could only see the mounted page. These measurements excluded HTTP and database work.

**F17.1.** The review found that searching for `MO-10` while inspecting order 26 could return the queue to page one and leave the inspector on page two. The order’s index had stayed the same, so the position watcher missed the change. I required a correction and verification before integration. Codex recalculated the page from the filtered results and checked focus restoration, explicit page jumps, reordering and Undo. The repaired prototype passed 75 Chrome cases and became the integration baseline.

[Integrated paging tests](e2e/paging.spec.ts) · [Integrated queue measurements](docs/ui-benchmark.md)

## Backend and integration

I asked for architecture research and trade-offs before implementation. We worked through nine areas in the backend chat. The early exchanges established the rules. Later exchanges tested what happened when the browser, network or database interrupted a workflow.

### B1 · Where should an order change happen?

I chose a modular monolith with feature operations and dedicated queries. One Node process gives reviewers a single application to run. Codex kept HTTP and transaction boundaries in [app.ts](server/app.ts), scoped changes in [orders.ts](server/orders.ts) and identity rules in [sessions.ts](server/sessions.ts). The server derives ownership from the session. A command checks its preconditions and updates the order and counters in one transaction.

### B2 · What must survive a reset or restart?

I chose one permanent sequential order number and separate accounts and workspaces with one owner each. A reset restores sample orders without recycling identifiers. Managers can enter a past deadline with feedback and correct a status in either direction.

I accepted one SQLite writer and the cost of full synchronization for durability. Codex configured write-ahead logging, foreign keys and schema checks. The [database tests](server/database.test.ts) and [order tests](server/orders.test.ts) cover restart and rollback. Recovery from losing the volume needs an independent backup and a reserved ID range. B8 records what was actually rehearsed.

### B3 · How does a client know its queue is current?

I chose a seven-operation OpenAPI contract with generated TypeScript types. Returning the full queue keeps search and ranking consistent across pages but transfers more data as the workspace grows. Conditional polling skips an unchanged response body. The calendar day participates in the validator so midnight can change priority without an order edit.

Codex found a revalidation returning a full response and corrected the authenticated comparison. A write that reveals missing revisions requires reconciliation. If the client version is incompatible, the app attempts one safe reload or pauses writes so the manager can protect open work.

[Contract](api/openapi.json) · [Reconciliation rules](docs/api.md) · [HTTP tests](server/http.test.ts)

### B4 · What happens when another manager signs in?

I chose selectable demo accounts with separate workspaces, a 30-minute inactivity timeout and an eight-hour absolute limit. Polling must not extend the session. A returning manager can resume drafts in the same tab after expiry. Explicit sign-out clears both demo accounts’ local work in connected tabs because the device may be shared.

Codex implemented same-origin session checks and request forgery protection. A review found that an empty or HTML authentication error could bypass the identity check. The repaired client checks authentication before relying on the body. These public demo accounts provide no private account provisioning.

[Security boundaries](docs/security.md) · [Session tests](e2e/session.spec.ts) · [Account switching](src/SessionGate.vue)

### B5 · What if the server saved a change but the reply never arrived?

| Failure | Decision and resulting behavior |
| --- | --- |
| Creation is uncertain | Save the original payload and key before sending. If the browser cannot retain a recovery record, pause submission. Query the existing orders endpoint by key. An empty lookup cannot prove the first request failed. |
| A correction races the original | Preserve a separate correction draft but use one creation key. The first committed payload wins. Codex tested both arrival orders. A deliberate repeat gets a fresh key. |
| A status response is lost | Check the last mutation ID and resulting version. Another manager could independently choose the same status. Undo is a new version-checked change for that order. |
| A second edit fails | Keep the prior eligible Undo until the replacement is confirmed. A stale change requires review before reapplication. |
| A reset races another edit | Reject a stale revision and require fresh confirmation. A new workspace generation invalidates old requests and drafts. |
| Reset confirmation times out | Refresh and inspect the generation. A change proves a reset occurred but cannot identify who performed it. Never automatically send a second reset. |
| SQLite is busy | Bound automatic contention recovery to five seconds. Check identity and versions again after acquiring the writer lock. An uncertain outcome still requires reconciliation. |

[Creation and reset races](e2e/recovery.spec.ts) · [Timeout, storage and Undo regressions](e2e/hardening.spec.ts)

### B6 · What changed when the prototype met the API?

I asked the two chats to compare the integrated dashboard with F17.1 before deployment. Codex replaced simulated identity, order storage and dates with the live session, API and business calendar. Routine refreshes can wait briefly during interaction. A workspace change or authorization failure must take effect immediately.

The review found failures despite passing visual checks. A rejected create after a remote reset left the old form open. Codex moved cleanup to the generation change. An empty success response could also leave editing enabled. The client now retains the last verified queue read-only when the snapshot is invalid. A delayed status reply no longer takes focus from an active search.

I chose eight scenarios to evaluate administrative work. They covered a new product, an exact repeat, a changed repeat, a resumed draft, independent Undo, a lost response, a conflict and a returning manager. The repeat took one field instead of three and one extra click. That measures interaction steps, not time saved.

[Eight scenarios and integration checks](docs/acceptance.md) · [Automation tests](e2e/automation.spec.ts) · [Snapshot handling](src/stores/orders.ts)

### B7 · Which failures should block release?

I chose fast checks for routine changes, integration checks across the browser and server, and a larger release suite with reproducible randomized sequences and coverage checks. Identity, data integrity and core recovery failures block acceptance. Equal priorities resolve by deadline, quantity and then the earlier ID. History suggestions use the latest matching order. These rules gave the tests deterministic expectations.

A combined browser run hit the login limiter. Codex split the suite across two isolated servers and retained the limit. The integrated application passed 1,041 backend release cases including 1,000 seeded sequences, 88 Chrome cases and four targeted Firefox and WebKit checks. The visual comparisons use 16 frozen references. Physical devices and manual screen-reader review remain open.

[Verification workflow](.github/workflows/checks.yml) · [Browser scope](docs/browser-check.md) · [Published application CI](https://github.com/zsyahmi/sudu-orders/actions/workflows/checks.yml)

### B8 · Where are the practical limits?

**Load.** I set the normal workload at 1,000 orders per workspace and ten active sessions, with separate stress exercises at 10,000 orders and 50 sessions. An early API run measured 678 ms p95 for creation, above the 500 ms target. A separate browser exercise exposed a poll interrupting a required confirmation read. Codex gave that read priority and added a regression. The corrected five-minute local browser run measured 49.5 ms for creation, 49.6 ms for status and 50.3 ms for Undo at p95. Different workloads cannot establish a hosted guarantee.

**Recovery.** I chose a private Railway Free rehearsal with a persistent volume and a Railway bucket. Restart and redeployment preserved 29 orders. The earlier snapshot restored 28 in isolation. Sleep can interrupt the backup schedule. Continuous daily coverage, independent alert delivery and a complete hosted recovery within 30 minutes remain unverified.

**Scaling.** I asked for a migration plan backed by measurements. Move filtering and paging to the server if transfers dominate. Persistent writer contention would justify PostgreSQL and shared session and rate-limit state before adding application replicas.

[API results](docs/benchmarks.md) · [Confirmation timing](docs/confirmation.md) · [Recovery drill](docs/backup.md) · [Migration plan](docs/operations.md)

### B9 · What should a reviewer be able to verify?

I chose the repeated motor-casing order as the walkthrough because a reviewer can see the difference between a legitimate second batch and a retry. Codex helped prepare the [quickstart](README.md#try-it-locally), [five architecture decisions](docs/decisions/README.md), verification evidence and this record. The walkthrough runs from a clean clone. The stakeholder explanation describes which steps the manager can skip, and the verification record separates the private hosting exercise from what reviewers can reproduce locally.
