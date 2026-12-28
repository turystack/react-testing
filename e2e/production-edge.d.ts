import type { StageTarget } from '@turystack/testing-client'

/** A write the suite refused to let the browser send in `prd`. */
export declare class ProductionEdgeRefusal extends Error {
	constructor(route: string)
}

/** Throws `ProductionEdgeRefusal` for a `prd` write outside `writeRoutes` (`METHOD /path/{param}`). */
export declare function assertWithinProductionEdge(
	target: Pick<StageTarget, 'stage'>,
	request: {
		method: string
		path: string
	},
	writeRoutes: readonly string[],
): void
