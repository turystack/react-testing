import type { PlaywrightTestConfig } from '@playwright/test'

/** Where a run's target is kept: every worker inherits it. */
export declare const E2E_TARGET_VARIABLE: 'E2E_TARGET'

/** The files of a web app's suite, under its `e2e/`: `<flow>.e2e.test.ts`. */
export declare const E2E_TEST_FILES: RegExp

/** The tag of a critical case: the only ones the smoke runs. */
export declare const SMOKE_TAG: '@smoke'

/** `local` starts the API and previews the sites; `stage` reaches them as deployed. */
export type E2eTarget = 'local' | 'stage'

export type E2eProjectName =
	| 'local'
	| 'local-smoke'
	| 'stage-full'
	| 'stage-smoke'

/** Each project's target, retries and, for the smoke, the tag it runs. */
export declare const E2E_PROJECTS: Record<
	E2eProjectName,
	{
		grep?: RegExp
		retries: number
		target: E2eTarget
	}
>

export type PlaywrightE2eConfigOptions = {
	/** The app whose site the browser opens: its folder under `apps/`. */
	app: string
	/**
	 * `.env` files read under the shell, relative to `root` — a variable the
	 * shell exported wins. Absent in a workflow, where a stage's values come
	 * from SSM.
	 */
	environmentFiles?: readonly string[]
	/**
	 * The locale the browser asks for (`en-US`): the app's base locale, so
	 * the screens answer in the words the tests read from its messages.
	 */
	locale: string
	/**
	 * What the `local` project starts, relative to `root`: the API's folder
	 * and the script that serves its local target (`e2e:serve`, called with
	 * `--port`), and each site the run
	 * opens — this app and the sign-in app at least — by app folder, its
	 * built `dist/` behind `vite preview`.
	 */
	localTarget: {
		api: {
			folder: string
			script: string
		}
		sites: Record<string, string>
	}
	/**
	 * `METHOD /path/{param}`: the only writes the browser may send to the API
	 * in `prd`, each reversible inside the run's own tenant (signing in).
	 */
	productionWriteRoutes: readonly string[]
	/** The app's folder, or the config's `import.meta.url`. */
	root: string
}

/** Every `.env` file's values under the shell's, the first file winning. */
export declare function loadEnvironmentFiles(files: readonly string[]): void

/** The projects a command line asks for. */
export declare function requestedProjects(
	commandLine: readonly string[],
): string[]

/** The one target of a run: decided already, or shared by the requested projects. */
export declare function targetOf(
	commandLine: readonly string[],
	environment: Record<string, string | undefined>,
): E2eTarget

/**
 * The Playwright config of a web app's E2E suite: one suite, two targets,
 * projects `local`, `local-smoke`, `stage-smoke` and `stage-full`, one run per execution,
 * the report in `e2e-results/`.
 */
export declare function playwrightE2eConfig(
	options: PlaywrightE2eConfigOptions,
): PlaywrightTestConfig<
	unknown,
	{
		app: string
		productionWriteRoutes: string[]
	}
>
