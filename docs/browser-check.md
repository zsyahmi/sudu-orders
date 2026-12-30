# Targeted Firefox and WebKit checks

Four checks passed on macOS with Node 24.18.0, the built Vue asset `index-BzbX7omQ.js`, Express and a fresh SQLite database per case.

| Engine reported by Playwright 1.62.1 | 1280 × 850 | 375 × 812 |
| ------------------------------------ | ---------- | --------- |
| Firefox 153.0                        | Pass       | Pass      |
| WebKit 26.5                          | Pass       | Pass      |

Each case selects the production backlog demo account, signs in, verifies the 11 active orders and creates an order due on the workspace business date. The test checks for a single matching order through the API, reloads the browser, marks it completed and uses Undo. It verifies the saved status and two version increments. Then it adds 52 orders through the server operation, reloads, opens order 25, advances to 26, closes the inspector and verifies focus on page two. It checks the 14 rows on page three and finds the original creation with a queue-wide search. The disposable database advances the sequence to exercise MO-1000000001 without label substitution. The test checks page overflow and the sign-out control, then moves server time across Malaysia midnight while a draft is open. Tokyo and Los Angeles browser zones exercise different local dates. The due date stays unchanged and an overdue warning appears. Cookie loss hides the queue. Uncaught page errors fail the case.

These are headless desktop browser engines with resized viewports and reduced motion. They cover selected interactions only. Physical touch devices, native Safari and pixel comparisons require separate verification.

## Reproduce

With dependencies installed and a current `dist/` build, run from the repository root.

```sh
npx playwright install firefox webkit
node bench/browsers.ts
```

The [runner](../bench/browsers.ts) starts and closes a loopback server on a free port for each case. It never uses a configured application URL or data directory.

The project driver (1.66.1) lacked its matching browser downloads here. Pointing that driver at an older Firefox binary timed out on demo selection. Using the existing matching 1.62.1 installation with Firefox revision 1538 and WebKit revision 2336 passed all four cases. To use a trusted local installation in the same way, set `PLAYWRIGHT_TEST_MODULE` to the absolute path of its `@playwright/test/index.mjs` before running the script. The project lockfile is unchanged.
