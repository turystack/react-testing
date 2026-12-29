import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import setup, { RUN_ID_VARIABLE } from '../e2e/global-setup.js'
import teardown from '../e2e/global-teardown.js'

const RUN = 'e2e-202611231200-1a2b3c4d'
const PROJECT = {
	projects: [
		{
			use: {
				app: 'console',
			},
		},
	],
}

let servers: Server[]
let received: string[]
let ledgerRemoved: boolean
let site: Record<string, unknown>
let siteStatus: number
let auth: string
let authSite: Record<string, unknown>
let seenRun: string

async function listen(
	answer: (
		method: string,
		path: string,
	) => [
		number,
		unknown,
	],
) {
	const server = createServer((request, response) => {
		const [status, body] = answer(request.method ?? '', request.url ?? '')
		response.writeHead(status, {
			'content-type': 'application/json',
			'x-test-run-id': seenRun,
		})
		response.end(JSON.stringify(body))
	})
	servers.push(server)
	await new Promise<void>((resolve) => {
		server.listen(0, '127.0.0.1', resolve)
	})

	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** The test audience of an API and a site on it, both over HTTP. */
beforeEach(async () => {
	servers = []
	received = []
	ledgerRemoved = true
	siteStatus = 200
	seenRun = RUN
	const api = await listen((method, path) => {
		received.push(`${method} ${path}`)

		return method === 'POST'
			? [
					201,
					{
						run_id: RUN,
					},
				]
			: [
					200,
					{
						ledger_removed: ledgerRemoved,
						tables: {
							user: 2,
						},
					},
				]
	})
	authSite = {
		apiBaseUrl: api,
	}
	auth = await listen(() => [
		200,
		authSite,
	])
	site = {
		apiBaseUrl: `${api}/`,
		origins: {
			auth,
			console: 'https://elsewhere.acme.com',
		},
		stage: 'dev',
	}
	const console_ = await listen(() => [
		siteStatus,
		site,
	])

	vi.stubEnv('API_URL', api)
	vi.stubEnv('AUTH_APP_URL', undefined)
	vi.stubEnv('CONSOLE_ORIGIN', console_)
	vi.stubEnv('STAGE', 'dev')
	vi.stubEnv('TEST_API_KEY', 'key')
	vi.stubEnv(RUN_ID_VARIABLE, undefined)
	vi.spyOn(console, 'info').mockImplementation(() => undefined)
})

afterEach(async () => {
	vi.unstubAllEnvs()
	vi.restoreAllMocks()
	await Promise.all(
		servers.map((server) => new Promise((resolve) => server.close(resolve))),
	)
})

describe('the run of a web suite', () => {
	it('is opened before the first test and removed after the last', async () => {
		const own = process.env.CONSOLE_ORIGIN

		await setup(PROJECT as never)

		expect(process.env[RUN_ID_VARIABLE]).toBe(RUN)
		// the site names the others; the address given by hand is kept
		expect(process.env.AUTH_APP_URL).toBe(auth)
		expect(process.env.CONSOLE_ORIGIN).toBe(own)

		await teardown()

		expect(received).toEqual([
			'POST /api/v1/test/runs',
			'POST /api/v1/test-run-probe',
			`DELETE /api/v1/test/runs/${RUN}`,
		])
	})

	it('is opened for a site that names no other', async () => {
		site.origins = undefined

		await setup(PROJECT as never)

		expect(process.env[RUN_ID_VARIABLE]).toBe(RUN)
		expect(process.env.AUTH_APP_URL).toBeUndefined()
	})

	it('is not opened when another site calls another API', async () => {
		authSite.apiBaseUrl = 'https://api.other.com'

		await expect(setup(PROJECT as never)).rejects.toThrow(
			`the auth site at ${auth} calls https://api.other.com`,
		)
		expect(received).toEqual([])
	})

	it('is opened when another site is not up: no test goes through it', async () => {
		site.origins = {
			auth: 'http://127.0.0.1:1',
		}

		await setup(PROJECT as never)

		expect(process.env[RUN_ID_VARIABLE]).toBe(RUN)
	})

	it('is removed at once when the product routes do not see it', async () => {
		seenRun = 'none'

		await expect(setup(PROJECT as never)).rejects.toThrow(
			'does not see the run a request names',
		)
		expect(received.at(-1)).toBe(`DELETE /api/v1/test/runs/${RUN}`)
	})

	it('is not opened when the site is not served', async () => {
		siteStatus = 404

		await expect(setup(PROJECT as never)).rejects.toThrow(
			'answered 404: the console site is not served there',
		)
		expect(received).toEqual([])
	})

	it('says when the ledger stays for the sweeper', async () => {
		ledgerRemoved = false
		await setup(PROJECT as never)

		await teardown()

		expect(console.info).toHaveBeenLastCalledWith(
			expect.stringContaining('the ledger stays'),
		)
	})

	it('has nothing to remove when it was never opened', async () => {
		await teardown()

		expect(received).toEqual([])
	})
})
