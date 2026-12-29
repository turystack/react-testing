import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
	originVariable,
	readStageTarget,
	siteOrigin,
	TestAudienceClient,
} from '@turystack/testing-client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
	E2E_PROJECTS,
	E2E_TARGET_VARIABLE,
	E2E_TEST_FILES,
	playwrightE2eConfig,
	targetOf,
} from '../e2e/config.js'
import {
	apiRequestHandler,
	escapedWriteListener,
	isApiRequest,
	runIf,
	test as stageTest,
	TEST_CLIENT_IP_HEADER,
	tenantLabelOf,
	testClientIp,
} from '../e2e/fixtures.js'
import FlakyTestReporter from '../e2e/flaky-test-reporter.js'
import { RUN_ID_VARIABLE, readSiteConfig } from '../e2e/global-setup.js'
import { LOCAL_TARGET_VARIABLE, readLocalTarget } from '../e2e/local-target.js'
import { signInOperator } from '../e2e/operators.js'

type Fixture = (
	dependencies: Record<string, unknown>,
	use: (value: unknown) => Promise<void>,
	testInfo?: {
		file: string
		workerIndex: number
	},
) => Promise<void>

const extended = vi.hoisted(() => ({
	fixtures: {} as Record<string, unknown>,
}))

// Playwright keeps what `extend` was given to itself: recorded on the way in,
// so a fixture can be set up here as Playwright does, without a browser.
vi.mock('@playwright/test', async (importOriginal) => {
	const original = await importOriginal<typeof import('@playwright/test')>()

	return {
		...original,
		test: {
			extend: (fixtures: never) => {
				extended.fixtures = fixtures

				return original.test.extend(fixtures)
			},
		},
	}
})

/** Sets a fixture up, hands its value to `during` and tears it down. */
async function withFixture(
	name: string,
	dependencies: Record<string, unknown>,
	during: (value: unknown) => Promise<void> | void = () => undefined,
	testInfo?: {
		file: string
		workerIndex: number
	},
): Promise<unknown> {
	const definition = extended.fixtures[name] as
		| Fixture
		| [
				Fixture,
				unknown,
		  ]
	const fixture = Array.isArray(definition) ? definition[0] : definition
	let handed: unknown

	await fixture(
		dependencies,
		async (value) => {
			handed = value
			await during(value)
		},
		testInfo,
	)

	return handed
}

const ENVIRONMENT = {
	API_URL: 'https://api.dev.acme.com/',
	AUTH_APP_URL: 'https://auth.dev.acme.com',
	CONSOLE_ORIGIN: 'https://console.dev.acme.com/',
	STAGE: 'dev',
	TEST_API_KEY: 'key',
}

afterEach(() => {
	vi.unstubAllEnvs()
	vi.unstubAllGlobals()
})

describe('readStageTarget', () => {
	it('reads the API, the key, the stage and every site, as the API suite names them', () => {
		expect(readStageTarget(ENVIRONMENT)).toEqual({
			apiKey: 'key',
			apiUrl: 'https://api.dev.acme.com',
			origins: {
				auth: 'https://auth.dev.acme.com',
				console: 'https://console.dev.acme.com',
			},
			stage: 'dev',
		})
	})

	it('names what is missing before any browser opens', () => {
		expect(() =>
			readStageTarget({
				STAGE: 'dev',
			}),
		).toThrow(/^API_URL, TEST_API_KEY not set/u)
	})

	it('refuses a stage that is not one', () => {
		expect(() =>
			readStageTarget({
				...ENVIRONMENT,
				STAGE: 'local',
			}),
		).toThrow('STAGE is "local": expected a stage of the project')
	})

	it('names the variable of a site it has no address for', () => {
		const target = readStageTarget(ENVIRONMENT)

		expect(() => siteOrigin(target, 'partner')).toThrow(
			'no address for the partner site: set PARTNER_ORIGIN',
		)
		expect(originVariable('auth')).toBe('AUTH_APP_URL')
		expect(originVariable('back-office')).toBe('BACK_OFFICE_ORIGIN')
	})
})

const OPTIONS = {
	app: 'console',
	locale: 'en-US',
	localTarget: {
		api: {
			folder: '../api',
			script: 'e2e:serve',
		},
		sites: {
			auth: '../auth',
			console: '.',
		},
	},
	root: '/repository/apps/console',
}

