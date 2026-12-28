let configured

/**
 * Called once, from the `vitest.setup.ts` of the package under test: its
 * locales, its base messages, its denial codes and its own providers. Calling
 * it again replaces the whole configuration.
 */
export function configureTestHarness(configuration) {
	configured = configuration
}

/** What `configureTestHarness` was given; a spec that runs without it fails here. */
export function testHarnessConfiguration() {
	if (!configured) {
		throw new Error(
			'configureTestHarness must be called in the vitest.setup.ts of the package',
		)
	}

	return configured
}
