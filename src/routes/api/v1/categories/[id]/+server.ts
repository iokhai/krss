import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { categories } from '#lib/server/db/schema';
import { deleteCategory } from '#lib/server/feeds/service';
import { syncDynamicOpmlCategory } from '#lib/server/import-export';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const catId = Number(params.id);
	const body = await request.json().catch(() => null);
	if (!body) return json({ error: 'Invalid body' }, { status: 400 });

	const patch: Record<string, unknown> = {};
	if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
	if (body.kind === 'normal' || body.kind === 'dynamic_opml') patch.kind = body.kind;
	if (body.opmlUrl !== undefined) patch.opmlUrl = body.opmlUrl ? String(body.opmlUrl).trim() : null;

	const [updated] = await db
		.update(categories)
		.set(patch)
		.where(and(eq(categories.id, catId), eq(categories.userId, locals.user.id)))
		.returning();
	if (!updated) return json({ error: 'Not found' }, { status: 404 });
	return json({ category: updated });
};

export const POST: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	try {
		const res = await syncDynamicOpmlCategory(locals.user.id, Number(params.id));
		return json({ ok: true, ...res });
	} catch (err) {
		return json({ error: err instanceof Error ? err.message : 'Sync failed' }, { status: 400 });
	}
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const ok = await deleteCategory(locals.user.id, Number(params.id));
	return json({ ok }, { status: ok ? 200 : 400 });
};