function onStage(projectArguments: string[]) {
	for (const [name, value] of Object.entries(ENVIRONMENT)) {
		vi.stubEnv(name, value)
	}

	vi.stubEnv('CI', '')
	vi.stubEnv(E2E_TARGET_VARIABLE, undefined)
	vi.stubEnv(LOCAL_TARGET_VARIABLE, undefined)

	const commandLine = process.argv

	process.argv = [
		'node',
		'playwright',
		'test',
		...projectArguments,
	]

	try {
		return playwrightE2eConfig(OPTIONS)
	} finally {
		process.argv = commandLine
	}
}

describe('targetOf', () => {
	it('reads the target from the projects asked for, in either spelling', () => {
		expect(
			targetOf(
				[
					'playwright',
					'test',
					'--project=local',
				],
				{},
			),
		).toBe('local')
		expect(
			targetOf(
				[
					'playwright',
					'test',
					'--project',
					'stage-smoke',
				],
				{},
			),
		).toBe('stage')
	})

	it('runs the smoke on the local target too, alone or beside every case', () => {
		expect(
			targetOf(
				[
					'--project=local-smoke',
				],
				{},
			),
		).toBe('local')
		expect(() =>
			targetOf(
				[
					'--project=local-smoke',
					'--project=stage-smoke',
				],
				{},
			),
		).toThrow('local-smoke, stage-smoke are on two targets')
	})

	it('keeps the target the runner decided, for its workers', () => {
		expect(
			targetOf([], {
				[E2E_TARGET_VARIABLE]: 'local',
			}),
		).toBe('local')
	})

	it('refuses a run with no project, an unknown one, or both targets at once', () => {
		expect(() =>
			targetOf(
				[
					'playwright',
					'test',
				],
				{},
			),
		).toThrow(/^no project chosen: run one of --project=local/u)
		expect(() =>
			targetOf(
				[
					'--project=smoke',
				],
				{},
			),
		).toThrow(/^no project smoke/u)
		expect(() =>
			targetOf(
				[
					'--project=local',
					'--project=stage-full',
				],
				{},
			),
		).toThrow('local, stage-full are on two targets')
	})
})

