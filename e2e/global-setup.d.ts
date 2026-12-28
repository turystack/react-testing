import type { FullConfig } from '@playwright/test'

import type { StageTarget } from '@turystack/testing-client'

/** Where the global setup leaves the run's id: every worker inherits it. */
export declare const RUN_ID_VARIABLE: 'E2E_RUN_ID'

/** The site's `/config.json`, checked against the target: the same API, the same stage. */
export declare function readSiteConfig(
	target: StageTarget,
	app: string,
): Promise<{
	apiBaseUrl: string
	origins: Record<string, string>
	stage: string
}>

/** Checks the site, opens the run and hands its id to every worker. */
export default function setup(config: FullConfig): Promise<void>
