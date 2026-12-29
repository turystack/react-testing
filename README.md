<div align="center">
  <a href="https://tury.dev"><img src="https://tury.dev/logo.svg" alt="Turystack" width="88" height="88" /></a>
  <h1>@turystack/react-testing</h1>
  <p>The test harness of Turystack web apps: screens in Vitest, E2E in Playwright.</p>
  <p>
    <a href="https://www.npmjs.com/package/@turystack/react-testing"><img src="https://img.shields.io/npm/v/@turystack/react-testing" alt="npm version" /></a>
    <a href="https://github.com/turystack/react-testing/actions/workflows/typecheck.yml"><img src="https://github.com/turystack/react-testing/actions/workflows/typecheck.yml/badge.svg?branch=main" alt="Typecheck and Lint" /></a>
    <a href="https://github.com/turystack/react-testing/actions/workflows/tests.yml"><img src="https://github.com/turystack/react-testing/actions/workflows/tests.yml/badge.svg?branch=main" alt="Tests" /></a>
    <a href="https://github.com/turystack/react-testing/actions/workflows/tests.yml"><img src="https://img.shields.io/badge/coverage-%E2%89%A585%25%20per%20file-brightgreen" alt="Coverage of at least 85% in every file" /></a>
    <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript" /></a>
    <a href="https://github.com/turystack/react-testing/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license" /></a>
  </p>
  <p>
    <a href="https://tury.dev/libs/react-testing">Documentation</a> ·
    <a href="https://www.npmjs.com/package/@turystack/react-testing">npm</a> ·
    <a href="https://github.com/turystack/react-testing/issues">Issues</a>
  </p>
</div>

## What it solves

The test harness of turystack web apps: screens in Vitest under the providers an app's root mounts, and the E2E suite in Playwright against the test audience (through `@turystack/testing-client`), on the local target and on a stage. The Vitest preset itself stays in `@turystack/frontend-config/vitest`.

- **Screens under the app's own providers:** `renderWithProviders` mounts what the root of the app mounts.
- **Failures with a name:** `apiFailure` and `networkFailure` stand for a refusal and for no answer.
- **One E2E suite, two targets:** the same files run on the local build and on a stage.
- **Clean up included:** a run removes everything it created.

## Installation

```bash
pnpm add -D @turystack/react-testing
```

| Entry | What it gives |
|---|---|
| `@turystack/react-testing` | `configureTestHarness`, `renderWithProviders`, `renderHookWithProviders`, `apiFailure`, `networkFailure` |
| `@turystack/react-testing/e2e` | Playwright's `test` with the run, tenant and stage fixtures, `signInOperator` |
| `@turystack/react-testing/e2e/config` | `playwrightE2eConfig` |

## Test harness

`@turystack/react-testing` mounts a spec under the providers an app's root mounts (TST-8). Configure it once, in the package's `vitest.setup.ts`:

```ts
import { configureTestHarness } from '@turystack/react-testing'

configureTestHarness({
  catalog,                         // the package's LocaleCatalog
  messages,                        // the base locale's messages
  denialCodes: IAM_DENIAL_CODES,   // optional: read as `denied` by useDataOutcome
  wrapper: TestSession,            // optional: the package's own providers (session…)
})
```

Then `renderWithProviders(ui, { locale, messages, permissions, queryClient, router })` and `renderHookWithProviders(hook, { …, initialProps })`. A refusal is `apiFailure(status, code, message, metadata?, headers?)`; no answer at all is `networkFailure()`. `router: true` (or `{ initialEntries }`) mounts a memory router; the element then appears asynchronously, so query it with `findBy…`. The peers it imports (React, Testing Library, React Query, axios, use-intl, the Turystack React libraries; the router only when asked for) are optional for every other export.

## E2E: one suite, two targets

A web app's E2E suite, in Playwright, with the run, tenant and cleanup of the API's suite (`@turystack/nestjs-testing/e2e`) over the same test audience. One file per page route, at the route's path: `src/routes/_app/settings/members.tsx` → `e2e/settings/members.e2e.test.ts` (the technical routes — `__root`, `_app`, `_auth`, `callback` — have none); the same files run on the local target and on a stage. `@playwright/test` is an optional peer: install it in the app (`1.65.0`).

```ts
// playwright.config.ts
import { playwrightE2eConfig } from '@turystack/react-testing/e2e/config'

export default playwrightE2eConfig({
  app: 'console',                 // the site the browser opens: CONSOLE_ORIGIN (AUTH_APP_URL for auth)
  environmentFiles: ['../../.env'],
  locale: 'en-US',                // the base locale: the tests read its messages
  localTarget: {
    api: { folder: '../api', script: 'e2e:serve' },   // the API's own local target
    sites: { auth: '../auth', console: '.' },          // each built dist/, behind vite preview
  },
  root: import.meta.url,
})
```

