import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { categories } from '#lib/server/db/schema';
import { syncDynamicOpmlCategory } from '#lib/server/import-export';
import { sortCategoriesByPositionAndLocale } from '#lib/shared/sort';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const rows = await db
		.select()
		.from(categories)
		.where(eq(categories.userId, locals.user.id));
	return json({ categories: sortCategoriesByPositionAndLocale(rows, locals.locale) });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = await request.json().catch(() => null);
	const name = typeof body?.name === 'string' ? body.name.trim() : '';
	if (!name) return json({ error: 'Category name is required' }, { status: 400 });

	const kind = body?.kind === 'dynamic_opml' ? 'dynamic_opml' : 'normal';
	const opmlUrl =
		kind === 'dynamic_opml' && typeof body?.opmlUrl === 'string' ? body.opmlUrl.trim() : null;

	try {
		const [created] = await db
			.insert(categories)
			.values({
				userId: locals.user.id,
				name,
				kind,
				opmlUrl
			})
			.returning();

		if (kind === 'dynamic_opml' && opmlUrl) {
			await syncDynamicOpmlCategory(locals.user.id, created.id).catch(() => {});
		}

		return json({ category: created }, { status: 201 });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Failed to create category' },
			{ status: 400 }
		);
	}
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = (await request.json().catch(() => null)) as {
		order?: unknown;
		resetOrder?: boolean;
	} | null;

	if (body?.resetOrder === true) {
		await db
			.update(categories)
			.set({ position: 0 })
			.where(eq(categories.userId, locals.user.id));
		return json({ ok: true });
	}

	if (!Array.isArray(body?.order) || body.order.length === 0) {
		return json({ error: 'order array is required' }, { status: 400 });
	}

	const ids = body.order
		.map((id) => Number(id))
		.filter((id) => Number.isInteger(id) && id > 0);
	const uniqueIds = [...new Set(ids)];
	if (uniqueIds.length === 0) {
		return json({ error: 'Invalid category IDs' }, { status: 400 });
	}

	const userId = locals.user.id;
	await db.transaction(async (tx) => {
		for (let i = 0; i < uniqueIds.length; i++) {
			await tx
				.update(categories)
				.set({ position: i + 1 })
				.where(and(eq(categories.id, uniqueIds[i]), eq(categories.userId, userId)));
		}
	});

	return json({ ok: true });
};
