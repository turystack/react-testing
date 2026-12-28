/** Where the runner keeps the local target it chose: every worker inherits it. */
export declare const LOCAL_TARGET_VARIABLE: 'E2E_LOCAL_TARGET'

/** What the runner chose for the local target of a run. */
export type LocalTarget = {
	apiKey: string
	apiPort: number
	/** Each previewed site's address, by app folder. */
	sites: Record<string, string>
}

/** The local target of this run, or `undefined` on a stage. */
export declare function readLocalTarget(
	environment?: Record<string, string | undefined>,
): LocalTarget | undefined
