import type { LocaleCatalog } from '@turystack/react-i18n'

export type TestLocale = 'en' | 'pt-BR'

const englishMessages = {
	app: {
		errors: {
			unexpected: 'Something went wrong',
		},
	},
	greeting: {
		hello: 'Hello',
	},
	iam: {
		errors: {
			out_of_scope: 'Outside your scope',
		},
	},
}

export type TestMessages = typeof englishMessages

const portugueseMessages: TestMessages = {
	app: {
		errors: {
			unexpected: 'Algo deu errado',
		},
	},
	greeting: {
		hello: 'Olá',
	},
	iam: {
		errors: {
			out_of_scope: 'Fora do seu escopo',
		},
	},
}

export const testMessages: Readonly<Record<TestLocale, TestMessages>> = {
	en: englishMessages,
	'pt-BR': portugueseMessages,
}

/** Two locales, as a package's `src/i18n` declares them. */
export const testCatalog: LocaleCatalog<TestLocale, TestMessages> = {
	baseLocale: 'en',
	loadMessages: async (locale) => testMessages[locale],
	locales: [
		'en',
		'pt-BR',
	],
	localeTags: {
		en: 'en',
		'pt-BR': 'pt-BR',
	},
}
