import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

import {
	originVariable,
	readStageTarget,
	siteOrigin,
} from '@turystack/testing-client'

import { E2E_RESULTS_DIRECTORY } from './flaky-test-reporter.js'
import { LOCAL_TARGET_VARIABLE, readLocalTarget } from './local-target.js'

/** Where a run's target is kept: every worker inherits it. */
export const E2E_TARGET_VARIABLE = 'E2E_TARGET'

/** The files of a web app's suite, under its `e2e/`: one per flow. */
export const E2E_TEST_FILES = /\.e2e\.test\.ts$/u

/**
 * The tag of a critical case — `test('…', { tag: '@smoke' }, …)` — the only
 * ones the smoke runs. A Playwright tag on the case itself, so the report
 * and the file's tenant stay the file's own.
 */
export const SMOKE_TAG = '@smoke'

/**
 * What the smoke of either target runs. Playwright matches the titles and the
 * tags joined by spaces, so the tag stands between two spaces or an end: \b
 * would take `@smoke-later`.
 */
const SMOKE_CASES = /(?:^|\s)@smoke(?=\s|$)/u

/**
 * The four projects of one suite. A case that fails is retried this many
 * times: never on the local target nor in the smoke — a test that needs a
 * second try is a bug, not noise — and once in the full suite, where what
 * passed only then is reported as flaky.
 */
export const E2E_PROJECTS = {
	local: {
		retries: 0,
		target: 'local',
	},
	'local-smoke': {
		grep: SMOKE_CASES,
		retries: 0,
		target: 'local',
	},
	'stage-full': {
		retries: 1,
		target: 'stage',
	},
	'stage-smoke': {
		grep: SMOKE_CASES,
		retries: 0,
		target: 'stage',
	},
}

function here(file) {
	return fileURLToPath(new URL(file, import.meta.url))
}

/** Each file's values under the shell's: a variable the shell exported wins, then the first file that names it. */
export function loadEnvironmentFiles(files) {
	for (const file of files) {
		if (!existsSync(file)) {
			continue
		}

		const values = parseEnv(readFileSync(file, 'utf8'))

		for (const [name, value] of Object.entries(values)) {
			if (process.env[name] === undefined && value !== undefined) {
				process.env[name] = value
			}
		}
	}
}

/** The projects a command line asks for: `--project local`, `--project=stage-smoke`. */
export function requestedProjects(commandLine) {
	const projects = []

	for (const [index, argument] of commandLine.entries()) {
		if (argument === '--project') {
			projects.push(commandLine[index + 1] ?? '')
		} else if (argument.startsWith('--project=')) {
			projects.push(argument.slice('--project='.length))
		}
	}

	return projects
}

/**
 * The target of a run, `local` or `stage`: the one the workflow or the
 * runner already decided (`E2E_TARGET`, which every worker inherits), or the
 * one the requested projects share. A run is on one target: the local
 * target starts the API and previews the sites, a stage is reached as it is.
 */
export function targetOf(commandLine, environment) {
	const decided = environment[E2E_TARGET_VARIABLE]

	if (decided === 'local' || decided === 'stage') {
		return decided
	}

	const projects = requestedProjects(commandLine)
	const unknown = projects.filter((name) => !(name in E2E_PROJECTS))

	if (projects.length === 0 || unknown.length > 0) {
		throw new Error(
			`${unknown.length > 0 ? `no project ${unknown.join(', ')}` : 'no project chosen'}: run one of --project=local (pnpm test:e2e), --project=local-smoke (pnpm test:e2e:smoke), --project=stage-smoke (pnpm test:smoke) or --project=stage-full (pnpm test:e2e:full)`,
		)
	}

	const targets = new Set(projects.map((name) => E2E_PROJECTS[name].target))

	if (targets.size > 1) {
		throw new Error(
			`${projects.join(', ')} are on two targets: one run is the local target or a stage, never both`,
		)
	}

	return [
		...targets,
	][0]
}

/** Free ports of this machine, asked for in one go so no two are the same. */
function freePorts(count) {
	const script = `
const { createServer } = require('node:net')
const servers = Array.from({ length: ${count} }, () => createServer())
Promise.all(servers.map((server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)))))
	.then((ports) => { console.log(JSON.stringify(ports)); servers.forEach((server) => server.close()) })
`
	const found = spawnSync(
		process.execPath,
		[
			'--eval',
			script,
		],
		{
			encoding: 'utf8',
		},
	)

	if (found.status !== 0) {
		throw new Error(`no free port for the local target: ${found.stderr}`)
	}

	return JSON.parse(found.stdout)
}

/**
 * The local target, chosen once by the runner and kept in the environment
 * for the workers: a port for the API, one per site; a key of its own for
 * the test audience; the stage `dev`.
 */
function chooseLocalTarget(sites) {
	const existing = readLocalTarget()

	if (existing) {
		return existing
	}

	const names = Object.keys(sites)
	const [apiPort, ...sitePorts] = freePorts(names.length + 1)
	const target = {
		apiKey: `local-${randomBytes(16).toString('hex')}`,
		apiPort,
		sites: Object.fromEntries(
			names.map((name, index) => [
				name,
				`http://127.0.0.1:${sitePorts[index]}`,
			]),
		),
	}

	process.env[LOCAL_TARGET_VARIABLE] = JSON.stringify(target)

	return target
}

/**
 * The servers of the local target, started by Playwright before the run and
 * stopped after it: the API's own local target (`pnpm e2e:serve` of the API,
 * the disposable database migrated and seeded, as its `test:e2e` does), and
 * each site's built `dist/` behind `vite preview`, whose `/config.json`
 * points at that API.
 */
