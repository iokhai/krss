import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getSidebarData } from '#lib/server/entries/service';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const data = await getSidebarData(locals.user.id, locals.locale);
	return json(data);
};
