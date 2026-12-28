import { createElement } from 'react'
import { describe, expect, it } from 'vitest'

import {
	renderHookWithProviders,
	renderWithProviders,
	testHarnessConfiguration,
} from '../unit/index.js'

// Its own file: Vitest gives each file a fresh module registry, so here the
// harness has never been configured.
const UNCONFIGURED =
	'configureTestHarness must be called in the vitest.setup.ts of the package'

describe('an unconfigured harness', () => {
	it('refuses to hand back a configuration', () => {
		expect(() => testHarnessConfiguration()).toThrow(UNCONFIGURED)
	})

	it('refuses to render, naming the call that is missing', () => {
		expect(() =>
			renderWithProviders(createElement('p', null, 'Orders')),
		).toThrow(UNCONFIGURED)
		expect(() => renderHookWithProviders(() => 'value')).toThrow(UNCONFIGURED)
	})
})