function localServers(root, localTarget, target) {
	const sites = Object.fromEntries(
		Object.entries(target.sites).map(([name, origin]) => [
			originVariable(name),
			origin,
		]),
	)
	const apiUrl = `http://127.0.0.1:${target.apiPort}`
	const environment = {
		...process.env,
		...sites,
		API_URL: apiUrl,
		STAGE: 'dev',
		TEST_API_KEY: target.apiKey,
	}

	return [
		{
			command: `pnpm run ${localTarget.api.script} --port ${target.apiPort}`,
			cwd: resolve(root, localTarget.api.folder),
			env: {
				...environment,
				NODE_ENV: 'test',
			},
			gracefulShutdown: {
				signal: 'SIGTERM',
				timeout: 10_000,
			},
			name: 'api',
			reuseExistingServer: false,
			// Its boot log is a page of mapped routes; a failure to start still
			// shows, on stderr — and so does the workers' e2e stage the target
			// provisions before it serves.
			stdout: 'ignore',
			// Before it answers, the target migrates and seeds its database and
			// builds, bundles and provisions the workers' e2e stage on the local
			// AWS: minutes on a fresh CI runner.
			timeout: 600_000,
			url: `${apiUrl}/health`,
		},
		...Object.entries(localTarget.sites).map(([name, folder]) => {
			const origin = target.sites[name]
			const { port } = new URL(origin)

			return {
				command: `pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
				cwd: resolve(root, folder),
				env: environment,
				name,
				reuseExistingServer: false,
				timeout: 60_000,
				url: origin,
			}
		}),
	]
}

/**
 * The Playwright config of a web app's E2E suite: one suite, two targets,
 * four projects.
 *
 * - `local` (`pnpm test:e2e`, every night): every case, against the
 *   API's local target and the sites' built `dist/` previewed — started here,
 *   on free ports, around the run;
 * - `local-smoke` (`pnpm test:e2e:smoke`, every pull request): the cases
 *   tagged `@smoke`, on that same target;
 * - `stage-smoke` (`pnpm test:smoke`, after every deploy): the cases tagged
 *   `@smoke`, against the stage of `API_URL`;
 * - `stage-full` (`pnpm test:e2e:full`, every night): every case, against
 *   the same stage — the same files on every target.
 *
 * The browser opens the app's own site; the run, the tenants and the cleanup
 * go through the test audience, as the API's suite does. One file at a time;
 * the report — JUnit, the HTML report, the flaky cases, and the trace, video
 * and screenshot of every failure — in `e2e-results/`.
 *
 * Locally the browser is the installed Google Chrome; in a workflow (`CI`),
 * Playwright's own Chromium, which the job installs, and a failure keeps its
 * video too.
 */
export function playwrightE2eConfig(options) {
	const root = options.root.startsWith('file:')
		? fileURLToPath(new URL('.', options.root))
		: options.root
	const target = targetOf(process.argv, process.env)

	process.env[E2E_TARGET_VARIABLE] = target
	loadEnvironmentFiles(
		(options.environmentFiles ?? []).map((file) => resolve(root, file)),
	)

	const local = target === 'local'
	const localTarget = local
		? chooseLocalTarget(options.localTarget.sites)
		: undefined

	if (localTarget) {
		process.env.API_URL = `http://127.0.0.1:${localTarget.apiPort}`
		process.env.TEST_API_KEY = localTarget.apiKey
		process.env.STAGE = 'dev'

		for (const [name, origin] of Object.entries(localTarget.sites)) {
			process.env[originVariable(name)] = origin
		}
	}

	const stage = readStageTarget()
	const results = join(root, E2E_RESULTS_DIRECTORY)
	const continuous = Boolean(process.env.CI)

	return {
		expect: {
			timeout: 10_000,
		},
		forbidOnly: continuous,
		fullyParallel: false,
		globalSetup: here('./global-setup.js'),
		globalTeardown: here('./global-teardown.js'),
		outputDir: join(results, 'artifacts'),
		projects: Object.entries(E2E_PROJECTS).map(([name, project]) => ({
			...(project.grep
				? {
						grep: project.grep,
					}
				: {}),
			name,
			retries: project.retries,
			testMatch: E2E_TEST_FILES,
		})),
		reporter: [
			[
				'list',
			],
			[
				'junit',
				{
					outputFile: join(results, 'junit.xml'),
				},
			],
			[
				'html',
				{
					open: 'never',
					outputFolder: join(results, 'report'),
				},
			],
			[
				here('./flaky-test-reporter.js'),
			],
			...(process.env.GITHUB_ACTIONS
				? [
						[
							'github',
						],
					]
				: []),
		],
		testDir: join(root, 'e2e'),
		timeout: 60_000,
		use: {
			app: options.app,
			baseURL: siteOrigin(stage, options.app),
			browserName: 'chromium',
			channel: continuous ? undefined : 'chrome',
			locale: options.locale,
			screenshot: 'only-on-failure',
			// A service worker's requests would leave without naming the run.
			serviceWorkers: 'block',
			trace: 'retain-on-failure',
			// Playwright records video with its own ffmpeg, which the workflow's
			// browser install brings and a machine on the system Chrome lacks;
			// the trace holds the same screens frame by frame there.
			video: continuous ? 'retain-on-failure' : 'off',
		},
		webServer: localTarget
			? localServers(root, options.localTarget, localTarget)
			: undefined,
		workers: 1,
	}
}
