import { fileURLToPath } from 'node:url'

import { web } from '@turystack/frontend-config/vitest'
import { mergeConfig } from 'vitest/config'

/**
 * This package's own suite: the test harness, tested the way an app uses it —
 * on the preset it ships, in jsdom.
 *
 * The Turystack libraries are linked from their checkout, each with its own
 * `node_modules`, so `react-ui` would otherwise import its React and
 * `react-i18n` its `use-intl`. Two Reacts break every hook, and two
 * `use-intl`s hide the messages from a reader of the other; `dedupe` makes
 * every import of them resolve to this package's copy.
 */
export default mergeConfig(
	web({
		include: [
			'tests/**/*.test.ts',
		],
		setupFiles: [
			'tests/support/setup.ts',
		],
	}),
	{
		test: {
			coverage: {
				exclude: [
					'**/index.js',
				],
				include: [
					'e2e/**/*.js',
					'unit/**/*.js',
				],
				thresholds: {
					branches: 85,
					functions: 85,
					lines: 85,
					perFile: true,
					statements: 85,
				},
			},
		},
		resolve: {
			dedupe: [
				'@tanstack/react-query',
				'@tanstack/react-router',
				'react',
				'react-dom',
				'use-intl',
			],
		},
		// The preset's setup file lives in the linked frontend-config checkout,
		// outside this root: Vite serves it only from an allowed folder.
		server: {
			fs: {
				allow: [
					fileURLToPath(new URL('..', import.meta.url)),
				],
			},
		},
	},
)
