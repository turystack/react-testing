/** Where the runner keeps the local target it chose: every worker inherits it. */
export const LOCAL_TARGET_VARIABLE = 'E2E_LOCAL_TARGET'

/**
 * The local target of this run — the API's port, the key of its test
 * audience and each site's address — or `undefined` on a stage.
 */
export function readLocalTarget(environment = process.env) {
	const kept = environment[LOCAL_TARGET_VARIABLE]

	return kept ? JSON.parse(kept) : undefined
}
