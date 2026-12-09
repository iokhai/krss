import type { Locale } from './config';

export function createLocaleComparator(locale: Locale): (a: string, b: string) => number {
	const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
	return (a, b) => collator.compare(a, b);
}

/**
 * Matches FreshRSS CategoryDAO::listSortedCategories:
 * explicitly positioned categories (position > 0) come first in ascending order,
 * followed by unpositioned categories (position === 0) sorted by localized name
 * using ICU/Intl numeric collation (pinyin for zh-CN, case-insensitive natural sort).
 */
export function sortCategoriesByPositionAndLocale<T extends { position: number; name: string }>(
	items: T[],
	locale: Locale
): T[] {
	const compare = createLocaleComparator(locale);
	const displayName = (name: string) =>
		name === 'Uncategorized' && locale === 'zh-CN' ? '未分类' : name;

	return [...items].sort((a, b) => {
		if (a.position !== b.position) {
			if (a.position === 0) return 1;
			if (b.position === 0) return -1;
			return a.position - b.position;
		}
		return compare(displayName(a.name), displayName(b.name));
	});
}

export function sortByLocaleName<T extends { name: string }>(items: T[], locale: Locale): T[] {
	const compare = createLocaleComparator(locale);
	return [...items].sort((a, b) => compare(a.name, b.name));
}
