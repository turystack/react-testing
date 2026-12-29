import type {
	Page,
	PlaywrightTestArgs,
	PlaywrightTestOptions,
	PlaywrightWorkerArgs,
	PlaywrightWorkerOptions,
	Response,
	Route,
	TestType,
} from '@playwright/test'
import type {
	StageTarget,
	TestRunClient,
	TestTenant,
} from '@turystack/testing-client'

/** The header the run is named in on every request the page sends to the API. */
export declare const TEST_RUN_HEADER: 'x-test-run-id'

/** The header the stage's key travels in beside it. */
export declare const TEST_API_KEY_HEADER: 'x-api-key'

/** The header the API reads a test's client address from. */
export declare const TEST_CLIENT_IP_HEADER: 'x-test-client-ip'

/** A random IPv6 of 2001:db8::/32, nobody's: one test's client address. */
export declare function testClientIp(): string

/**
 * What every request the page sends to the API goes through: the run's two
 * headers added, only toward the API's origin.
 */
export declare function apiRequestHandler(options: {
	clientIp?: string
	run: Pick<TestRunClient, 'runId'>
	stage: StageTarget
}): (route: Route) => Promise<void>

/** Whether a URL is the API's origin: the only one given the run's headers. */
export declare function isApiRequest(
	stage: Pick<StageTarget, 'apiUrl'>,
): (url: URL) => boolean

/** What a test of the web suite is handed besides Playwright's own fixtures. */
export type StageTestFixtures = {
	/** The test's own client address, sent to the API in `x-test-client-ip`. */
	clientIp: string
	/**
	 * A page of another session, on a browser context of its own inside the run:
	 * the same person on a second device. Closed at the end of the test.
	 */
	newPage: () => Promise<Page>
	/** The file's own tenant, made through the test audience once per file. */
	tenant: TestTenant
}

export type StageWorkerFixtures = {
	/** The app whose site the browser opens: its folder under `apps/`. */
	app: string
	/** The execution's run, opened by the global setup and cleaned at its end. */
	run: TestRunClient
	stage: StageTarget
}

/**
 * Collects each write a page made to the API that the API did not answer as
 * the run's; an answer the test mocked is `undefined`.
 */
export declare function escapedWriteListener(options: {
	escaped: Promise<string | undefined>[]
	run: Pick<TestRunClient, 'runId'>
	stage: StageTarget
}): (response: Response) => void

/**
 * Playwright's `test` with the stage, the run, the file's tenant, and the run
 * named on every request a page sends to the API.
 */
export declare const test: TestType<
	PlaywrightTestArgs & PlaywrightTestOptions & StageTestFixtures,
	PlaywrightWorkerArgs &
		PlaywrightWorkerOptions &
		StageWorkerFixtures & {
			tenantsOfFiles: Map<string, Promise<TestTenant>>
		}
>

/** The label of a file's tenant: its name, with the worker's index after a restart. */
export declare function tenantLabelOf(file: string, workerIndex: number): string

/** `test` when the condition holds, a skipped test otherwise: `runIf(outsideProduction())('…', …)`. */
export declare function runIf(condition: boolean): typeof test
