import type { PageServerLoad } from './$types';
import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { filterRules, savedQueries } from '#lib/server/db/schema';

export const load: PageServerLoad = async ({ locals, url, parent }) => {
	const { user } = await parent();
	const userId = user.id;
	const origin = locals.systemSettings.baseUrl.replace(/\/+$/, '') || url.origin;

	const [rules, queries] = await Promise.all([
		db
			.select()
			.from(filterRules)
			.where(eq(filterRules.userId, userId))
			.orderBy(asc(filterRules.position), asc(filterRules.id)),
		db
			.select()
			.from(savedQueries)
			.where(eq(savedQueries.userId, userId))
			.orderBy(asc(savedQueries.position), asc(savedQueries.name))
	]);

	return { origin, rules, savedQueries: queries };
};
