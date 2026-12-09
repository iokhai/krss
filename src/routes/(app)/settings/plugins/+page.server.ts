import type { PageServerLoad } from './$types';
import { listPluginsByScope } from '#lib/server/plugins/manager';

export const load: PageServerLoad = async ({ locals }) => {
	const plugins = await listPluginsByScope('user', locals.user!.id);
	return { plugins };
};
