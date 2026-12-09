import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	listEntries,
	markEntriesFavorite,
	markEntriesRead,
	markScopeRead,
	type ListEntriesQuery
} from '#lib/server/entries/service';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });

	const beforeIdStr = url.searchParams.get('beforeId');
	const query: ListEntriesQuery = {
		scope: url.searchParams.get('scope') ?? 'a',
		state: (url.searchParams.get('state') as ListEntriesQuery['state']) ?? 'unread',
		search: url.searchParams.get('search') ?? '',
		sort: (url.searchParams.get('sort') as ListEntriesQuery['sort']) ?? locals.user.preferences.sort,
		order: (url.searchParams.get('order') as 'ASC' | 'DESC') ?? locals.user.preferences.sortOrder,
		limit: Number(url.searchParams.get('limit') ?? locals.user.preferences.postsPerPage ?? 50),
		offset: Number(url.searchParams.get('offset') ?? 0),
		beforeId: beforeIdStr && /^\d+$/.test(beforeIdStr) ? BigInt(beforeIdStr) : undefined
	};

	try {
		const result = await listEntries(locals.user.id, query);
		return json(result);
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Invalid query' },
			{ status: 400 }
		);
	}
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });

	const body = await request.json().catch(() => null);
	if (!body || !Array.isArray(body.ids)) {
		return json({ error: 'ids array required' }, { status: 400 });
	}

	const ids = body.ids
		.map((v: unknown) => String(v))
		.filter((s: string) => /^\d+$/.test(s))
		.map((s: string) => BigInt(s));

	let updated = 0;
	if (typeof body.isRead === 'boolean') {
		updated = await markEntriesRead(locals.user.id, ids, body.isRead);
	}
	if (typeof body.isFavorite === 'boolean') {
		updated = await markEntriesFavorite(locals.user.id, ids, body.isFavorite);
	}

	return json({ ok: true, updated });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });

	const body = await request.json().catch(() => null);
	const scope = typeof body?.scope === 'string' ? body.scope : 'a';
	const beforeDate =
		typeof body?.beforeDate === 'string' && !Number.isNaN(Date.parse(body.beforeDate))
			? new Date(body.beforeDate)
			: undefined;
	const maxId =
		typeof body?.maxId === 'string' && /^\d+$/.test(body.maxId) ? BigInt(body.maxId) : undefined;

	const updated = await markScopeRead(locals.user.id, {
		scope,
		beforeDate,
		maxId,
		isRead: typeof body?.isRead === 'boolean' ? body.isRead : true
	});

	return json({ ok: true, updated });
};