describe('playwrightE2eConfig', () => {
	it('has one suite in four projects: the @smoke cases and every case, locally and on a stage', () => {
		const config = onStage([
			'--project=stage-smoke',
		])

		expect(config.projects).toEqual([
			{
				name: 'local',
				retries: 0,
				testMatch: E2E_TEST_FILES,
			},
			{
				grep: E2E_PROJECTS['stage-smoke'].grep,
				name: 'local-smoke',
				retries: 0,
				testMatch: E2E_TEST_FILES,
			},
			{
				name: 'stage-full',
				retries: 1,
				testMatch: E2E_TEST_FILES,
			},
			{
				grep: E2E_PROJECTS['stage-smoke'].grep,
				name: 'stage-smoke',
				retries: 0,
				testMatch: E2E_TEST_FILES,
			},
		])
		expect(E2E_TEST_FILES.test('profile.e2e.test.ts')).toBe(true)
		expect(E2E_TEST_FILES.test('e2e.sign-in.ts')).toBe(false)
		expect(E2E_PROJECTS['stage-smoke'].grep?.test('signs in @smoke')).toBe(true)
		expect(E2E_PROJECTS['stage-smoke'].grep?.test('signs in')).toBe(false)
		expect(
			E2E_PROJECTS['stage-smoke'].grep?.test('signs in @smoke @critical'),
		).toBe(true)
		expect(
			E2E_PROJECTS['stage-smoke'].grep?.test('signs in @smoke-later'),
		).toBe(false)
		expect(
			E2E_PROJECTS['stage-smoke'].grep?.test('signs in @smoked @slow'),
		).toBe(false)
		expect(E2E_PROJECTS['stage-smoke'].grep?.test('signs in x@smoke')).toBe(
			false,
		)
		expect(config.webServer).toBeUndefined()
		expect(process.env[E2E_TARGET_VARIABLE]).toBe('stage')
		expect(config.use).toMatchObject({
			app: 'console',
			baseURL: 'https://console.dev.acme.com',
			channel: 'chrome',
			locale: 'en-US',
			trace: 'retain-on-failure',
			video: 'off',
		})
		expect(config.outputDir).toBe(
			'/repository/apps/console/e2e-results/artifacts',
		)
		expect(config.testDir).toBe('/repository/apps/console/e2e')
		expect(config.workers).toBe(1)
		expect(config.globalSetup).toMatch(/global-setup\.js$/u)
		expect(config.globalTeardown).toMatch(/global-teardown\.js$/u)
	})

	it('on the local target, starts the API and previews each site on free ports, and points the run at them', () => {
		const config = onStage([
			'--project=local',
		])
		const target = readLocalTarget()
		const servers = [
			config.webServer,
		].flat()

		expect(target).toBeDefined()
		expect(process.env.API_URL).toBe(`http://127.0.0.1:${target?.apiPort}`)
		expect(process.env.TEST_API_KEY).toBe(target?.apiKey)
		expect(process.env.CONSOLE_ORIGIN).toBe(target?.sites.console)
		expect(process.env.AUTH_APP_URL).toBe(target?.sites.auth)
		expect(config.use?.baseURL).toBe(target?.sites.console)
		expect(servers.map((server) => server?.name)).toEqual([
			'api',
			'auth',
			'console',
		])
		expect(servers[0]).toMatchObject({
			command: `pnpm run e2e:serve --port ${target?.apiPort}`,
			cwd: '/repository/apps/api',
			url: `http://127.0.0.1:${target?.apiPort}/health`,
		})
		expect(servers[0]?.env).toMatchObject({
			AUTH_APP_URL: target?.sites.auth,
			CONSOLE_ORIGIN: target?.sites.console,
			NODE_ENV: 'test',
			STAGE: 'dev',
			TEST_API_KEY: target?.apiKey,
		})
		expect(servers[2]).toMatchObject({
			cwd: '/repository/apps/console',
			url: target?.sites.console,
		})
		expect(servers[2]?.command).toMatch(
			/^pnpm exec vite preview --host 127\.0\.0\.1 --port \d+ --strictPort$/u,
		)
		expect(new Set(Object.values(target?.sites ?? {})).size).toBe(2)
		expect(target).toEqual({
			apiKey: expect.stringMatching(/^local-[0-9a-f]{32}$/u),
			apiPort: expect.any(Number),
			sites: {
				auth: expect.any(String),
				console: expect.any(String),
			},
		})
	})

	it("uses Playwright's own Chromium in a workflow", () => {
		for (const [name, value] of Object.entries(ENVIRONMENT)) {
			vi.stubEnv(name, value)
		}

		vi.stubEnv('CI', 'true')
		vi.stubEnv(E2E_TARGET_VARIABLE, 'stage')

		const config = playwrightE2eConfig({
			...OPTIONS,
			app: 'auth',
			locale: 'pt-BR',
			root: 'file:///repository/apps/auth/playwright.config.ts',
		})

		expect(config.use?.channel).toBeUndefined()
		expect(config.use?.video).toBe('retain-on-failure')
		expect(config.use?.serviceWorkers).toBe('block')
		expect(config.use?.baseURL).toBe('https://auth.dev.acme.com')
		expect(config.testDir).toBe('/repository/apps/auth/e2e')
	})

	it('reads the .env files under the shell', () => {
		const directory = mkdtempSync(join(tmpdir(), 'e2e-config-'))

		writeFileSync(
			join(directory, '.env'),
			'API_URL=http://localhost:3999\nTEST_API_KEY=local\nSTAGE=dev\nCONSOLE_ORIGIN=http://localhost:3101\n',
		)
		vi.stubEnv('API_URL', undefined)
		vi.stubEnv('TEST_API_KEY', undefined)
		vi.stubEnv('STAGE', undefined)
		vi.stubEnv('CONSOLE_ORIGIN', 'http://localhost:3200')
		vi.stubEnv(E2E_TARGET_VARIABLE, 'stage')

		const config = playwrightE2eConfig({
			...OPTIONS,
			environmentFiles: [
				'.env',
			],
			root: directory,
		})

		expect(process.env.API_URL).toBe('http://localhost:3999')
		expect(config.use?.baseURL).toBe('http://localhost:3200')
	})
})

