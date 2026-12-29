import { originVariable, readStageTarget, siteOrigin, TestAudienceClient } from '@turystack/testing-client'

/** Where the global setup leaves the run's id: every worker inherits it. */
export const RUN_ID_VARIABLE = 'E2E_RUN_ID'

const SITE_CONFIG_FILE = 'config.json'

/**
 * The site's `/config.json` — what the app read at boot — checked against the
 * target: a site that calls another API than the one the suite seeds through
 * would sign in no tenant of the run, and a site of another stage would put
 * a non-production suite in front of production. Its `origins` fill in every
 * site the environment did not name.
 */
export async function readSiteConfig(target, app) {
	const origin = siteOrigin(target, app)
	const response = await fetch(`${origin}/${SITE_CONFIG_FILE}`)

	if (!response.ok) {
		throw new Error(
			`${origin}/${SITE_CONFIG_FILE} answered ${response.status}: the ${app} site is not served there`,
		)
	}

	const config = await response.json()
	const apiBaseUrl = String(config.apiBaseUrl ?? '').replace(/\/+$/u, '')

	if (apiBaseUrl !== target.apiUrl) {
		throw new Error(
			`the ${app} site at ${origin} calls ${apiBaseUrl || 'no API'}, and the suite seeds through ${target.apiUrl}: point API_URL at the API the site calls`,
		)
	}

	if (config.stage !== target.stage) {
		throw new Error(
			`the ${app} site at ${origin} is in ${config.stage}, and STAGE is ${target.stage}`,
		)
	}

	return config
}

/**
 * The other sites a test may go through — the sign-in app — call the same API:
 * the run is named to that one alone. A site that is not up, or with no
 * `/config.json`, calls none.
 */
async function assertSameApi(target, names) {
	for (const name of names) {
		const origin = process.env[originVariable(name)].replace(/\/+$/u, '')
		const config = await fetch(`${origin}/${SITE_CONFIG_FILE}`)
			.then((response) => (response.ok ? response.json() : {}))
			.catch(() => ({}))
		const apiBaseUrl = String(config.apiBaseUrl ?? '').replace(/\/+$/u, '')

		if (apiBaseUrl !== '' && apiBaseUrl !== target.apiUrl) {
			throw new Error(
				`the ${name} site at ${origin} calls ${apiBaseUrl}, and the suite names its run to ${target.apiUrl} alone: what a test does there would be real data`,
			)
		}
	}
}

/**
 * The global setup of a web suite: the site checked, then one run opened
 * before any test (`POST /test/runs`) and its id handed to every worker.
 * The teardown removes everything the run created, failures included; a run
 * that died before it is the Test Sweeper's.
 */
export default async function setup(config) {
	const app = config.projects[0]?.use?.app
	const target = readStageTarget()
	const site = await readSiteConfig(target, app)

	for (const [name, origin] of Object.entries(site.origins ?? {})) {
		const variable = originVariable(name)

		if (!process.env[variable]) {
			process.env[variable] = origin
		}
	}

	await assertSameApi(target, Object.keys(site.origins ?? {}))

	const audience = new TestAudienceClient(target)
	const run = await audience.openRun()

	try {
		await audience.assertRunIsSeen(run.runId)
	} catch (error) {
		await run.cleanup()

		throw error
	}

	process.env[RUN_ID_VARIABLE] = run.runId
	console.info(
		`E2E run ${run.runId} on ${target.stage}: ${app} at ${siteOrigin(target, app)}, API at ${target.apiUrl}`,
	)
}
