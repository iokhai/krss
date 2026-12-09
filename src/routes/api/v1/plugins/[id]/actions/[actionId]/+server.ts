import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { executePluginEntryAction } from '#lib/server/plugins/manager';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = await request.json().catch(() => null);
	const entryId = typeof body?.entryId === 'string' ? body.entryId : '';
	if (!entryId) return json({ error: 'entryId is required' }, { status: 400 });

	try {
		const result = await executePluginEntryAction(
			locals.user.id,
			params.id,
			params.actionId,
			entryId
		);
		return json({ ok: true, result });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Action failed' },
			{ status: 400 }
		);
	}
};
