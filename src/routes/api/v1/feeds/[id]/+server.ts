import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { feeds } from '#lib/server/db/schema';
import { storeFaviconBuffer } from '#lib/server/feeds/favicon';
import { deleteFeed, refreshFeed, updateFeed } from '#lib/server/feeds/service';

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const feedId = Number(params.id);
	const [feed] = await db
		.select()
		.from(feeds)
		.where(and(eq(feeds.id, feedId), eq(feeds.userId, locals.user.id)))
		.limit(1);
	if (!feed) return json({ error: 'Not found' }, { status: 404 });
	return json({ feed });
};

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const feedId = Number(params.id);
	const body = await request.json().catch(() => null);
	if (!body) return json({ error: 'Invalid body' }, { status: 400 });

	const patch: Parameters<typeof updateFeed>[2] = {};
	if (typeof body.name === 'string') patch.name = body.name.trim();
	if (typeof body.url === 'string') patch.url = body.url.trim();
	if (body.categoryId !== undefined) patch.categoryId = body.categoryId ? Number(body.categoryId) : null;
	if (body.kind) patch.kind = body.kind;
	if (body.visibility) patch.visibility = body.visibility;
	if (typeof body.ttlSeconds === 'number') patch.ttlSeconds = body.ttlSeconds;
	if (typeof body.muted === 'boolean') patch.muted = body.muted;
	if (body.pathEntries !== undefined) patch.pathEntries = body.pathEntries || null;
	if (body.httpAuth !== undefined) patch.httpAuth = body.httpAuth || null;
	if (body.scraperConfig) patch.scraperConfig = body.scraperConfig;
	if (body.httpConfig) patch.httpConfig = body.httpConfig;
	if (body.policyConfig) patch.policyConfig = body.policyConfig;
	if (body.clearCustomFavicon === true) patch.customFaviconHash = null;

	const updated = await updateFeed(locals.user.id, feedId, patch);
	if (!updated) return json({ error: 'Not found' }, { status: 404 });
	return json({ feed: updated });
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const feedId = Number(params.id);
	const [feed] = await db
		.select({ id: feeds.id })
		.from(feeds)
		.where(and(eq(feeds.id, feedId), eq(feeds.userId, locals.user.id)))
		.limit(1);
	if (!feed) return json({ error: 'Not found' }, { status: 404 });

	const contentType = request.headers.get('content-type') ?? '';
	if (contentType.includes('multipart/form-data')) {
		const form = await request.formData();
		const file = form.get('favicon');
		if (!(file instanceof File)) {
			return json({ error: 'Missing favicon file' }, { status: 400 });
		}
		const buf = Buffer.from(await file.arrayBuffer());
		const hash = await storeFaviconBuffer(
			buf,
			file.type,
			null,
			locals.systemSettings.limits.maxFaviconBytes
		);
		if (!hash) {
			return json({ error: 'Unsupported image format or size' }, { status: 400 });
		}
		await updateFeed(locals.user.id, feedId, { customFaviconHash: hash });
		return json({ ok: true, faviconHash: hash });
	}

	const result = await refreshFeed(feedId);
	return json(result);
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const ok = await deleteFeed(locals.user.id, Number(params.id));
	return json({ ok }, { status: ok ? 200 : 404 });
};
