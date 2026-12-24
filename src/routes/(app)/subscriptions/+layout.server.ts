import type { LayoutServerLoad } from './$types';
import { asc, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { categories, entries, feeds } from '#lib/server/db/schema';
import { sortByLocaleName, sortCategoriesByPositionAndLocale } from '#lib/shared/sort';

export const load: LayoutServerLoad = async ({ locals, parent }) => {
	const { user } = await parent();
	const userId = user.id;

	const [catRows, feedRows, countRows] = await Promise.all([
		db
			.select()
			.from(categories)
			.where(eq(categories.userId, userId))
			.orderBy(asc(categories.position), asc(categories.name)),
		db
			.select()
			.from(feeds)
			.where(eq(feeds.userId, userId))
			.orderBy(asc(feeds.name)),
		db
			.select({
				feedId: entries.feedId,
				total: sql<number>`count(*)::int`
			})
			.from(entries)
			.where(eq(entries.userId, userId))
			.groupBy(entries.feedId)
	]);

	const countMap = new Map(countRows.map((r) => [r.feedId, r.total]));
	const enrichedFeeds = feedRows.map((f) => ({
		...f,
		hasHttpAuth: Boolean(f.httpAuth),
		httpAuth: undefined,
		entryCount: countMap.get(f.id) ?? 0
	}));

	return {
		categories: sortCategoriesByPositionAndLocale(catRows, locals.locale),
		feeds: sortByLocaleName(enrichedFeeds, locals.locale)
	};
};
