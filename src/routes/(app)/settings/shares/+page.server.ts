import type { PageServerLoad } from './$types';
import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { shareTargets } from '#lib/server/db/schema';

export const load: PageServerLoad = async ({ parent }) => {
	const { user } = await parent();
	const rows = await db
		.select()
		.from(shareTargets)
		.where(eq(shareTargets.userId, user.id))
		.orderBy(asc(shareTargets.position), asc(shareTargets.id));
	return { shareTargets: rows };
};
