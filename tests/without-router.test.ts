import { screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { testCatalog, testMessages } from './support/test-catalog.js'

let importFailure: Error | undefined

/**
 * `await import(…)` of the router rejects with this error, as it does in a
 * package that does not have it installed. Vitest wraps what a mock's factory
 * throws, which hides the error's code: so the mocked module loads first, and
 * from then on it is a thenable that rejects with the error itself.
 */
async function routerImportFailsWith(error: Error) {
	vi.doMock('@tanstack/react-router', () => ({
		// biome-ignore lint/suspicious/noThenProperty: the rejection of the import itself.
		get then() {
			const failure = importFailure

			return failure
				? (_resolve: unknown, reject: (reason: Error) => void) =>
						reject(failure)
				: undefined
		},
	}))
	await import('@tanstack/react-router')
	importFailure = error
}

async function harness() {
	const unit = await import('../unit/index.js')

	unit.configureTestHarness({
		catalog: testCatalog,
		messages: testMessages.en,
	})

	return unit
}

beforeEach(() => {
	vi.resetModules()
	importFailure = undefined
})

afterEach(() => {
	vi.doUnmock('@tanstack/react-router')
})

// Each case loads React UI anew, which takes longer than a render.
describe('a package without @tanstack/react-router', {
	timeout: 30_000,
}, () => {
	it.each([
		[
			'Node',
			Object.assign(new Error('not there'), {
				code: 'ERR_MODULE_NOT_FOUND',
			}),
		],
		[
			'Vite',
			new Error('Failed to resolve import "@tanstack/react-router"'),
		],
	])(
		'mounts without a router, and names the missing package when a spec asks for one (%s)',
		async (_runtime, error) => {
			await routerImportFailsWith(error)

			const { renderWithProviders } = await harness()

			renderWithProviders(createElement('p', null, 'Orders'))

			expect(screen.getByText('Orders')).toBeTruthy()
			expect(() =>
				renderWithProviders(createElement('p', null, 'Orders'), {
					router: true,
				}),
			).toThrow(
				'renderWithProviders({ router }) needs @tanstack/react-router installed in the package',
			)
		},
	)

	it('does not hide a router that is installed and broken', async () => {
		await routerImportFailsWith(new Error('router broke while loading'))

		await expect(harness()).rejects.toThrow('router broke while loading')
	})
})
