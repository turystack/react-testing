import { RUN_ID_VARIABLE } from './global-setup.js'
import { readStageTarget, TestAudienceClient } from '@turystack/testing-client'

/**
 * Removes everything the run created — `DELETE /test/runs/{run_id}`: the
 * database down the relations, then each provider, then the ledger — after
 * the last test, whether it passed or not.
 */
export default async function teardown() {
	const runId = process.env[RUN_ID_VARIABLE]

	if (!runId) {
		return
	}

	const report = await new TestAudienceClient(readStageTarget())
		.run(runId)
		.cleanup()

	console.info(
		`E2E run ${runId} cleaned: ${JSON.stringify(report.tables)}${report.ledger_removed ? '' : ' — the ledger stays: a provider failed, the Test Sweeper retries'}`,
	)
}
