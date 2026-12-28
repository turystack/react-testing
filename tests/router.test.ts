import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { useTranslations } from 'use-intl'
import { beforeEach, describe, expect, it } from 'vitest'

import { testCatalog, testMessages } from './support/test-catalog.js'

import {
	configureTestHarness,
	renderHookWithProviders,
	renderWithProviders,
} from '../unit/index.js'

function Where() {
	const pathname = useLocation({
		select: (location) => location.pathname,
	})

	return createElement('output', null, pathname)
}

function Navigation() {
	const navigate = useNavigate()
	const translate = useTranslations('greeting')

	return createElement(
		'nav',
		null,
		createElement(Where),
		createElement(
			Link,
			{
				to: '/orders',
			},
			'Orders',
		),
		createElement(
			'button',
			{
				onClick: () => {
					navigate({
						to: '/settings',
					})
				},
				type: 'button',
			},
			translate('hello'),
		),
	)
}

beforeEach(() => {
	configureTestHarness({
		catalog: testCatalog,
		messages: testMessages.en,
	})
})

describe('the memory router', () => {
	it('starts on "/" and follows a Link', async () => {
		renderWithProviders(createElement(Navigation), {
			router: true,
		})

		expect((await screen.findByRole('status')).textContent).toBe('/')

		fireEvent.click(
			screen.getByRole('link', {
				name: 'Orders',
			}),
		)

		await waitFor(() => {
			expect(screen.getByRole('status').textContent).toBe('/orders')
		})
	})

	it('starts on the last initial entry and follows useNavigate, under the inner providers', async () => {
		renderWithProviders(createElement(Navigation), {
			router: {
				initialEntries: [
					'/',
					'/orders/order-1',
				],
			},
		})

		expect((await screen.findByRole('status')).textContent).toBe(
			'/orders/order-1',
		)

		// The button's words come from the messages: the element is rendered
		// inside the locale, under the router.
		fireEvent.click(
			screen.getByRole('button', {
				name: 'Hello',
			}),
		)

		await waitFor(() => {
			expect(screen.getByRole('status').textContent).toBe('/settings')
		})
	})

	it('runs a hook under the router, inside the cache', async () => {
		const { result } = renderHookWithProviders(
			() => ({
				client: useQueryClient(),
				pathname: useLocation().pathname,
			}),
			{
				router: {
					initialEntries: [
						'/orders',
					],
				},
			},
		)

		await waitFor(() => {
			expect(result.current?.pathname).toBe('/orders')
		})
		expect(result.current.client).toBeDefined()
	})

	it('is off by default: the element mounts at once, with no router', () => {
		renderWithProviders(createElement('p', null, 'Orders'))

		expect(screen.getByText('Orders')).toBeTruthy()
		expect(screen.queryByRole('status')).toBeNull()
	})
})
