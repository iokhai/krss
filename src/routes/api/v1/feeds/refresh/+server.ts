import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { refreshUserFeeds } from '#lib/server/feeds/service';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = await request.json().catch(() => ({}));
	const results = await refreshUserFeeds(locals.user.id, {
		feedId: typeof body?.feedId === 'number' ? body.feedId : undefined,
		categoryId: typeof body?.categoryId === 'number' ? body.categoryId : undefined
	});
	return json({ results });
};