describe('signInOperator', () => {
	function signInPage() {
		const visited: string[] = []

		return {
			page: {
				goto: vi.fn(async (url: string) => {
					visited.push(url)
				}),
				url: () => 'https://auth.dev.acme.com/?transaction_id=transaction-1',
				waitForURL: vi.fn(async () => undefined),
			},
			visited,
		}
	}

	it("has the test audience hand the run an operator who completes the page's authorization, then follows it back — no provisioner, on a stage", async () => {
		const audience = vi.fn(async () =>
			Response.json(
				{
					email: 'e2e+dev-e2e-202611231200-1a2b3c4d-operator@e2e.acme.dev',
					organization_id: 'organization-1',
					redirect_to: 'https://backoffice.dev.acme.com/callback?code=code-1',
					user_id: 'user-1',
				},
				{
					status: 201,
				},
			),
		)

		vi.stubGlobal('fetch', audience)

		const run = new TestAudienceClient(readStageTarget(ENVIRONMENT)).run(
			'e2e-202611231200-1a2b3c4d',
		)
		const { page, visited } = signInPage()

		await expect(
			signInOperator(page as never, {
				run,
			}),
		).resolves.toEqual({
			email: 'e2e+dev-e2e-202611231200-1a2b3c4d-operator@e2e.acme.dev',
			organizationId: 'organization-1',
			userId: 'user-1',
		})
		expect(audience).toHaveBeenCalledWith(
			'https://api.dev.acme.com/api/v1/test/runs/e2e-202611231200-1a2b3c4d/operators',
			expect.objectContaining({
				body: JSON.stringify({
					label: 'operator',
					transaction_id: 'transaction-1',
				}),
				headers: expect.objectContaining({
					'x-api-key': 'key',
				}),
				method: 'POST',
			}),
		)
		expect(visited).toEqual([
			'https://backoffice.dev.acme.com/callback?code=code-1',
		])
	})

	it('waits until the page carries the authorization in progress', async () => {
		const { page } = signInPage()
		const addresses = [
			'https://backoffice.dev.acme.com/',
			'https://auth.dev.acme.com/?transaction_id=transaction-1',
		]
		const waited: string[] = []

		await signInOperator(
			{
				...page,
				waitForURL: async (matches: (url: URL) => boolean) => {
					for (const address of addresses) {
						waited.push(address)

						if (matches(new URL(address))) {
							return
						}
					}

					throw new Error('no address matched')
				},
			} as never,
			{
				run: {
					createOperator: async () => ({
						redirect_to: 'https://backoffice.dev.acme.com/callback',
					}),
				} as never,
			},
		)

		expect(waited).toEqual(addresses)
	})

	it('names what the test audience answered when it completes nothing', async () => {
		const run = {
			createOperator: vi.fn(async () => ({
				email: 'e2e+dev-x-operator@e2e.acme.dev',
				organization_id: 'organization-1',
				user_id: 'user-1',
			})),
		}

		await expect(
			signInOperator(signInPage().page as never, {
				label: 'second',
				run,
			}),
		).rejects.toThrow(
			'the test audience handed an operator but completed no authorization',
		)
		expect(run.createOperator).toHaveBeenCalledWith('second', {
			transactionId: 'transaction-1',
		})
	})

	it('asks for an operator who holds only the keys given, and says nothing of keys otherwise', async () => {
		const audience = vi.fn(async () =>
			Response.json(
				{
					email: 'e2e+dev-e2e-202611231200-1a2b3c4d-reader@e2e.acme.dev',
					keys: [
						'backoffice:user.read',
					],
					organization_id: 'organization-1',
					redirect_to: 'https://backoffice.dev.acme.com/callback?code=code-2',
					user_id: 'user-2',
				},
				{
					status: 201,
				},
			),
		)

		vi.stubGlobal('fetch', audience)

		const run = new TestAudienceClient(readStageTarget(ENVIRONMENT)).run(
			'e2e-202611231200-1a2b3c4d',
		)

		await signInOperator(signInPage().page as never, {
			keys: [
				'backoffice:user.read',
			],
			label: 'reader',
			run,
		})

		expect(audience).toHaveBeenCalledWith(
			'https://api.dev.acme.com/api/v1/test/runs/e2e-202611231200-1a2b3c4d/operators',
			expect.objectContaining({
				body: JSON.stringify({
					keys: [
						'backoffice:user.read',
					],
					label: 'reader',
					transaction_id: 'transaction-1',
				}),
			}),
		)
	})

	it('passes the keys to the run it was given', async () => {
		const run = {
			createOperator: vi.fn(async () => ({
				email: 'e2e+dev-x-none@e2e.acme.dev',
				keys: [],
				organization_id: 'organization-1',
				redirect_to: 'https://backoffice.dev.acme.com/callback?code=code-3',
				user_id: 'user-3',
			})),
		}

		await signInOperator(signInPage().page as never, {
			keys: [],
			label: 'none',
			run,
		})

		expect(run.createOperator).toHaveBeenCalledWith('none', {
			keys: [],
			transactionId: 'transaction-1',
		})
	})
})

