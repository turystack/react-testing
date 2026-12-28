import { AxiosError, AxiosHeaders } from 'axios'
import { describe, expect, it } from 'vitest'

import { apiFailure, networkFailure } from '../unit/index.js'

describe('apiFailure', () => {
	it('carries the API error body, its metadata under the fields of the contract', () => {
		const failure = apiFailure(409, 'orders.conflict', 'Already paid', {
			code: 'overwritten',
			order_id: 'order-1',
		})

		expect(failure).toBeInstanceOf(AxiosError)
		expect(failure.message).toBe('Request failed with status code 409')
		expect(failure.status).toBe(409)
		expect(failure.response?.status).toBe(409)
		expect(failure.response?.statusText).toBe('')
		expect(failure.response?.data).toEqual({
			code: 'orders.conflict',
			message: 'Already paid',
			order_id: 'order-1',
			status_code: 409,
		})
	})

	it('answers a client error as a bad request and a server error as a bad response', () => {
		expect(apiFailure(404, 'orders.not_found', 'Missing').code).toBe(
			AxiosError.ERR_BAD_REQUEST,
		)
		expect(apiFailure(499, 'app.closed', 'Closed').code).toBe(
			AxiosError.ERR_BAD_REQUEST,
		)
		expect(apiFailure(500, 'app.unexpected', 'Broken').code).toBe(
			AxiosError.ERR_BAD_RESPONSE,
		)
		expect(apiFailure(503, 'app.unavailable', 'Later').code).toBe(
			AxiosError.ERR_BAD_RESPONSE,
		)
	})

	it('hands the response headers over as Axios headers', () => {
		const failure = apiFailure(
			429,
			'app.too_many_requests',
			'Slow down',
			{},
			{
				'retry-after': '30',
			},
		)
		const headers = failure.response?.headers

		expect(headers).toBeInstanceOf(AxiosHeaders)
		expect(headers?.['retry-after']).toBe('30')
	})

	it('has empty metadata and headers when none are given', () => {
		const failure = apiFailure(403, 'iam.out_of_scope', 'Not yours')

		expect(failure.response?.data).toEqual({
			code: 'iam.out_of_scope',
			message: 'Not yours',
			status_code: 403,
		})
		expect(failure.config?.headers).toBeInstanceOf(AxiosHeaders)
	})
})

describe('networkFailure', () => {
	it('is a request with no answer at all', () => {
		const failure = networkFailure()

		expect(failure).toBeInstanceOf(AxiosError)
		expect(failure.code).toBe(AxiosError.ERR_NETWORK)
		expect(failure.message).toBe('Network Error')
		expect(failure.response).toBeUndefined()
		expect(failure.config?.headers).toBeInstanceOf(AxiosHeaders)
	})
})
