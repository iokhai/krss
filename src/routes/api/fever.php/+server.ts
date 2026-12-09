import type { RequestHandler } from './$types';
import { and, asc, desc, eq, gt, inArray, lt, sql } from 'drizzle-orm';
import { findUserByFeverKey } from '#lib/server/auth/users';
import { db } from '#lib/server/db';
import { categories, entries, favicons, feeds } from '#lib/server/db/schema';
import { markEntriesFavorite, markEntriesRead, markScopeRead } from '#lib/server/entries/service';
import { getSystemSettings } from '#lib/server/settings/system';

async function handleFever(request: Request, url: URL): Promise<Response> {
	const sys = await getSystemSettings();
	if (!sys.apiEnabled) {
		return new Response('Service Unavailable', { status: 503 });
	}

	const rawBody = request.method === 'POST' ? await request.text().catch(() => '') : '';
	const form = new URLSearchParams(rawBody);
	const apiKey = form.get('api_key') ?? url.searchParams.get('api_key') ?? '';

	const user = apiKey ? await findUserByFeverKey(apiKey) : null;
	if (!user) {
		return Response.json({ api_version: 3, auth: 0 });
	}

	// Write actions: mark=item|feed|group
	const mark = form.get('mark') ?? url.searchParams.get('mark');
	const asAction = form.get('as') ?? url.searchParams.get('as');
	const idParam = form.get('id') ?? url.searchParams.get('id') ?? '';
	const beforeParam = form.get('before') ?? url.searchParams.get('before') ?? '';

	if (mark && asAction && idParam) {
		if (mark === 'item' && /^\d+$/.test(idParam)) {
			const entryId = BigInt(idParam);
			if (asAction === 'read') await markEntriesRead(user.id, [entryId], true);
			else if (asAction === 'unread') await markEntriesRead(user.id, [entryId], false);
			else if (asAction === 'saved') await markEntriesFavorite(user.id, [entryId], true);
			else if (asAction === 'unsaved') await markEntriesFavorite(user.id, [entryId], false);
		} else if ((mark === 'feed' || mark === 'group') && asAction === 'read') {
			const beforeDate = /^\d+$/.test(beforeParam)
				? new Date(Number(beforeParam) * 1000)
				: undefined;
			const scope =
				idParam === '0' ? 'a' : mark === 'feed' ? `f:${idParam}` : `c:${idParam}`;
			await markScopeRead(user.id, { scope, beforeDate, isRead: true });
		}
	}

	const [lastRefreshRow] = await db
		.select({ ts: sql<Date | null>`max(${feeds.lastFetchedAt})` })
		.from(feeds)
		.where(eq(feeds.userId, user.id));

	const response: Record<string, unknown> = {
		api_version: 3,
		auth: 1,
		last_refreshed_on_time: lastRefreshRow?.ts
			? Math.floor(new Date(lastRefreshRow.ts).getTime() / 1000)
			: Math.floor(Date.now() / 1000)
	};

	const hasParam = (key: string) => url.searchParams.has(key) || form.has(key);

	const needGroups = hasParam('groups');
	const needFeeds = hasParam('feeds');
	if (needGroups || needFeeds) {
		const [catRows, feedRows] = await Promise.all([
			db.select().from(categories).where(eq(categories.userId, user.id)).orderBy(asc(categories.name)),
			db.select().from(feeds).where(eq(feeds.userId, user.id)).orderBy(asc(feeds.name))
		]);

		if (needGroups) {
			response.groups = catRows.map((c) => ({ id: c.id, title: c.name }));
		}
		if (needFeeds) {
			response.feeds = feedRows.map((f) => ({
				id: f.id,
				favicon_id: f.customFaviconHash || f.faviconHash ? f.id : 0,
				title: f.name,
				url: f.url,
				site_url: f.website || f.url,
				is_spark: 0,
				last_updated_on_time: f.lastFetchedAt ? Math.floor(f.lastFetchedAt.getTime() / 1000) : 0
			}));
		}

		const byCat = new Map<number, number[]>();
		for (const f of feedRows) {
			if (!f.categoryId) continue;
			const arr = byCat.get(f.categoryId) ?? [];
			arr.push(f.id);
			byCat.set(f.categoryId, arr);
		}
		response.feeds_groups = [...byCat.entries()].map(([group_id, fids]) => ({
			group_id,
			feed_ids: fids.join(',')
		}));
	}

	if (hasParam('favicons')) {
		const feedRows = await db
			.select({
				id: feeds.id,
				hash: sql<string | null>`coalesce(${feeds.customFaviconHash}, ${feeds.faviconHash})`
			})
			.from(feeds)
			.where(eq(feeds.userId, user.id));

		const hashes = [...new Set(feedRows.map((f) => f.hash).filter((h): h is string => Boolean(h)))];
		const iconRows =
			hashes.length > 0
				? await db.select().from(favicons).where(inArray(favicons.hash, hashes))
				: [];
		const iconByHash = new Map(iconRows.map((i) => [i.hash, i]));

		response.favicons = feedRows
			.map((f) => {
				const icon = f.hash ? iconByHash.get(f.hash) : null;
				if (!icon) return null;
				return {
					id: f.id,
					data: `${icon.mimeType};base64,${icon.data.toString('base64')}`
				};
			})
			.filter(Boolean);
	}

	if (hasParam('unread_item_ids')) {
		const rows = await db
			.select({ id: entries.id })
			.from(entries)
			.where(and(eq(entries.userId, user.id), eq(entries.isRead, false)))
			.orderBy(asc(entries.id));
		response.unread_item_ids = rows.map((r) => r.id.toString()).join(',');
	}

	if (hasParam('saved_item_ids')) {
		const rows = await db
			.select({ id: entries.id })
			.from(entries)
			.where(and(eq(entries.userId, user.id), eq(entries.isFavorite, true)))
			.orderBy(asc(entries.id));
		response.saved_item_ids = rows.map((r) => r.id.toString()).join(',');
	}

	if (hasParam('items')) {
		const withIds = url.searchParams.get('with_ids') ?? form.get('with_ids') ?? '';
		const sinceId = url.searchParams.get('since_id') ?? form.get('since_id') ?? '';
		const maxId = url.searchParams.get('max_id') ?? form.get('max_id') ?? '';

		const conds = [eq(entries.userId, user.id)];
		let orderAsc = true;

		if (withIds) {
			const parsed = withIds
				.split(',')
				.map((s) => s.trim())
				.filter((s) => /^\d+$/.test(s))
				.map((s) => BigInt(s));
			if (parsed.length > 0) {
				conds.push(inArray(entries.id, parsed.slice(0, 50)));
			}
		} else if (sinceId && /^\d+$/.test(sinceId)) {
			conds.push(gt(entries.id, BigInt(sinceId)));
			orderAsc = true;
		} else if (maxId && /^\d+$/.test(maxId)) {
			conds.push(lt(entries.id, BigInt(maxId)));
			orderAsc = false;
		} else {
			orderAsc = false;
		}

		const [totalRow, itemRows] = await Promise.all([
			db
				.select({ total: sql<number>`count(*)::int` })
				.from(entries)
				.where(eq(entries.userId, user.id)),
			db
				.select()
				.from(entries)
				.where(and(...conds))
				.orderBy(orderAsc ? asc(entries.id) : desc(entries.id))
				.limit(50)
		]);

		response.total_items = totalRow[0]?.total ?? 0;
		response.items = itemRows.map((e) => ({
			id: e.id.toString(),
			feed_id: e.feedId,
			title: e.title,
			author: e.authors.join(', '),
			html: e.contentHtml,
			url: e.link,
			is_saved: e.isFavorite ? 1 : 0,
			is_read: e.isRead ? 1 : 0,
			created_on_time: Math.floor(e.publishedAt.getTime() / 1000)
		}));
	}

	if (hasParam('links')) {
		response.links = [];
	}

	return Response.json(response);
}

export const GET: RequestHandler = ({ request, url }) => handleFever(request, url);
export const POST: RequestHandler = ({ request, url }) => handleFever(request, url);
