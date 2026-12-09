import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { labels } from '#lib/server/db/schema';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = await request.json().catch(() => null);
	const patch: Record<string, unknown> = {};
	if (typeof body?.name === 'string' && body.name.trim()) patch.name = body.name.trim();
	if (body?.color !== undefined) patch.color = body.color || null;

	const [updated] = await db
		.update(labels)
		.set(patch)
		.where(and(eq(labels.id, Number(params.id)), eq(labels.userId, locals.user.id)))
		.returning();
	if (!updated) return json({ error: 'Not found' }, { status: 404 });
	return json({ label: updated });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const deleted = await db
		.delete(labels)
		.where(and(eq(labels.id, Number(params.id)), eq(labels.userId, locals.user.id)))
		.returning({ id: labels.id });
	return json({ ok: deleted.length > 0 }, { status: deleted.length > 0 ? 200 : 404 });
};
