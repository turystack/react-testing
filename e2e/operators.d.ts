import type { Page } from '@playwright/test'

import type { TestRunClient } from '@turystack/testing-client'

/**
 * A platform operator of the run, signed in on a page sent to the sign-in
 * app: the test audience hands the run the operator and completes the
 * page's authorization for them. On every target.
 */
export declare function signInOperator(
	page: Page,
	options: {
		/** The execution's run: the `run` fixture. */
		run: Pick<TestRunClient, 'createOperator'>
		/** Names the operator's address in the run; `operator` when absent. */
		label?: string
		/**
		 * The only keys the operator holds, each of the platform audience: a
		 * run-scoped platform role of their own. Absent: the platform's
		 * operator role. The same label with other keys is refused (409).
		 */
		keys?: readonly string[]
	},
): Promise<{
	email: string
	organizationId: string
	userId: string
}>
