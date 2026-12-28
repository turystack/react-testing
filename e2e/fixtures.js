import { randomBytes } from 'node:crypto'
import { basename } from 'node:path'

import { test as base } from '@playwright/test'

import { RUN_ID_VARIABLE } from './global-setup.js'
import { assertWithinProductionEdge } from './production-edge.js'
import { readStageTarget, TestAudienceClient } from '@turystack/testing-client'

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
 * - in `prd`, the production edge: a write outside `productionWriteRoutes`
 *   is stopped before it leaves (`ProductionEdgeRefusal`, kept in
 *   `refusals` so the test fails with it);
 * - everywhere, the run: `x-test-run-id` and the stage's key in
 *   `x-api-key` are added, so what the page creates through the product is
 *   the run's (`is_test`) and what it emails is marked; with a `clientIp`,
 *   `x-test-client-ip` too, the address the API counts this test's
 *   requests under. A site never sees them, so the key never reaches a
 *   page's own origin.
 *
 * Playwright's `extraHTTPHeaders` would send them to every origin, the
 * sites and any third party included; this sends them to the API alone.
 */
export function apiRequestHandler({
	clientIp,
	productionWriteRoutes,
	refusals,
	run,
	stage,
}) {
	return async (route) => {
		const request = route.request()

		try {
			assertWithinProductionEdge(
				stage,
				{
					method: request.method(),
					path: request.url(),
				},
				productionWriteRoutes,
			)
		} catch (refusal) {
			refusals.push(refusal)
			await route.abort('blockedbyclient')

			return
		}

		await route.fallback({
			headers: {
				...request.headers(),
				[TEST_API_KEY_HEADER]: stage.apiKey,
				[TEST_RUN_HEADER]: run.runId,
				...(clientIp
					? {
							[TEST_CLIENT_IP_HEADER]: clientIp,
						}
					: {}),
			},
		})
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
 * Playwright's `test` with the stage: `stage` (the target), `run` (the
 * execution's run, opened by the global setup), `tenant` (the file's own
 * organization and owner, made through the test audience once per file —
 * nothing is shared between files), and on every page the API's requests
 * through `apiRequestHandler`: the run named on each one, and in `prd` a
 * write outside `productionWriteRoutes` stopped before it leaves, failing
 * the test with `ProductionEdgeRefusal`.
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
	context: async (
		{ clientIp, context, productionWriteRoutes, run, stage },
		use,
	) => {
		const refusals = []

		await context.route(
			isApiRequest(stage),
			apiRequestHandler({
				clientIp,
				productionWriteRoutes,
				refusals,
				run,
				stage,
			}),
		)

		await use(context)

		if (refusals.length > 0) {
			throw refusals[0]
		}
	},
	productionWriteRoutes: [
		[],
		{
			option: true,
			scope: 'worker',
		},
	],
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
 * `it.runIf`, as the API's suite writes it: a case that writes outside the
 * production edge is `runIf(outsideProduction())('…', async () => { … })`.
 */
export function runIf(condition) {
	return condition ? test : test.skip
}
