import { AxiosError, AxiosHeaders } from 'axios'

function requestConfig() {
	return {
		headers: new AxiosHeaders(),
	}
}

/**
 * A refusal exactly as the SDK's client throws it: an `AxiosError` whose
 * response carries the API's error body (`{ code, message, status_code }` and
 * the rest of its fields). A spec rejects a call with it instead of shaping
 * the error by hand, so the screen reads the code the way it does in the app.
 */
export function apiFailure(status, code, message, metadata = {}, headers = {}) {
	const config = requestConfig()
	const clientCode =
		status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST

	return new AxiosError(
		`Request failed with status code ${status}`,
		clientCode,
		config,
		{},
		{
			config,
			data: {
				...metadata,
				code,
				message,
				status_code: status,
			},
			headers: new AxiosHeaders(headers),
			status,
			statusText: '',
		},
	)
}

/** A request that got no answer at all: the network failed, or the deadline passed. */
export function networkFailure() {
	return new AxiosError(
		'Network Error',
		AxiosError.ERR_NETWORK,
		requestConfig(),
	)
}
