import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

/** Where the report of a web suite goes, beside its config: the workflow uploads it. */
export const E2E_RESULTS_DIRECTORY = 'e2e-results'

/**
 * The cases that failed and then passed on a retry. The full suite retries
 * once, and what passed only then is reported as flaky — in the log and in
 * `e2e-results/flaky.json`, the same shape the API's suite writes — never
 * counted as a plain pass. The smoke retries nothing: a case that needs a
 * second try there is a bug.
 */
export default class FlakyTestReporter {
	onBegin(config, suite) {
		this.root = config.configFile ? dirname(config.configFile) : config.rootDir
		this.suite = suite
	}

	onEnd() {
		const flaky = this.suite
			.allTests()
			.filter((test) => test.outcome() === 'flaky')
			.map((test) => ({
				file: relative(this.root, test.location.file),
				name: test.titlePath().filter(Boolean).slice(2).join(' › '),
				retries: test.results.length - 1,
			}))
		const directory = join(this.root, E2E_RESULTS_DIRECTORY)

		mkdirSync(directory, {
			recursive: true,
		})
		writeFileSync(
			join(directory, 'flaky.json'),
			`${JSON.stringify(flaky, null, 2)}\n`,
		)

		for (const test of flaky) {
			console.warn(
				`flaky: ${test.file} › ${test.name} passed only after ${test.retries} retr${test.retries === 1 ? 'y' : 'ies'}`,
			)
		}
	}

	printsToStdio() {
		return false
	}
}
