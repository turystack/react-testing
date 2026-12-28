import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { useDataOutcome } from '@turystack/react-hooks'
import { useLocaleSwitch } from '@turystack/react-i18n'
import {
	Protected,
	useColorScheme,
	usePermissions,
	useTuryMessages,
} from '@turystack/react-ui'
import { createElement, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'
import { beforeEach, describe, expect, it } from 'vitest'

import {
	type TestLocale,
	testCatalog,
	testMessages,
} from './support/test-catalog.js'

import {
	apiFailure,
	configureTestHarness,
	renderHookWithProviders,
	renderWithProviders,
	type TestHarnessChildren,
	testHarnessConfiguration,
} from '../unit/index.js'

function Greeting() {
	const translate = useTranslations('greeting')

	return createElement('p', null, translate('hello'))
}

function LocaleSwitcher() {
	const { switchLocale } = useLocaleSwitch<TestLocale>()

	return createElement(
		'button',
		{
			onClick: () => switchLocale('pt-BR'),
			type: 'button',
		},
		'Português',
	)
}

function SignOutLabel() {
	return createElement('span', null, useTuryMessages().accountMenu.signOut)
}

function deniedRead(code: string) {
	return {
		error: apiFailure(403, code, 'Refused'),
		isFetching: false,
		isPending: false,
		refetch: () => undefined,
	}
}

beforeEach(() => {
	configureTestHarness({
		catalog: testCatalog,
		messages: testMessages.en,
	})
})

describe('configureTestHarness', () => {
	it('hands back what it was given, the last call winning', () => {
		const denialCodes = [
			'iam.out_of_scope',
		]

		configureTestHarness({
			catalog: testCatalog,
			denialCodes,
			messages: testMessages['pt-BR'],
		})

		expect(testHarnessConfiguration()).toEqual({
			catalog: testCatalog,
			denialCodes,
			messages: testMessages['pt-BR'],
		})
	})
})

describe('renderWithProviders', () => {
	it('mounts the element under the base locale and its messages', () => {
		renderWithProviders(createElement(Greeting))

		expect(screen.getByText('Hello')).toBeTruthy()
		expect(document.documentElement.lang).toBe('en')
	})

	it('mounts the locale and messages a spec asks for', () => {
		renderWithProviders(createElement(Greeting), {
			locale: 'pt-BR',
			messages: testMessages['pt-BR'],
		})

		expect(screen.getByText('Olá')).toBeTruthy()
		expect(document.documentElement.lang).toBe('pt-BR')
	})

	it('switches the locale through useLocaleSwitch, messages and component messages alike', async () => {
		renderWithProviders(
			createElement(
				'div',
				null,
				createElement(Greeting),
				createElement(SignOutLabel),
				createElement(LocaleSwitcher),
			),
		)

		expect(screen.getByText('Sign out')).toBeTruthy()

		fireEvent.click(
			screen.getByRole('button', {
				name: 'Português',
			}),
		)

		expect(await screen.findByText('Olá')).toBeTruthy()
		expect(screen.getByText('Sair')).toBeTruthy()
	})

	it('mounts React UI in the light scheme, with the component messages of the locale', () => {
		const { result } = renderHookWithProviders(() => ({
			colorScheme: useColorScheme().colorScheme,
			signOut: useTuryMessages().accountMenu.signOut,
		}))

		expect(result.current).toEqual({
			colorScheme: 'light',
			signOut: 'Sign out',
		})
	})

	it('hands the permissions to every Protected, and none when absent', () => {
		const orders = () =>
			createElement(Protected, {
				// biome-ignore lint/correctness/noChildrenProp: without JSX, the props type of a component whose children are required has to carry them.
				children: 'Orders',
				fallback: 'No access',
				permissionIds: [
					'orders.read',
				],
			})

		const allowed = renderWithProviders(orders(), {
			permissions: [
				'orders.read',
			],
		})

		expect(screen.getByText('Orders')).toBeTruthy()
		allowed.unmount()

		renderWithProviders(orders())

		expect(screen.getByText('No access')).toBeTruthy()
		expect(screen.queryByText('Orders')).toBeNull()
	})

	it('reads a configured denial code as denied, in the dictionary words', () => {
		configureTestHarness({
			catalog: testCatalog,
			denialCodes: [
				'iam.out_of_scope',
			],
			messages: testMessages.en,
		})

		const { result } = renderHookWithProviders(() =>
			useDataOutcome({
				query: deniedRead('iam.out_of_scope'),
			}),
		)

		expect(result.current).toMatchObject({
			reason: 'Outside your scope',
			status: 'denied',
		})
	})

	it('keeps a code nobody configured an error', () => {
		const { result } = renderHookWithProviders(() =>
			useDataOutcome({
				query: deniedRead('iam.out_of_scope'),
			}),
		)

		expect(result.current.status).toBe('error')
	})
})

describe('the query cache', () => {
	it('is a fresh one per render, that never retries', async () => {
		let calls = 0
		const first = renderHookWithProviders(() => ({
			client: useQueryClient(),
			query: useQuery({
				queryFn: async () => {
					calls += 1
					throw new Error('refused')
				},
				queryKey: [
					'orders',
				],
			}),
		}))
		const second = renderHookWithProviders(() => useQueryClient())

		await waitFor(() => {
			expect(first.result.current.query.status).toBe('error')
		})
		expect(calls).toBe(1)
		expect(first.result.current.client).not.toBe(second.result.current)
		expect(
			first.result.current.client.getDefaultOptions().mutations?.retry,
		).toBe(false)
	})

	it('is the injected one when a spec passes its own', () => {
		const queryClient = new QueryClient()
		queryClient.setQueryData(
			[
				'orders',
			],
			[
				'order-1',
			],
		)

		const { result } = renderHookWithProviders(() => useQueryClient(), {
			queryClient,
		})

		expect(result.current).toBe(queryClient)
		expect(
			result.current.getQueryData([
				'orders',
			]),
		).toEqual([
			'order-1',
		])
	})

	it('keeps its cache across a rerender', () => {
		const { rerender, result } = renderHookWithProviders(() => useQueryClient())
		const firstClient = result.current

		rerender()

		expect(result.current).toBe(firstClient)
	})
})

describe('renderHookWithProviders', () => {
	it('starts the hook on initialProps and rerenders it with new ones, same cache', () => {
		const { rerender, result } = renderHookWithProviders(
			({ orderId }: { orderId: string }) => ({
				client: useQueryClient(),
				greeting: useTranslations('greeting')('hello'),
				orderId,
			}),
			{
				initialProps: {
					orderId: 'order-1',
				},
			},
		)
		const firstClient = result.current.client

		expect(result.current).toMatchObject({
			greeting: 'Hello',
			orderId: 'order-1',
		})

		rerender({
			orderId: 'order-2',
		})

		expect(result.current.orderId).toBe('order-2')
		expect(result.current.client).toBe(firstClient)
	})
})

describe('the configured wrapper', () => {
	it('mounts inside the cache and outside the permissions', () => {
		const queryClient = new QueryClient()
		const seen: {
			client?: QueryClient
			permissions?: unknown
		} = {}

		function Session({ children }: TestHarnessChildren): ReactNode {
			seen.client = useQueryClient()
			seen.permissions = usePermissions().permissions

			return createElement(
				'section',
				{
					'aria-label': 'Session',
				},
				children,
			)
		}

		configureTestHarness({
			catalog: testCatalog,
			messages: testMessages.en,
			wrapper: Session,
		})

		renderWithProviders(createElement(Greeting), {
			permissions: [
				'orders.read',
			],
			queryClient,
		})

		const session = screen.getByRole('region', {
			name: 'Session',
		})

		expect(session.textContent).toBe('Hello')
		expect(seen.client).toBe(queryClient)
		// The wrapper sits outside ProtectedProvider: it sees the default
		// context, not the permissions of the render.
		expect(seen.permissions).not.toEqual([
			'orders.read',
		])
	})
})
