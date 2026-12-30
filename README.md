# SuDu production orders

A manager orders 5,000 motor casings. The connection drops just as the order saves. Trying again should recover that order. If the customer asks for another 5,000 tomorrow, the manager needs a new order number.

That distinction shaped how I designed **Repeat order** and **Retry**. The dashboard lets managers review the queue, create orders and update production status. It also keeps track of which submissions the server has confirmed.

[Quickstart](#try-it-locally) · [Design decisions](#design-decisions) · [Verification](#verification) · [AI Usage Log](#ai-usage-log)

![Production queue grouped by urgency, with three overdue orders, one due today and seven upcoming orders](e2e/snapshots/desktop-light-queue.png)

*Desktop reference with synthetic orders. The [visual tests](e2e/visual.spec.ts) verify live dates and IDs before substituting fixed labels for comparison.*

## How this helps production managers

SuDu AI aims to automate 80% of routine operations. For a repeat order, the dashboard fills in the product and quantity and leaves the new deadline to the manager. It flags overdue batches and checks whether an interrupted submission went through. That saves the manager from retyping familiar details or searching the queue before trying again. The manager still decides how much to produce, when it is due and when work is complete.

## Try it locally

Use Node 24.18.x and npm 11 on macOS or Linux. No cloud credentials are needed.

```sh
npm ci
npm run verify
npm run dev
```

1. Open [Production orders](http://127.0.0.1:3000) using that exact hostname. Choose **Production backlog** and **Sign in**. The demo fills in the credentials.
2. Open **Motor casing** and choose **Repeat order**. Check the 5,000 units, enter a new deadline and create the order.
3. Compare the two order numbers. Change the new batch’s status, use **Undo** and reload. Both orders should remain.
4. Switch to **Routine production** to see the other manager’s workspace. Use separate browser profiles for independent sessions.

Use synthetic data only. Anyone can select either demo account. A confirmed reset affects every session in that workspace. On shared computers, sign out to clear both accounts’ drafts and Undo history in connected tabs. Close disconnected tabs too.

Local data and the session key live in `.data/orders.sqlite` and `.data/session.key`. Keep them together and out of version control. See [local API documentation](http://127.0.0.1:3000/docs) and [operating instructions](docs/operations.md).

## Design decisions

**What I prioritized.** The core task was a persistent order list, validated creation and status updates. I focused the additional product work on two risks for a busy manager, losing a draft and accidentally scheduling a second batch. I treated the extended browser comparisons, load tests and private hosting rehearsal as separate engineering exercises. The local dashboard runs without that infrastructure.

**Working through a queue.** During development I asked for side-by-side comparisons across desktop, tablet and phone in both themes. I asked to restore part illustrations after an iteration removed them. I also wanted managers to keep their place while checking a job. On wider screens they can inspect an order alongside the queue. On a phone they can dismiss the details and return to the selected product. [Design references](docs/design/references.md) · [Selection and focus tests](e2e/paging.spec.ts)

**Priority and deadlines.** The ranking uses explicit rules. Overdue work ranks above work due today, then future orders. Quantity can raise priority within the latter two groups. Ties use earlier due date, larger quantity, then lower order ID. Both demo workspaces use the server’s Malaysia business date. Past deadlines are allowed with feedback. Managers can correct status in either direction.

**One application and one writer.** Vue 3 renders the queue and Pinia shares a confirmed workspace snapshot across views. Express serves the app and REST API from one origin. I chose SQLite so a reviewer can run durable transactions without provisioning a database. Each write checks the session, workspace and relevant versions inside one transaction. SQLite serializes writers, which limits this design to one database host.

| Request | Behavior |
| --- | --- |
| `GET /api/orders` | Return the signed-in manager’s queue. A conditional request can skip an unchanged response body. |
| `POST /api/orders` | Create a Pending order. Require a nonblank product name of up to 80 characters, positive whole quantity and valid calendar date in `YYYY-MM-DD` format. |
| `PATCH /api/orders/:id` | Change status only if the order version and workspace generation still match. |

Each manager owns one workspace. A repeat gets a fresh creation key. A retry keeps the original key so the server can return the saved order. A reset requires the latest workspace revision and starts a new generation, invalidating old submissions. The [OpenAPI contract](api/openapi.json) generates TypeScript types. See [API behavior](docs/api.md) and [architecture decisions](docs/decisions/README.md).

## Verification

The [CI workflow](.github/workflows/checks.yml) for the tested application passed on Ubuntu and macOS. The following results overlap across suites.

| Command | What it checks | Recorded result |
| --- | --- | --- |
| `npm run verify` | Generated types, formatting, lint, build, Vue components, order rules, HTTP and SQLite | 6 frontend and 140 backend cases passed. The lock test runs in release mode. |
| `npm run test:release` | Transactions, rollback, lock contention, coverage and 1,000 seeded sequences | 1,041 backend cases passed |
| `npm run test:e2e` | Manager workflows, keyboard navigation, recovery and 16 visual references | 88 Chrome cases passed |

The browser suite requires Chrome. It uses two isolated servers to keep the real login limit enabled. See [Firefox and WebKit checks](docs/browser-check.md) and [security checks](docs/security.md). Run `npm run contract` after editing the API schema and `npm run build` to type-check and build the frontend.

I wanted evidence that recovery protected the saved order. [HTTP tests](server/http.test.ts) interrupt a response after commit. [Browser tests](e2e/automation.spec.ts) check that recovery finds one order. In the [scripted repeat exercise](docs/acceptance.md), the manager filled in one field instead of three and used one extra click. This measures steps. It does not establish a percentage of time saved.

## Scaling and limits

In a [five-minute local test](docs/confirmation.md) with ten sessions and 1,000 starting orders per workspace, the 95th percentile from action to the frame after confirmation was 49.5 ms for creation, 49.6 ms for status and 50.3 ms for Undo. An [earlier API run](docs/benchmarks.md) missed the 500 ms target. These are workload-specific measurements.

The browser renders at most 25 rows but downloads the whole queue when it changes. If transfer or filtering becomes slow, move search, sorting and pagination to the server and keep totals consistent with the same snapshot. [Queue measurements through 10,000 orders](docs/ui-benchmark.md) can be repeated with `npm run bench:ui`. Run `node bench/backend.ts --paced` for the API workload.

If write contention persists, [migrate to PostgreSQL](docs/operations.md#recovery-and-growth) and share sessions and rate limits before load balancing. If orders need independent deployment, give an orders service ownership of order changes, workspace versions and retry keys. Verify workspace access there. Save reporting events in the same transaction and deliver them asynchronously. Consumers can ignore repeated event IDs. Reporting would then lag behind the queue.

The [private rehearsal](docs/acceptance.md#private-rehearsal) verified restart and redeployment on one volume and a separate [snapshot restore](docs/backup.md). Sleeping instances can miss backup runs. Continuous daily coverage, independent alerts and timed hosted recovery remain open. There is no public demo.

## AI Usage Log

I used OpenAI Codex in two chats, one for frontend prototypes and one for the backend and integration. I set product priorities, chose recovery policies and required comparisons before integration. Codex proposed alternatives, wrote substantial portions of the application and tests, ran checks, assisted with the private rehearsal and helped write these documents.

| Engineering task | Output and decision |
| --- | --- |
| Reduce routine order entry without taking decisions away from managers. | Codex proposed using order history. I chose to copy the selected batch on Repeat and offer the latest matching quantity for a new order. Both leave the deadline open. |
| Compare the paged queue with its predecessor before integration. | Codex found that filtering could hide the selected row. I required a repair and verification before accepting the faster version. |
| Protect interrupted submissions and concurrent edits. | I chose one key for an uncertain submission and its correction, plus independent Undo per order. Codex implemented both and tested competing writes. |

[Full AI Usage Log](AI_USAGE.md) · [Frontend iterations](AI_USAGE.md#frontend-iterations) · [Backend and integration](AI_USAGE.md#backend-and-integration)
