import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getUserRefreshStatus, startUserFeedRefresh } from '#lib/server/feeds/service';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	return json(getUserRefreshStatus(locals.user.id));
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = await request.json().catch(() => ({}));
	const result = await startUserFeedRefresh(locals.user.id, {
		feedId: typeof body?.feedId === 'number' ? body.feedId : undefined,
		categoryId: typeof body?.categoryId === 'number' ? body.categoryId : undefined
	});
	return json(result, { status: result.started ? 202 : 200 });
};