/** An answer the page got; `mocked`, it came from the test and no API. */
function responseOf(
	method: string,
	url: string,
	runId?: string,
	mocked = false,
) {
	return {
		headers: () =>
			runId
				? {
						'x-test-run-id': runId,
					}
				: {},
		request: () => ({
			method: () => method,
		}),
		serverAddr: async () =>
			mocked
				? null
				: {
						ipAddress: '192.0.2.1',
						port: 443,
					},
		url: () => url,
	}
}

describe('the API requests of a page', () => {
	function routeOf(method: string, url: string) {
		return {
			abort: vi.fn(async () => undefined),
			fallback: vi.fn(async () => undefined),
			request: () => ({
				headers: () => ({
					accept: 'application/json',
				}),
				isNavigationRequest: () => false,
				method: () => method,
				url: () => url,
			}),
		}
	}

	const run = {
		runId: 'e2e-202611231200-1a2b3c4d',
	}

	it("are the API's origin only: never a site, the sign-in app or a third party", () => {
		const isApi = isApiRequest(readStageTarget(ENVIRONMENT))

		expect(
			isApi(new URL('https://api.dev.acme.com/api/v1/console/profile')),
		).toBe(true)

		for (const url of [
			'https://console.dev.acme.com/settings',
			'https://auth.dev.acme.com/?transaction_id=t',
			'https://api.dev.acme.com.evil.test/api/v1',
			'http://api.dev.acme.com/api/v1',
			'https://fonts.example.com/inter.woff2',
		]) {
			expect(isApi(new URL(url))).toBe(false)
		}
	})

	it('name the run and carry the stage key, beside what the page sent', async () => {
		const route = routeOf(
			'POST',
			'https://api.dev.acme.com/api/v1/auth/sign-up',
		)

		await apiRequestHandler({
			run,
			stage: readStageTarget(ENVIRONMENT),
		})(route as never)

		expect(route.fallback).toHaveBeenCalledWith({
			headers: {
				accept: 'application/json',
				'x-api-key': 'key',
				'x-test-run-id': 'e2e-202611231200-1a2b3c4d',
			},
		})
		expect(route.abort).not.toHaveBeenCalled()
	})

	it('leaves a redirect of a navigation to the browser, so whoever it points to never gets the key', async () => {
		const answered = {
			status: 302,
		}
		const route = {
			fallback: vi.fn(async () => undefined),
			fetch: vi.fn(async () => answered),
			fulfill: vi.fn(async () => undefined),
			request: () => ({
				headers: () => ({}),
				isNavigationRequest: () => true,
			}),
		}

		await apiRequestHandler({
			run,
			stage: readStageTarget(ENVIRONMENT),
		})(route as never)

		expect(route.fetch).toHaveBeenCalledWith({
			headers: {
				'x-api-key': 'key',
				'x-test-run-id': run.runId,
			},
			maxRedirects: 0,
		})
		expect(route.fulfill).toHaveBeenCalledWith({
			response: answered,
		})
		expect(route.fallback).not.toHaveBeenCalled()
	})

	it('finds the write that reached the API outside the run, and nothing else', async () => {
		const escaped: Promise<string | undefined>[] = []
		const listen = escapedWriteListener({
			escaped,
			run,
			stage: readStageTarget(ENVIRONMENT),
		})
		const api = 'https://api.dev.acme.com/api/v1/orders'

		for (const response of [
			responseOf('POST', api, run.runId),
			responseOf('GET', api),
			responseOf('OPTIONS', api),
			responseOf('POST', 'https://console.dev.acme.com/x'),
			responseOf('POST', api, undefined, true),
			responseOf('DELETE', `${api}/o1?force=1`),
			responseOf('PATCH', api, 'e2e-another'),
		]) {
			listen(response as never)
		}

		expect((await Promise.all(escaped)).filter(Boolean)).toEqual([
			'DELETE /api/v1/orders/o1',
			'PATCH /api/v1/orders',
		])
	})

	it('sends the client address of the test to the API when it has one', async () => {
		const route = routeOf('POST', 'https://api.dev.acme.com/api/v1/auth/otps')
		const clientIp = testClientIp()

		await apiRequestHandler({
			clientIp,
			run,
			stage: readStageTarget(ENVIRONMENT),
		})(route as never)

		expect(clientIp).toMatch(/^2001:db8:/u)
		expect(testClientIp()).not.toBe(clientIp)
		expect(route.fallback).toHaveBeenCalledWith({
			headers: expect.objectContaining({
				[TEST_CLIENT_IP_HEADER]: clientIp,
			}),
		})
	})
})

