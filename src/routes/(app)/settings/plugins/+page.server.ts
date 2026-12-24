import type { PageServerLoad } from './$types';
import { listPluginsByScope } from '#lib/server/plugins/manager';

export const load: PageServerLoad = async ({ parent }) => {
	const { user } = await parent();
	const plugins = await listPluginsByScope('user', user.id);
	return { plugins };
};
