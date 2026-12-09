import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { toggleEntryLabel } from '#lib/server/entries/service';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	if (!/^\d+$/.test(params.id)) return json({ error: 'Invalid entry ID' }, { status: 400 });

	const body = await request.json().catch(() => null);
	const labelId = Number(body?.labelId);
	const attach = body?.attach !== false;
	if (!Number.isInteger(labelId) || labelId <= 0) {
		return json({ error: 'Invalid labelId' }, { status: 400 });
	}

	const ok = await toggleEntryLabel(locals.user.id, BigInt(params.id), labelId, attach);
	return json({ ok });
};