describe('the fixtures of a stage test', () => {
	const run = {
		runId: 'e2e-202611231200-1a2b3c4d',
	}

	function browserContext() {
		const routes: Array<{
			handler: (route: unknown) => Promise<void>
			matches: (url: URL) => boolean
		}> = []

		let onResponse: (response: unknown) => void = () => undefined

		return {
			/** The API's answer to a write, naming the run back or not. */
			answer: (runId?: string) =>
				onResponse(
					responseOf('POST', 'https://api.dev.acme.com/api/v1/x', runId),
				),
			context: {
				on: (_event: string, listener: (response: unknown) => void) => {
					onResponse = listener
				},
				route: async (
					matches: (url: URL) => boolean,
					handler: (route: unknown) => Promise<void>,
				) => {
					routes.push({
						handler,
						matches,
					})
				},
			},
			/** What the page's request meets: its route, or the network. */
			request: async (method: string, url: string) => {
				const route = {
					abort: vi.fn(async () => undefined),
					fallback: vi.fn(async () => undefined),
					request: () => ({
						headers: () => ({}),
						isNavigationRequest: () => false,
						method: () => method,
						url: () => url,
					}),
				}

				for (const { handler, matches } of routes) {
					if (matches(new URL(url))) {
						await handler(route)
					}
				}

				return route
			},
		}
	}

	it('stage is the target of the environment', async () => {
		for (const [name, value] of Object.entries(ENVIRONMENT)) {
			vi.stubEnv(name, value)
		}

		expect(await withFixture('stage', {})).toEqual(readStageTarget(ENVIRONMENT))
	})

	it('run is the one the global setup opened, and refuses to go on without it', async () => {
		const stage = readStageTarget(ENVIRONMENT)

		vi.stubEnv(RUN_ID_VARIABLE, run.runId)
		expect(
			await withFixture('run', {
				stage,
			}),
		).toMatchObject(run)

		vi.stubEnv(RUN_ID_VARIABLE, undefined)
		await expect(
			withFixture('run', {
				stage,
			}),
		).rejects.toThrow('E2E_RUN_ID is not set')
	})

	it('clientIp is a new address for each test', async () => {
		const first = await withFixture('clientIp', {})

		expect(first).toMatch(/^2001:db8:/u)
		expect(await withFixture('clientIp', {})).not.toBe(first)
	})

	it('tenant is made once per file and shared by its tests only', async () => {
		const createTenant = vi.fn(async (label: string) => ({
			label,
		}))
		const tenantsOfFiles = await withFixture('tenantsOfFiles', {})
		const tenantOf = (file: string, workerIndex: number) =>
			withFixture(
				'tenant',
				{
					run: {
						createTenant,
					},
					tenantsOfFiles,
				},
				undefined,
				{
					file,
					workerIndex,
				},
			)
		const first = await tenantOf('/app/e2e/profile.e2e.test.ts', 0)

		expect(first).toEqual({
			label: 'profile.e2e.test.ts',
		})
		expect(await tenantOf('/app/e2e/profile.e2e.test.ts', 0)).toBe(first)
		expect(await tenantOf('/app/e2e/orders.e2e.test.ts', 1)).toEqual({
			label: 'orders-1',
		})
		expect(createTenant).toHaveBeenCalledTimes(2)
	})

	it('context names the run on the API requests and leaves the sites alone', async () => {
		const { context, request } = browserContext()

		await withFixture(
			'context',
			{
				clientIp: '2001:db8::1',
				context,
				run,
				stage: readStageTarget(ENVIRONMENT),
			},
			async (handed) => {
				expect(handed).toBe(context)

				const api = await request('POST', 'https://api.dev.acme.com/api/v1/x')
				const site = await request('GET', 'https://console.dev.acme.com/')

				expect(api.fallback).toHaveBeenCalledWith({
					headers: {
						'x-api-key': 'key',
						'x-test-client-ip': '2001:db8::1',
						'x-test-run-id': run.runId,
					},
				})
				expect(site.fallback).not.toHaveBeenCalled()
			},
		)
	})

	it('newPage opens each page on a session of its own, inside the run, and closes them', async () => {
		const first = browserContext()
		const second = browserContext()
		const opened = [
			first,
			second,
		].map(({ context }, index) =>
			Object.assign(context, {
				close: vi.fn(async () => undefined),
				newPage: vi.fn(async () => `page-${index}`),
			}),
		)
		const waiting = [
			...opened,
		]

		await withFixture(
			'newPage',
			{
				browser: {
					newContext: async () => waiting.shift(),
				},
				run,
				stage: readStageTarget(ENVIRONMENT),
			},
			async (newPage) => {
				const open = newPage as () => Promise<unknown>

				expect(await open()).toBe('page-0')
				expect(await open()).toBe('page-1')

				for (const { request } of [
					first,
					second,
				]) {
					const toApi = await request(
						'GET',
						'https://api.dev.acme.com/api/v1/console/profile',
					)

					expect(toApi.fallback).toHaveBeenCalledWith({
						headers: expect.objectContaining({
							'x-test-run-id': run.runId,
						}),
					})
				}

				expect(opened[0]?.close).not.toHaveBeenCalled()
			},
		)

		for (const session of opened) {
			expect(session.close).toHaveBeenCalledTimes(1)
		}
	})

	it('newPage fails the test whose write left the run in the second session', async () => {
		const { answer, context } = browserContext()

		await expect(
			withFixture(
				'newPage',
				{
					browser: {
						newContext: async () =>
							Object.assign(context, {
								close: async () => undefined,
								newPage: async () => 'page',
							}),
					},
					run,
					stage: readStageTarget(ENVIRONMENT),
				},
				async (newPage) => {
					await (newPage as () => Promise<unknown>)()
					answer()
				},
			),
		).rejects.toThrow('reached the API outside the run')
	})

	it('context fails the test whose write reached the API outside the run', async () => {
		const browse = (runId?: string) => {
			const { answer, context } = browserContext()

			return withFixture(
				'context',
				{
					context,
					run,
					stage: readStageTarget(ENVIRONMENT),
				},
				async () => answer(runId),
			)
		}

		await expect(browse(run.runId)).resolves.not.toThrow()
		await expect(browse()).rejects.toThrow(
			'POST /api/v1/x reached the API outside the run',
		)
	})

	it('runIf is the test when the condition holds, a skipped one otherwise', () => {
		expect(runIf(true)).toBe(stageTest)
		expect(runIf(false)).toBe(stageTest.skip)
	})
})

