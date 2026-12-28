/** The methods that never change anything, allowed in every stage. */
const READS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * A write the web suite refused to let the browser send in `prd`. The
 * production smoke stays at the edge: the page reads, and writes only through
 * the routes the app's config lists as reversible inside the run's own tenant
 * — signing in. Anything else is proved in `stg`, never in front of real
 * customers. The same rule, and the same message, as the API's suite.
 */
export class ProductionEdgeRefusal extends Error {
	constructor(route) {
		super(
			`${route} refused in prd: the production smoke only reads, and writes through the routes listed in productionWriteRoutes. Run this case outside production (runIf(outsideProduction())(…)) or list the route if it is reversible inside the run's tenant.`,
		)
		this.name = 'ProductionEdgeRefusal'
	}
}

/** `POST /api/v1/console/workspaces/{workspace_id}` → a matcher of the path. */
function routePattern(route) {
	const [method = '', path = ''] = route.trim().split(/\s+/u)
	const source = path
		.split(/\{[^}]+\}/u)
		.map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
		.join('[^/]+')

	return {
		method: method.toUpperCase(),
		path: new RegExp(`^${source}$`, 'u'),
	}
}

/**
 * Throws `ProductionEdgeRefusal` for a write in `prd` whose route is not one
 * of `writeRoutes` (`METHOD /path/{param}`). Any stage but `prd`, and any
 * read, passes.
 */
export function assertWithinProductionEdge(target, request, writeRoutes) {
	const method = request.method.toUpperCase()

	if (target.stage !== 'prd' || READS.has(method)) {
		return
	}

	const path = new URL(request.path, 'http://edge.invalid').pathname
	const listed = writeRoutes
		.map(routePattern)
		.some((route) => route.method === method && route.path.test(path))

	if (!listed) {
		throw new ProductionEdgeRefusal(`${method} ${path}`)
	}
}
