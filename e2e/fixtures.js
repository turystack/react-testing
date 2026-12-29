import { randomBytes } from 'node:crypto'
import { basename } from 'node:path'

import { test as base } from '@playwright/test'
import { readStageTarget, TestAudienceClient } from '@turystack/testing-client'

import { RUN_ID_VARIABLE } from './global-setup.js'

/**
 * The label of a file's tenant: the file's name, as the API's suite labels
 * it. A worker that restarts after a failure loses the tenants it made, so
 * from the second worker on the label carries its index — the address
 * `e2e+<stage>-<run_id>-<label>@…` must stay unique inside the run.
 */
export function tenantLabelOf(file, workerIndex) {
	// The path under `e2e/`, not the file name alone: with one suite per route,
	// `e2e/index.e2e.test.ts` and `e2e/organizations/index.e2e.test.ts` share a name.
	const normalized = file.split('\\').join('/')
	const underSuite = normalized.includes('/e2e/')
		? normalized.slice(normalized.lastIndexOf('/e2e/') + '/e2e/'.length)
		: basename(normalized)
	const name = underSuite.split('/').join('-')

	return workerIndex === 0 ? name : `${name.split('.')[0]}-${workerIndex}`
}

/** The header the run is named in, and the one the stage's key travels in: the API's names. */
export const TEST_RUN_HEADER = 'x-test-run-id'
export const TEST_API_KEY_HEADER = 'x-api-key'

export const TEST_CLIENT_IP_HEADER = 'x-test-client-ip'

/**
 * A client address for one test: a random IPv6 of `2001:db8::/32` (RFC
 * 3849), nobody's — the API's own suite draws its people the same way.
 * Sent in `x-test-client-ip`, it is the `request.ip` the API reads, so the
 * limits counted per address (codes sent, sign-in attempts) are the test's
 * alone: a suite run twice in an hour, or many tests asking codes, never
 * shares one address's budget, and never spends a real one.
 */
export function testClientIp() {
	const groups = randomBytes(12).toString('hex').match(/.{4}/gu) ?? []

	return `2001:db8:${groups.slice(0, 6).join(':')}`
}

/**
 * What every request the page sends to the API goes through
 * (`context.route`, for the API's origin only — never a site's):
 *
 * - the run: `x-test-run-id` and the stage's key in `x-api-key`, so what the
 *   page writes through the product is the run's (`is_test`), apart from the
 *   real data on every stage, `prd` included, and what it emails is marked;
 * - with a `clientIp`, `x-test-client-ip` too, the address the API counts
 *   this test's requests under.
 *
 * A site never sees them, nor does whoever the API redirects the page to (a
 * social sign-in's provider): a navigation is sent with no redirect followed,
 * and the browser follows it on its own, without the headers.
 *
 * Playwright's `extraHTTPHeaders` would send them to every origin, the
 * sites and any third party included; this sends them to the API alone.
 */
export function apiRequestHandler({ clientIp, run, stage }) {
	return async (route) => {
		const request = route.request()
		const headers = {
			...request.headers(),
			[TEST_API_KEY_HEADER]: stage.apiKey,
			[TEST_RUN_HEADER]: run.runId,
			...(clientIp
				? {
						[TEST_CLIENT_IP_HEADER]: clientIp,
					}
				: {}),
		}

		if (request.isNavigationRequest()) {
			await route.fulfill({
				response: await route.fetch({
					headers,
					maxRedirects: 0,
				}),
			})

			return
		}

		await route.fallback({
			headers,
		})
	}
}

/** The methods that never change anything. */
const READS = new Set([
	'GET',
	'HEAD',
	'OPTIONS',
])

/**
 * Collects in `escaped` each write a page made to the API that the API did not
 * answer as the run's (it names the run back in `x-test-run-id`): one a test's
 * own `page.route` continued, or one another site redirected there. What it
 * wrote is a real row, so the test fails — on the local target first, before a
 * stage ever sees it. An answer the test mocked reached no API and is left out.
 */