describe('readSiteConfig', () => {
	const target = readStageTarget(ENVIRONMENT)

	function answering(body: unknown) {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json(body)),
		)
	}

	it('reads the site config when the site calls the API of the target, in its stage', async () => {
		answering({
			apiBaseUrl: 'https://api.dev.acme.com',
			origins: {
				auth: 'https://auth.dev.acme.com',
			},
			stage: 'dev',
		})

		await expect(readSiteConfig(target, 'console')).resolves.toMatchObject({
			origins: {
				auth: 'https://auth.dev.acme.com',
			},
		})
	})

	it('refuses a site that calls another API', async () => {
		answering({
			apiBaseUrl: 'https://api.prd.acme.com',
			origins: {},
			stage: 'dev',
		})

		await expect(readSiteConfig(target, 'console')).rejects.toThrow(
			/calls https:\/\/api\.prd\.acme\.com, and the suite seeds through https:\/\/api\.dev\.acme\.com/u,
		)
	})

	it('says that a site names no API', async () => {
		answering({
			stage: 'dev',
		})

		await expect(readSiteConfig(target, 'console')).rejects.toThrow(
			'calls no API, and the suite seeds through',
		)
	})

	it('refuses a site of another stage', async () => {
		answering({
			apiBaseUrl: 'https://api.dev.acme.com',
			origins: {},
			stage: 'prd',
		})

		await expect(readSiteConfig(target, 'console')).rejects.toThrow(
			'is in prd, and STAGE is dev',
		)
	})
})

