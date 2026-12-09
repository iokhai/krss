import type { PageServerLoad } from './$types';
import { getUserStats } from '#lib/server/stats';

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user!;
	const stats = await getUserStats(user.id, user.timezone);
	return { stats };
};