export function escapedWriteListener({ escaped, run, stage }) {
	const isApi = isApiRequest(stage)

	return (response) => {
		const url = new URL(response.url())
		const method = response.request().method()

		if (
			!isApi(url) ||
			READS.has(method) ||
			response.headers()[TEST_RUN_HEADER] === run.runId
		) {
			return
		}

		escaped.push(
			response.serverAddr().then((address) => {
				return address === null ? undefined : `${method} ${url.pathname}`
			}),
		)
	}
}

/**
 * Whether a URL is the API's: the only origin `apiRequestHandler` routes —
 * a site, the sign-in app or any third party is never given the run's
 * headers.
 */
export function isApiRequest(stage) {
	const api = new URL(stage.apiUrl).origin

	return (url) => url.origin === api
}

/**
 * Puts a browser context inside the run: every request its pages send to the
 * API names it. The function it answers is called at the end, and fails the
 * test whose write reached the API without the run.
 */
async function joinRun(context, { clientIp, run, stage }) {
	const escaped = []

	await context.route(
		isApiRequest(stage),
		apiRequestHandler({
			clientIp,
			run,
			stage,
		}),
	)
	context.on(
		'response',
		escapedWriteListener({
			escaped,
			run,
			stage,
		}),
	)

	return async () => {
		const writes = (await Promise.all(escaped)).filter(Boolean)

		if (writes.length > 0) {
			throw new Error(
				`${writes.join(', ')} reached the API outside the run, so what it wrote is not a test's: let the request through with route.fallback(), never route.continue()`,
			)
		}
	}
}

/**
 * Playwright's `test` with the stage: `stage` (the target), `run` (the
 * execution's run, opened by the global setup), `tenant` (the file's own
 * organization and owner, made through the test audience once per file —
 * nothing is shared between files), and on every page the API's requests
 * through `apiRequestHandler`: the run named on each one. A write that
 * reached the API without it fails the test. `newPage()` opens a page of
 * another session — the same person on a second device — inside the run too;
 * `browser.newPage()` is outside it, where the run's data does not exist.
 */
export const test = base.extend({
	app: [
		'',
		{
			option: true,
			scope: 'worker',
		},
	],
	// biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from its first parameter.
	clientIp: async ({}, use) => {
		await use(testClientIp())
	},
	context: async ({ clientIp, context, run, stage }, use) => {
		const leave = await joinRun(context, {
			clientIp,
			run,
			stage,
		})

		await use(context)
		await leave()
	},
	newPage: async ({ browser, clientIp, run, stage }, use) => {
		const sessions = []

		await use(async () => {
			const session = await browser.newContext()

			sessions.push({
				leave: await joinRun(session, {
					clientIp,
					run,
					stage,
				}),
				session,
			})

			return session.newPage()
		})

		for (const { leave, session } of sessions) {
			await session.close()
			await leave()
		}
	},
	run: [
		async ({ stage }, use) => {
			const runId = process.env[RUN_ID_VARIABLE]

			if (!runId) {
				throw new Error(
					`${RUN_ID_VARIABLE} is not set: the run is opened by the global setup of playwrightStageConfig`,
				)
			}

			await use(new TestAudienceClient(stage).run(runId))
		},
		{
			scope: 'worker',
		},
	],
	stage: [
		// biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from its first parameter.
		async ({}, use) => {
			await use(readStageTarget())
		},
		{
			scope: 'worker',
		},
	],
	tenant: async ({ run, tenantsOfFiles }, use, testInfo) => {
		if (!tenantsOfFiles.has(testInfo.file)) {
			tenantsOfFiles.set(
				testInfo.file,
				run.createTenant(tenantLabelOf(testInfo.file, testInfo.workerIndex)),
			)
		}

		await use(await tenantsOfFiles.get(testInfo.file))
	},
	tenantsOfFiles: [
		// biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from its first parameter.
		async ({}, use) => {
			await use(new Map())
		},
		{
			scope: 'worker',
		},
	],
})

/**
 * `test` when the condition holds, a skipped test otherwise — Vitest's
 * `it.runIf`, as the API's suite writes it: a case whose effect no test mark
 * holds, a card charged, is `runIf(outsideProduction())('…', async () => { … })`.
 */
export function runIf(condition) {
	return condition ? test : test.skip
}