describe('FlakyTestReporter', () => {
	it('writes the cases that passed only on a retry to e2e-results/flaky.json', () => {
		const root = mkdtempSync(join(tmpdir(), 'e2e-flaky-'))
		const test = (outcome: string, title: string, results: number) => ({
			location: {
				file: join(root, 'e2e', 'profile.e2e.ts'),
			},
			outcome: () => outcome,
			results: Array.from({
				length: results,
			}),
			titlePath: () => [
				'',
				'full',
				'profile.e2e.ts',
				'profile',
				title,
			],
		})
		const reporter = new FlakyTestReporter()
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

		reporter.onBegin(
			{
				configFile: join(root, 'playwright.config.ts'),
				rootDir: root,
			},
			{
				allTests: () => [
					test('expected', 'renames the owner', 1),
					test('flaky', 'changes the password', 2),
				],
			},
		)
		reporter.onEnd()

		expect(
			JSON.parse(readFileSync(join(root, 'e2e-results', 'flaky.json'), 'utf8')),
		).toEqual([
			{
				file: 'e2e/profile.e2e.ts',
				name: 'profile › changes the password',
				retries: 1,
			},
		])
		expect(warn).toHaveBeenCalledWith(
			'flaky: e2e/profile.e2e.ts › profile › changes the password passed only after 1 retry',
		)
	})
})

describe('FlakyTestReporter without a config file', () => {
	it('writes under the root Playwright names, an empty list when nothing was flaky, and leaves the terminal to the others', () => {
		const root = mkdtempSync(join(tmpdir(), 'e2e-flaky-'))
		const reporter = new FlakyTestReporter()
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

		warn.mockClear()
		reporter.onBegin(
			{
				rootDir: root,
			},
			{
				allTests: () => [],
			},
		)
		reporter.onEnd()

		expect(readFileSync(join(root, 'e2e-results', 'flaky.json'), 'utf8')).toBe(
			'[]\n',
		)
		expect(warn).not.toHaveBeenCalled()
		expect(reporter.printsToStdio()).toBe(false)
	})

	it('counts the retries in the plural past the first', () => {
		const root = mkdtempSync(join(tmpdir(), 'e2e-flaky-'))
		const reporter = new FlakyTestReporter()
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

		reporter.onBegin(
			{
				rootDir: root,
			},
			{
				allTests: () => [
					{
						location: {
							file: join(root, 'orders.e2e.ts'),
						},
						outcome: () => 'flaky',
						results: Array.from({
							length: 3,
						}),
						titlePath: () => [
							'',
							'full',
							'orders.e2e.ts',
							'pays',
						],
					},
				],
			},
		)
		reporter.onEnd()

		expect(warn).toHaveBeenLastCalledWith(
			'flaky: orders.e2e.ts › pays passed only after 2 retries',
		)
	})
})

describe('tenantLabelOf', () => {
	it('names a suite by its path under e2e/, so two index files never share a tenant', () => {
		const root = tenantLabelOf('/repo/apps/backoffice/e2e/index.e2e.test.ts', 0)
		const nested = tenantLabelOf(
			'/repo/apps/backoffice/e2e/organizations/index.e2e.test.ts',
			0,
		)

		expect(root).toBe('index.e2e.test.ts')
		expect(nested).toBe('organizations-index.e2e.test.ts')
		expect(nested).not.toBe(root)
	})

	it('suffixes the worker index past the first worker', () => {
		expect(
			tenantLabelOf('/repo/apps/console/e2e/settings/members.e2e.test.ts', 2),
		).toBe('settings-members-2')
	})
})

describe('the mailbox of a run', () => {
	it('reads the last message of a template sent to an address of the run', async () => {
		const to = 'e2e+dev-e2e-202611231200-1a2b3c4d-person-new@e2e.acme.dev'
		const audience = vi.fn(async (_url: string) =>
			Response.json({
				messages: [
					JSON.stringify({
						code: '111111',
						template: 'iam.code',
						to,
					}),
					JSON.stringify({
						email: to,
						template: 'iam.email_changed',
						to,
					}),
					JSON.stringify({
						code: '222222',
						template: 'iam.code',
						to,
					}),
				],
			}),
		)

		vi.stubGlobal('fetch', audience)

		const run = new TestAudienceClient(readStageTarget(ENVIRONMENT)).run(
			'e2e-202611231200-1a2b3c4d',
		)

		await expect(run.lastMessage(to, 'iam.code')).resolves.toMatchObject({
			code: '222222',
		})
		await expect(run.lastMessage(to, 'iam.invitation')).resolves.toBeUndefined()
		expect(String(audience.mock.calls[0]?.[0])).toBe(
			`https://api.dev.acme.com/api/v1/test/runs/e2e-202611231200-1a2b3c4d/messages?to=${encodeURIComponent(to)}`,
		)
	})
})
