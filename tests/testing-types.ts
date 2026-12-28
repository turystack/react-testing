import { QueryClient } from '@tanstack/react-query'
import type { RenderHookResult, RenderResult } from '@testing-library/react'
import type { AxiosError } from 'axios'
import { createElement, type ReactNode } from 'react'
import { expectTypeOf } from 'vitest'

import { testCatalog, testMessages } from './support/test-catalog.js'

import {
	apiFailure,
	configureTestHarness,
	networkFailure,
	renderHookWithProviders,
	renderWithProviders,
	type TestHarnessChildren,
	type TestHarnessConfiguration,
	testHarnessConfiguration,
} from '../unit/index.js'

/**
 * Checked by `tsc` (`check:types`), never run: the declarations against the
 * libraries' own types. Every `@ts-expect-error` is a misuse the types must
 * refuse; an unused one fails the check.
 */
function Session({ children }: TestHarnessChildren): ReactNode {
	return children
}

configureTestHarness({
	catalog: testCatalog,
	denialCodes: [
		'iam.out_of_scope',
	],
	messages: testMessages.en,
	wrapper: Session,
})

// @ts-expect-error the catalogue is required
configureTestHarness({
	messages: testMessages.en,
})

configureTestHarness({
	catalog: testCatalog,
	messages: {
		// @ts-expect-error the messages are the catalogue's
		greeting: 'Hello',
	},
})

configureTestHarness({
	catalog: testCatalog,
	messages: testMessages.en,
	// @ts-expect-error a wrapper takes children
	wrapper: (properties: { session: string }) => properties.session,
})

expectTypeOf(
	testHarnessConfiguration(),
).toEqualTypeOf<TestHarnessConfiguration>()

expectTypeOf(
	renderWithProviders(createElement('p'), {
		locale: 'pt-BR',
		messages: testMessages['pt-BR'],
		permissions: [
			'orders.read',
		],
		queryClient: new QueryClient(),
		router: {
			initialEntries: [
				'/orders',
			],
		},
	}),
).toEqualTypeOf<RenderResult>()

renderWithProviders(createElement('p'), {
	router: true,
})

renderWithProviders(createElement('p'), {
	// @ts-expect-error the router option is a flag or its entries
	router: '/orders',
})

renderWithProviders(createElement('p'), {
	// @ts-expect-error the cache is a QueryClient
	queryClient: {},
})

// @ts-expect-error the element is a React element
renderWithProviders('Orders')

expectTypeOf(renderHookWithProviders(() => 1)).toEqualTypeOf<
	RenderHookResult<number, undefined>
>()

const withProps = renderHookWithProviders(
	({ orderId }: { orderId: string }) => orderId.length,
	{
		initialProps: {
			orderId: 'order-1',
		},
		router: true,
	},
)

expectTypeOf(withProps).toEqualTypeOf<
	RenderHookResult<
		number,
		{
			orderId: string
		}
	>
>()

withProps.rerender({
	orderId: 'order-2',
})

withProps.rerender({
	// @ts-expect-error the next props have the hook's shape
	orderId: 2,
})

renderHookWithProviders(({ orderId }: { orderId: string }) => orderId, {
	initialProps: {
		// @ts-expect-error the first props have the hook's shape
		orderId: 1,
	},
})

expectTypeOf(
	apiFailure(
		403,
		'iam.out_of_scope',
		'Not yours',
		{
			scope: 'org-1',
		},
		{
			'retry-after': '30',
		},
	),
).toEqualTypeOf<AxiosError>()

apiFailure(
	429,
	'app.too_many_requests',
	'Slow down',
	{},
	{
		// @ts-expect-error a header value is a string
		'retry-after': 30,
	},
)

expectTypeOf(networkFailure()).toEqualTypeOf<AxiosError>()
