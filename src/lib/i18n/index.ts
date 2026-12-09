import { SUPPORTED_LOCALES, type Locale } from '#lib/shared/config';
import { en, type TranslationDictionary } from './en';
import { zhCN } from './zh-CN';

export const LOCALE_COOKIE_NAME = 'krss_locale';

const dictionaries: Record<Locale, TranslationDictionary> = {
	en,
	'zh-CN': zhCN
};

export function isLocale(value: string | null | undefined): value is Locale {
	return SUPPORTED_LOCALES.includes(value as Locale);
}

export function resolveLocaleFromHeader(
	acceptLanguage: string | null,
	fallback: Locale = 'en'
): Locale {
	if (!acceptLanguage) {
		return fallback;
	}

	const lower = acceptLanguage.toLowerCase();
	if (lower.includes('zh')) {
		return 'zh-CN';
	}
	if (lower.includes('en')) {
		return 'en';
	}
	return fallback;
}

export function getMessages(locale: Locale): TranslationDictionary {
	return dictionaries[locale] ?? dictionaries.en;
}
