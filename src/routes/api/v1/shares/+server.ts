import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { shareTargets } from '#lib/server/db/schema';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const rows = await db
		.select()
		.from(shareTargets)
		.where(eq(shareTargets.userId, locals.user.id))
		.orderBy(asc(shareTargets.position), asc(shareTargets.id));
	return json({ targets: rows });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = await request.json().catch(() => null);
	const type = typeof body?.type === 'string' ? body.type.trim() : '';
	const name = typeof body?.name === 'string' ? body.name.trim() : '';
	if (!type || !name) return json({ error: 'type and name required' }, { status: 400 });

	const [created] = await db
		.insert(shareTargets)
		.values({
			userId: locals.user.id,
			type,
			name,
			customUrl: typeof body?.customUrl === 'string' && body.customUrl.trim() ? body.customUrl.trim() : null
		})
		.returning();
	return json({ target: created }, { status: 201 });
};

export const DELETE: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const id = Number(url.searchParams.get('id'));
	const deleted = await db
		.delete(shareTargets)
		.where(and(eq(shareTargets.id, id), eq(shareTargets.userId, locals.user.id)))
		.returning({ id: shareTargets.id });
	return json({ ok: deleted.length > 0 });
};
