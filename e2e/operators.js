/**
 * A platform operator of the run, signed in: the page has been sent to the
 * sign-in app with an authorization in progress, and the test audience
 * (`POST /test/runs/{run_id}/operators`) hands the run an operator — a
 * person at the run's address with a platform role, removed by the cleanup —
 * who completes that authorization; the browser then follows it back to the
 * app with the code, as after a sign-in. An operator has no password to type.
 * With `keys`, the operator holds those and no other — a run-scoped platform
 * role of their own — to prove a screen or a route refuses who lacks a key.
 *
 * The same on the local target and on every stage, `prd` included: no
 * provisioner of the local target is needed.
 */
export async function signInOperator(page, options) {
	await page.waitForURL((url) => url.searchParams.has('transaction_id'), {
		waitUntil: 'commit',
	})

	const transactionId = new URL(page.url()).searchParams.get('transaction_id')
	const operator = await options.run.createOperator(
		options.label ?? 'operator',
		{
			...(options.keys === undefined
				? {}
				: {
						keys: options.keys,
					}),
			transactionId,
		},
	)

	if (typeof operator.redirect_to !== 'string') {
		throw new Error(
			`the test audience handed an operator but completed no authorization: ${JSON.stringify(operator)}`,
		)
	}

	await page.goto(operator.redirect_to)

	return {
		email: operator.email,
		organizationId: operator.organization_id,
		userId: operator.user_id,
	}
}
