import type { QueryClient } from '@tanstack/react-query'
import type { RenderHookResult, RenderResult } from '@testing-library/react'
import type { LocaleCatalog } from '@turystack/react-i18n'
import type { PermissionId } from '@turystack/react-ui'
import type { AxiosError } from 'axios'
import type { ComponentType, ReactElement, ReactNode } from 'react'
import type { AbstractIntlMessages, Locale } from 'use-intl'

/** What a provider of the harness wraps: the rest of the tree. */
export type TestHarnessChildren = {
	children: ReactNode
}

/**
 * What a package tells the harness once, in its `vitest.setup.ts`: its locales
 * and base messages, the codes that mean "you may not see this" and, in a
 * product app, its own providers — so every spec mounts under the providers
 * its root mounts, and no package keeps a copy of the harness.
 */
export type TestHarnessConfiguration<
	TLocale extends string = string,
	TMessages extends AbstractIntlMessages = AbstractIntlMessages,
> = {
	/** The package's locales, as its `src/i18n` declares them; `LocaleProvider` switches between them. */
	catalog: LocaleCatalog<TLocale, TMessages>
	/** The base locale's messages, every spec's unless it passes its own. */
	messages: TMessages
	/**
	 * The package's denial codes (`iam.out_of_scope`…), besides the libraries'
	 * own: a read refused with one reaches `useDataOutcome` as `denied`.
	 */
	denialCodes?: readonly string[]
	/**
	 * The package's own providers — a product app's session and its end —
	 * mounted inside the query cache and the router, outside the permissions.
	 */
	wrapper?: ComponentType<TestHarnessChildren>
}

/** The memory router a spec mounts its element under. */
export type TestRouterOptions = {
	/** The history the router starts with, the last entry current; `['/']` when absent. */
	initialEntries?: string[]
}

export type TestRenderOptions = {
	/** The locale of this render; the catalogue's base locale when absent. */
	locale?: Locale
	/** The messages of this render, instead of the configured ones. */
	messages?: AbstractIntlMessages
	/**
	 * What the signed-in person may do, for every `Protected` the spec
	 * renders; none held when absent, as with no provider at all.
	 */
	permissions?: PermissionId[]
	/**
	 * The cache of this render — a spec that seeds or reads it passes its own;
	 * a fresh one that never retries when absent.
	 */
	queryClient?: QueryClient
	/**
	 * A memory router around the element, whose root route renders it on
	 * every path, so a `Link` or `useNavigate` under test moves its history.
	 * Off by default. The element mounts once the router has loaded: query it
	 * with `findBy…`, not `getBy…`.
	 */
	router?: boolean | TestRouterOptions
}

/** Called once, from the package's `vitest.setup.ts`; calling it again replaces the configuration. */
export declare function configureTestHarness<
	TLocale extends string,
	TMessages extends AbstractIntlMessages,
>(configuration: TestHarnessConfiguration<TLocale, TMessages>): void

/** What `configureTestHarness` was given; throws when it was never called. */
export declare function testHarnessConfiguration(): TestHarnessConfiguration

/**
 * Mounts `ui` under the providers the package's root mounts, outer to inner:
 * `LocaleProvider` → `TuryProvider` → `QueryClientProvider` → the memory
 * router, when asked → the configured `wrapper` → `ProtectedProvider` →
 * `DataOutcomeContext`. A spec mounts through it and never declares a
 * wrapper (TST-8).
 */
export declare function renderWithProviders(
	ui: ReactElement,
	options?: TestRenderOptions,
): RenderResult

/** What `renderHookWithProviders` takes: the render's options and the hook's first props. */
export type TestRenderHookOptions<Props> = TestRenderOptions & {
	/** The props of the first render; `rerender(next)` passes the next ones. */
	initialProps?: Props
}

/**
 * Runs `hook` under the same providers as `renderWithProviders`. Its props
 * start as `initialProps`, and a spec's `rerender(next)` hands it new ones
 * under the same providers, cache and router.
 */
export declare function renderHookWithProviders<Result, Props = undefined>(
	hook: (props: Props) => Result,
	options?: TestRenderHookOptions<Props>,
): RenderHookResult<Result, Props>

/**
 * A refusal exactly as the SDK's client throws it: an `AxiosError` whose
 * response carries the API's error body (`{ code, message, status_code }` and
 * the rest of its fields). A spec rejects a call with it instead of shaping
 * the error by hand, so the screen reads the code the way it does in the app.
 */
export declare function apiFailure(
	status: number,
	code: string,
	message: string,
	metadata?: Readonly<Record<string, unknown>>,
	headers?: Readonly<Record<string, string>>,
): AxiosError

/** A request that got no answer at all: the network failed, or the deadline passed. */
export declare function networkFailure(): AxiosError
