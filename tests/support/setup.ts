import { beforeEach } from 'vitest'

/**
 * What a package's `vitest.setup.ts` gives its specs besides the harness:
 * browser storage emptied — the chosen locale and colour scheme live there —
 * and the `matchMedia` jsdom lacks, which React UI's toaster asks for the
 * colour scheme.
 */
beforeEach(() => {
	localStorage.clear()
	sessionStorage.clear()
})

function ignore() {
	return undefined
}

window.matchMedia = (query: string): MediaQueryList => ({
	addEventListener: ignore,
	addListener: ignore,
	dispatchEvent: () => false,
	matches: false,
	media: query,
	onchange: null,
	removeEventListener: ignore,
	removeListener: ignore,
})
