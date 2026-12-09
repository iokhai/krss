import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { labels } from '#lib/server/db/schema';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const rows = await db
		.select()
		.from(labels)
		.where(eq(labels.userId, locals.user.id))
		.orderBy(asc(labels.name));
	return json({ labels: rows });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = await request.json().catch(() => null);
	const name = typeof body?.name === 'string' ? body.name.trim() : '';
	if (!name) return json({ error: 'Label name is required' }, { status: 400 });

	try {
		const [created] = await db
			.insert(labels)
			.values({
				userId: locals.user.id,
				name,
				color: typeof body?.color === 'string' ? body.color : null
			})
			.returning();
		return json({ label: created }, { status: 201 });
	} catch {
		return json({ error: 'Label already exists' }, { status: 409 });
	}
};
