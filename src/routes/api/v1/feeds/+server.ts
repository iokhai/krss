import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { asc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { feeds } from '#lib/server/db/schema';
import { discoverFeedCandidates, subscribeToFeed } from '#lib/server/feeds/service';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });

	const discoverUrl = url.searchParams.get('discover');
	if (discoverUrl) {
		try {
			const candidates = await discoverFeedCandidates(discoverUrl);
			return json({ candidates });
		} catch (err) {
			return json(
				{ error: err instanceof Error ? err.message : 'Discovery failed', candidates: [] },
				{ status: 400 }
			);
		}
	}

	const rows = await db
		.select()
		.from(feeds)
		.where(eq(feeds.userId, locals.user.id))
		.orderBy(asc(feeds.name));
	return json({ feeds: rows });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });

	const body = await request.json().catch(() => null);
	if (!body || typeof body.url !== 'string' || !body.url.trim()) {
		return json({ error: 'Feed URL is required' }, { status: 400 });
	}

	try {
		const result = await subscribeToFeed(locals.user.id, {
			url: body.url,
			name: typeof body.name === 'string' ? body.name : undefined,
			categoryId: typeof body.categoryId === 'number' ? body.categoryId : undefined,
			kind: body.kind,
			visibility: body.visibility,
			ttlSeconds: typeof body.ttlSeconds === 'number' ? body.ttlSeconds : undefined,
			pathEntries: typeof body.pathEntries === 'string' ? body.pathEntries : undefined,
			httpAuth: typeof body.httpAuth === 'string' ? body.httpAuth : undefined,
			scraperConfig: body.scraperConfig,
			httpConfig: body.httpConfig,
			policyConfig: body.policyConfig
		});
		return json(result, { status: 201 });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Failed to subscribe' },
			{ status: 400 }
		);
	}
};