```ts
// e2e/profile.e2e.test.ts
import { expect, test } from '@turystack/react-testing/e2e'

test('signs in, and lands on their profile', { tag: '@smoke' }, async ({ page, tenant }) => { /* … */ })
test('saves a new name', async ({ page, tenant }) => { /* … */ })
```

| Project | Script | Target | Cases | Retry |
|---|---|---|---|---|
| `local` | `test:e2e` | the API's local target and the built sites, started here | every case — every night | 0 |
| `local-smoke` | `test:e2e:smoke` | the same | the cases tagged `@smoke` — every pull request | 0 |
| `stage-smoke` | `test:smoke` | the stage of `API_URL` | the cases tagged `@smoke` | 0 |
| `stage-full` | `test:e2e:full` | the stage of `API_URL` | every case | 1 — what passed only on the retry goes to `e2e-results/flaky.json` |

- **One target per run:** the projects asked for decide it (`--project` `local` or `local-smoke`, or a `stage-*`); a run with both, or none, fails before anything starts.
- **The local target:** free ports, picked once; Playwright's `webServer` starts `pnpm run <script> --port …` in the API's folder (its disposable database migrated and seeded, as its own `test:e2e`) and `vite preview` of each site's built `dist/` — build the sites first — with `API_URL`, `TEST_API_KEY` (minted for the run), `STAGE=dev` and every site's address set for both, and stops them when the run ends.
- **A stage:** `API_URL`, `TEST_API_KEY`, `STAGE` and each site's `<APP>_ORIGIN` / `AUTH_APP_URL`, from the shell, then the `environmentFiles`.
- **The site checked first:** the global setup reads the app's `/config.json`, refuses a site that calls another API or sits in another stage, and takes the other sites' addresses from its `origins`.
- **One run per execution:** the global setup opens it, the teardown removes everything it created, failures included. `tenant` is the file's own organization and owner, made once per file and labelled by the file's path under `e2e/` (`tenantLabelOf`), so `e2e/index.e2e.test.ts` and `e2e/people/index.e2e.test.ts` never share one.
- **The run on every API request:** every request the page sends to the API's origin carries `x-test-run-id` and the stage's key in `x-api-key` (`apiRequestHandler`, routed for the API's origin only — never a site's, never a third party's), so what the page creates through the product is the run's (`is_test`) and what it emails is marked. A stage's CORS must let a browser send both headers and its edge (CloudFront) must forward them.
- **Platform operators, on every target:** `signInOperator(page, { run, label?, keys? })` waits for the sign-in app's `transaction_id`, has the test audience hand the run an operator who completes it (`run.createOperator(label, { keys?, transactionId })`, `POST /test/runs/{run_id}/operators`), and follows `redirect_to` back to the app. With `keys`, the operator holds those and no other — a run-scoped platform role, each key of the platform audience — so a screen can be proven to refuse who lacks a key; the same label with other keys answers `409 testing.operator_keys_conflict`, so use another label. The same files run on every target: there is no local-only list.
- **In `prd` too:** the suite writes there as on any stage, because every request names the run and the database keeps a test's rows apart from the real ones. A write that reached the API without naming it fails the test: a `page.route` of the test lets a request through with `route.fallback()`, never `route.continue()`. A second session, the same person on another device, is `newPage()`, a fixture beside `page`: a `browser.newPage()` or `browser.newContext()` is outside the run, so the run's data does not exist there. Playwright's own `request` and a WebSocket are outside it too: they only read. A case whose effect no mark holds — a card charged — is `runIf(outsideProduction())('…', …)`, as the API's `it.runIf`.
- **The browser:** the installed Google Chrome locally (`channel: 'chrome'`); in a workflow (`CI`), Playwright's own Chromium, which the job installs with `pnpm exec playwright install --with-deps chromium`.
- **The report:** `e2e-results/junit.xml`, `e2e-results/report/` (HTML), `e2e-results/flaky.json`, and in `e2e-results/artifacts/` the trace and screenshot of every failure — and its video in a workflow, where the browser install brings Playwright's ffmpeg.

## Documentation

**https://tury.dev/libs/react-testing**

## Development

```bash
pnpm install
pnpm check:types
pnpm check
pnpm test
```

## License

[MIT](https://github.com/turystack/react-testing/blob/main/LICENSE) © Turystack
