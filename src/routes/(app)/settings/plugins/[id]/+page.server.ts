import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { listPluginsByScope } from '#lib/server/plugins/manager';

export const load: PageServerLoad = async ({ params, parent }) => {
	const { user } = await parent();
	const plugins = await listPluginsByScope('user', user.id);
	const plugin = plugins.find((p) => p.id === params.id);
	if (!plugin) {
		error(404, 'Plugin not found');
	}
	return { plugin };
};
