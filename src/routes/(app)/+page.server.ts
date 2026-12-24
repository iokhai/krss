import type { PageServerLoad } from './$types';
import { getSidebarData, listEntries } from '#lib/server/entries/service';

export const load: PageServerLoad = async ({ locals, parent }) => {
	const { user } = await parent();
	const [sidebar, initialEntries] = await Promise.all([
		getSidebarData(user.id, locals.locale),
		listEntries(user.id, {
			scope: 'a',
			state: 'unread',
			sort: user.preferences.sort,
			order: user.preferences.sortOrder,
			limit: user.preferences.postsPerPage
		})
	]);

	return {
		sidebar,
		initialEntries
	};
};
