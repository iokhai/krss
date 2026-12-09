import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { filterRules } from '#lib/server/db/schema';
import { parseBooleanSearch } from '#lib/server/search/boolean-search';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const rows = await db
		.select()
		.from(filterRules)
		.where(eq(filterRules.userId, locals.user.id))
		.orderBy(asc(filterRules.position), asc(filterRules.id));
	return json({ rules: rows });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = await request.json().catch(() => null);
	const searchQuery = typeof body?.searchQuery === 'string' ? body.searchQuery.trim() : '';
	if (!searchQuery) return json({ error: 'searchQuery is required' }, { status: 400 });

	try {
		parseBooleanSearch(searchQuery);
	} catch (err) {
		return json({ error: err instanceof Error ? err.message : 'Invalid query' }, { status: 400 });
	}

	const scope = body?.scope === 'category' || body?.scope === 'feed' ? body.scope : 'global';
	const [created] = await db
		.insert(filterRules)
		.values({
			userId: locals.user.id,
			scope,
			categoryId: scope === 'category' && body?.categoryId ? Number(body.categoryId) : null,
			feedId: scope === 'feed' && body?.feedId ? Number(body.feedId) : null,
			searchQuery,
			actions: {
				markRead: Boolean(body?.actions?.markRead),
				markFavorite: Boolean(body?.actions?.markFavorite),
				labelIds: Array.isArray(body?.actions?.labelIds)
					? body.actions.labelIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
					: []
			},
			enabled: body?.enabled !== false
		})
		.returning();

	return json({ rule: created }, { status: 201 });
};

export const DELETE: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const id = Number(url.searchParams.get('id'));
	if (!Number.isInteger(id) || id <= 0) return json({ error: 'Invalid id' }, { status: 400 });

	const deleted = await db
		.delete(filterRules)
		.where(and(eq(filterRules.id, id), eq(filterRules.userId, locals.user.id)))
		.returning({ id: filterRules.id });

	return json({ ok: deleted.length > 0 });
};
