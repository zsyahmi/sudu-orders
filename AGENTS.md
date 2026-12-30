# SuDu orders

Use Node 24.18 and npm 11 at the repository root. Based on [create-vue](https://github.com/vuejs/create-vue) 3.20261210.1 (MIT), bare with TypeScript, Pinia, Vitest, Playwright, ESLint and Prettier. Keep one root npm lockfile. The api workspace isolates the generator's TypeScript 5 peer from the starter's TypeScript 6.

- Run npm ci, npm run verify and npm run test:release. Run npm run test:e2e with Chrome installed. npm run dev builds Vue and serves the application plus local API docs.
- api/openapi.json owns transport definitions. Run npm run contract for changes. Never hand-edit generated.ts.
- server/app.ts owns HTTP and transaction boundaries. server/orders.ts owns scoped order operations. server/sessions.ts owns credential and session behavior. server/database.ts owns migrations. Tests sit beside these modules.
- Keep one write transaction per command. Do not await inside it. Derive ownership from the session, validate generation on writes and preserve order numbers across resets.
- Never log credentials, cookies, CSRF values, request keys or customer data. Tests must use isolated stores.
- F17.1 is the frozen reference. Keep the independent prototypes and visual baselines intact. src/SessionGate.vue owns sign-in, src/App.vue the queue, src/stores the HTTP snapshot and tab-local recovery. Use e2e/fixture.ts for isolated live tests. See README.md and docs/decisions/README.md for trade-offs and limits.
