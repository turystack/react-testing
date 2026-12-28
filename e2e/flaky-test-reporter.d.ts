/** Where the report of a web suite goes, beside its config. */
export declare const E2E_RESULTS_DIRECTORY: 'e2e-results'

type ReportedTest = {
	location: {
		file: string
	}
	outcome(): string
	results: readonly unknown[]
	titlePath(): string[]
}

/** The cases that passed only on a retry, in `e2e-results/flaky.json`. */
export default class FlakyTestReporter {
	onBegin(
		config: {
			configFile?: string
			rootDir: string
		},
		suite: {
			allTests(): ReportedTest[]
		},
	): void
	onEnd(): void
	printsToStdio(): boolean
}
