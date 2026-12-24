import type { PageServerLoad } from './$types';
import { getUserStats } from '#lib/server/stats';

export const load: PageServerLoad = async ({ parent }) => {
	const { user } = await parent();
	const stats = await getUserStats(user.id, user.timezone);
	return { stats };
};
