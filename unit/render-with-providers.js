import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, renderHook } from '@testing-library/react'
import { DataOutcomeContext } from '@turystack/react-hooks'
import {
	LocaleProvider,
	useComponentMessages,
	useDataOutcomeConfig,
} from '@turystack/react-i18n'
import { ProtectedProvider, TuryProvider } from '@turystack/react-ui'
import { createContext, createElement, Fragment, use } from 'react'

import { testHarnessConfiguration } from './configure-test-harness.js'

/**
 * `@tanstack/react-router` is an optional peer: a package whose specs never
 * mount a router — `packages/web-ui`, which by law imports none — does not
 * need it installed, and then `router` is the one option it cannot ask for.
 */
const ROUTER = '@tanstack/react-router'

let routerLibrary

try {
	// A variable, not a literal: Vite resolves a literal import while it
	// transforms this file, and a package without the router would fail
	// there, before the `catch` could see it.
	routerLibrary = await import(/* @vite-ignore */ ROUTER)
} catch (error) {
	if (!isMissing(error)) {
		throw error
	}
}

function isMissing(error) {
	return (
		error?.code === 'ERR_MODULE_NOT_FOUND' ||
		/Cannot find (module|package)|Could not resolve|Failed to (load|resolve)/.test(
			String(error?.message),
		)
	)
}

/** The element a memory router's root route renders, inner providers included. */
const RoutedElementContext = createContext(null)

function RoutedElement() {
	return use(RoutedElementContext)
}

function EmptyRoute() {
	return null
}

/**
 * A router that knows one thing: the element. Its root route renders it on
 * every path, and a catch-all child keeps any path a spec navigates to from
 * being "not found" — so a `Link` or a `useNavigate` under test moves the
 * history, and the spec reads where it went from the location.
 */
function memoryRouter(router) {
	if (!routerLibrary) {
		throw new Error(
			'renderWithProviders({ router }) needs @tanstack/react-router installed in the package',
		)
	}

	const { createMemoryHistory, createRootRoute, createRoute, createRouter } =
		routerLibrary
	const initialEntries = (typeof router === 'object'
		? router.initialEntries
		: undefined) ?? ['/']
	const rootRoute = createRootRoute({
		component: RoutedElement,
	})
	const anyPath = createRoute({
		component: EmptyRoute,
		getParentRoute: () => rootRoute,
		path: '$',
	})

	return createRouter({
		history: createMemoryHistory({
			initialEntries,
		}),
		routeTree: rootRoute.addChildren([anyPath]),
	})
}

function Ui({ children }) {
	return createElement(
		TuryProvider,
		{
			defaultColorScheme: 'light',
			messages: useComponentMessages(),
		},
		children,
	)
}

function Outcomes({ children, denialCodes }) {
	const outcomeConfig = useDataOutcomeConfig({
		denialCodes,
	})

	return createElement(
		DataOutcomeContext,
		{
			value: outcomeConfig,
		},
		children,
	)
}

function queryClientOf(options) {
	if (options.queryClient) {
		return options.queryClient
	}

	return new QueryClient({
		defaultOptions: {
			mutations: {
				retry: false,
			},
			queries: {
				retry: false,
			},
		},
	})
}

/**
 * The providers an app's root mounts, in its order: the locale and its
 * messages, React UI's provider, a query cache that never retries, the memory
 * router when the spec asks for one, the package's own providers (`wrapper`:
 * a product app's session and its end) — then the permissions and the denial
 * codes. A spec mounts through it and never declares a wrapper (TST-8).
 *
 * The cache and the router are made once per render, so a spec's `rerender`
 * keeps what the first render fetched and where it navigated.
 */
function providers(options) {
	const configuration = testHarnessConfiguration()
	const queryClient = queryClientOf(options)
	const router = options.router ? memoryRouter(options.router) : undefined
	const Wrapper = configuration.wrapper ?? Fragment

	return function Providers({ children }) {
		const screens = createElement(
			Wrapper,
			null,
			createElement(
				ProtectedProvider,
				{
					permissions: options.permissions ?? [],
				},
				createElement(
					Outcomes,
					{
						denialCodes: configuration.denialCodes,
					},
					children,
				),
			),
		)
		const routed = router
			? createElement(
					RoutedElementContext,
					{
						value: screens,
					},
					createElement(routerLibrary.RouterProvider, {
						router,
					}),
				)
			: screens

		return createElement(
			LocaleProvider,
			{
				catalog: configuration.catalog,
				locale: options.locale ?? configuration.catalog.baseLocale,
				messages: options.messages ?? configuration.messages,
			},
			createElement(
				Ui,
				null,
				createElement(
					QueryClientProvider,
					{
						client: queryClient,
					},
					routed,
				),
			),
		)
	}
}

export function renderWithProviders(ui, options = {}) {
	return render(ui, {
		wrapper: providers(options),
	})
}

/**
 * `initialProps` goes to Testing Library as is, so a spec can `rerender` the
 * hook with new props under the same providers.
 */
export function renderHookWithProviders(hook, options = {}) {
	return renderHook(hook, {
		initialProps: options.initialProps,
		wrapper: providers(options),
	})
}
