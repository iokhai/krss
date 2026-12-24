import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { entries, feeds } from '#lib/server/db/schema';

export const load: PageServerLoad = async ({ params, parent }) => {
	const { user } = await parent();
	const feedId = Number(params.id);
	if (!Number.isInteger(feedId) || feedId <= 0) {
		error(404, 'Feed not found');
	}

	const [feed] = await db
		.select()
		.from(feeds)
		.where(and(eq(feeds.id, feedId), eq(feeds.userId, user.id)))
		.limit(1);

	if (!feed) {
		error(404, 'Feed not found');
	}

	const [countRow] = await db
		.select({ total: sql<number>`count(*)::int` })
		.from(entries)
		.where(and(eq(entries.feedId, feedId), eq(entries.userId, user.id)));

	return {
		feed: {
			...feed,
			hasHttpAuth: Boolean(feed.httpAuth),
			httpAuth: undefined,
			entryCount: countRow?.total ?? 0
		}
	};
};
