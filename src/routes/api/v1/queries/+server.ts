import { randomBytes } from 'node:crypto';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { savedQueries } from '#lib/server/db/schema';
import { parseBooleanSearch } from '#lib/server/search/boolean-search';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const rows = await db
		.select()
		.from(savedQueries)
		.where(eq(savedQueries.userId, locals.user.id))
		.orderBy(asc(savedQueries.position), asc(savedQueries.name));
	return json({ queries: rows });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = await request.json().catch(() => null);
	const name = typeof body?.name === 'string' ? body.name.trim() : '';
	if (!name) return json({ error: 'Query name is required' }, { status: 400 });

	const searchQuery = typeof body?.searchQuery === 'string' ? body.searchQuery.trim() : '';
	if (searchQuery) {
		try {
			parseBooleanSearch(searchQuery);
		} catch (err) {
			return json({ error: err instanceof Error ? err.message : 'Invalid query' }, { status: 400 });
		}
	}

	const shareRss = Boolean(body?.shareRss);
	const shareOpml = Boolean(body?.shareOpml);
	const shareToken = shareRss || shareOpml ? randomBytes(16).toString('hex') : null;

	const [created] = await db
		.insert(savedQueries)
		.values({
			userId: locals.user.id,
			name,
			description: typeof body?.description === 'string' ? body.description.trim() : '',
			scope: typeof body?.scope === 'string' ? body.scope : 'a',
			searchQuery,
			stateFilter: typeof body?.stateFilter === 'string' ? body.stateFilter : 'all',
			sortBy: typeof body?.sortBy === 'string' ? body.sortBy : 'id',
			sortOrder: body?.sortOrder === 'ASC' ? 'ASC' : 'DESC',
			shareToken,
			shareRss,
			shareOpml
		})
		.returning();

	return json({ query: created }, { status: 201 });
};

export const DELETE: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const id = Number(url.searchParams.get('id'));
	const deleted = await db
		.delete(savedQueries)
		.where(and(eq(savedQueries.id, id), eq(savedQueries.userId, locals.user.id)))
		.returning({ id: savedQueries.id });
	return json({ ok: deleted.length > 0 });
};
