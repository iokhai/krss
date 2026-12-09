import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { listPluginsByScope } from '#lib/server/plugins/manager';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user?.isAdmin) error(403, 'Forbidden');
	const plugins = await listPluginsByScope('system', null);
	return { plugins };
};
