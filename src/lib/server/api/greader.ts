import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, asc, count, desc, eq, gte, inArray, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { findUserByUsername, verifyUserApiPassword } from '#lib/server/auth/users';
import { db } from '#lib/server/db';
import {
	categories,
	entries,
	entryLabels,
	feeds,
	labels,
	type EntryRow,
	type FeedRow,
	type UserRow
} from '#lib/server/db/schema';
import {
	markEntriesFavorite,
	markEntriesRead,
	markScopeRead,
	toggleEntryLabel
} from '#lib/server/entries/service';
import {
	deleteFeed,
	ensureDefaultCategory,
	subscribeToFeed,
	updateFeed
} from '#lib/server/feeds/service';
import { exportUserOpml, importUserOpml } from '#lib/server/import-export';
import { logger } from '#lib/server/logger';
import { getSystemSettings } from '#lib/server/settings/system';

const GREADER_CORS_HEADERS: Record<string, string> = {
	'access-control-allow-origin': '*',
	'access-control-allow-headers': 'Authorization, Content-Type',
	'access-control-allow-methods': 'GET, POST, OPTIONS',
	'access-control-max-age': '600'
};

function gReaderText(
	body: string,
	status = 200,
	extraHeaders: Record<string, string> = {}
): Response {
	return new Response(body, {
		status,
		headers: {
			...GREADER_CORS_HEADERS,
			'content-type': 'text/plain; charset=utf-8',
			...extraHeaders
		}
	});
}

function gReaderUnauthorized(body = 'Unauthorized!'): Response {
	return gReaderText(body, 401, { 'google-bad-token': 'true' });
}

function signGReaderAuth(username: string, apiPasswordHash: string): string {
	const digest = createHmac('sha256', apiPasswordHash)
		.update(`krss-greader:${username.toLowerCase()}`)
		.digest('hex');
	return `${username}/${digest}`;
}

/**
 * Deterministic 57-character action token matching FreshRSS's greader.php format.
 * Stable for the lifetime of the user's API password so clients like Reeder that
 * cache `/reader/api/0/token` are not forced into spurious re-sign-in loops.
 */
function signWriteToken(user: UserRow): string {
	return createHmac('sha256', user.apiPasswordHash!)
		.update(`krss-write:${user.id}:${user.username.toLowerCase()}`)
		.digest('hex')
		.slice(0, 57);
}

function isValidWriteToken(user: UserRow, token: string): boolean {
	// Compatibility with FeedMe (empty token) and Reeder ('x'), matching FreshRSS greader.php
	if (token === '' || token === 'x') {
		return true;
	}
	const expected = signWriteToken(user);
	const a = Buffer.from(token);
	const b = Buffer.from(expected);
	return a.length === b.length && timingSafeEqual(a, b);
}

export async function verifyGReaderAuthHeader(authHeader: string | null): Promise<UserRow | null> {
	if (!authHeader) return null;
	const match = authHeader.match(/GoogleLogin\s+auth=([^\s,;]+)/i);
	if (!match) return null;

	let rawToken = match[1].trim().replace(/^["']|["']$/g, '');
	if (rawToken.includes('%')) {
		try {
			rawToken = decodeURIComponent(rawToken);
		} catch {
			// keep raw token if malformed percent-encoding
		}
	}
	const slashIdx = rawToken.indexOf('/');
	if (slashIdx <= 0) return null;

	const username = rawToken.slice(0, slashIdx);
	const user = await findUserByUsername(username);
	if (!user || !user.enabled || !user.apiPasswordHash) return null;

	const expected = signGReaderAuth(user.username, user.apiPasswordHash);
	const a = Buffer.from(rawToken);
	const b = Buffer.from(expected);
	if (a.length !== b.length || !timingSafeEqual(a, b)) {
		return null;
	}
	return user;
}

export function parseGReaderItemId(raw: string): bigint | null {
	const trimmed = raw.trim();
	if (/^\d+$/.test(trimmed)) {
		return BigInt(trimmed);
	}
	const hexMatch = trimmed.match(/item\/([0-9a-fA-F]{1,16})$/);
	if (hexMatch) {
		return BigInt(`0x${hexMatch[1]}`);
	}
	if (/^[0-9a-fA-F]{16}$/.test(trimmed)) {
		return BigInt(`0x${trimmed}`);
	}
	return null;
}

export function toGReaderItemId(id: bigint): string {
	return `tag:google.com,2005:reader/item/${id.toString(16).padStart(16, '0')}`;
}

/**
 * Normalizes mark-all-as-read `ts` (seconds, ms, us, or ns) to 64-bit microseconds.
 */
function normalizeTimestampToMicros(rawTs: string): bigint | undefined {
	const trimmed = rawTs.trim();
	if (!/^\d+$/.test(trimmed) || trimmed === '0') return undefined;
	const val = BigInt(trimmed);
	if (trimmed.length >= 18) return val / 1000n; // nanoseconds -> microseconds
	if (trimmed.length <= 10) return val * 1_000_000n; // seconds -> microseconds
	if (trimmed.length <= 13) return val * 1000n; // milliseconds -> microseconds
	return val; // microseconds
}

function parseFormBody(rawBody: string, contentType: string): URLSearchParams {
	if (!rawBody) return new URLSearchParams();
	const ct = contentType.toLowerCase();
	if (ct.includes('application/x-www-form-urlencoded')) {
		return new URLSearchParams(rawBody);
	}
	// Tolerate legacy RSS clients sending urlencoded bodies without a Content-Type header
	const trimmed = rawBody.trimStart();
	if (
		!ct.includes('xml') &&
		!ct.includes('json') &&
		!ct.includes('multipart/') &&
		!trimmed.startsWith('<') &&
		!trimmed.startsWith('{') &&
		trimmed.includes('=')
	) {
		return new URLSearchParams(rawBody);
	}
	return new URLSearchParams();
}

async function readRequestBodyParams(
	request: Request
): Promise<{ rawBody: string; formParams: URLSearchParams }> {
	if (request.method !== 'POST') {
		return { rawBody: '', formParams: new URLSearchParams() };
	}
	const contentType = request.headers.get('content-type') ?? '';
	const ct = contentType.toLowerCase();
	if (ct.includes('multipart/form-data')) {
		const params = new URLSearchParams();
		try {
			const fd = await request.formData();
			for (const [key, value] of fd.entries()) {
				if (typeof value === 'string') {
					params.append(key, value);
				}
			}
		} catch {
			// ignore malformed multipart body
		}
		return { rawBody: '', formParams: params };
	}
	const rawBody = await request.text().catch(() => '');
	return { rawBody, formParams: parseFormBody(rawBody, contentType) };
}

function getAllParamValues(url: URL, formParams: URLSearchParams, name: string): string[] {
	return [...url.searchParams.getAll(name), ...formParams.getAll(name)].filter(Boolean);
}

function getParam(url: URL, formParams: URLSearchParams, name: string): string {
	return formParams.get(name) ?? url.searchParams.get(name) ?? '';
}

function formatGReaderItem(
	entry: EntryRow,
	feed: FeedRow,
	catName: string | null,
	labelNames: string[]
) {
	const cats: string[] = ['user/-/state/com.google/reading-list'];
	if (catName) cats.push(`user/-/label/${catName}`);
	for (const ln of labelNames) cats.push(`user/-/label/${ln}`);
	if (entry.isRead) cats.push('user/-/state/com.google/read');
	if (entry.isFavorite) cats.push('user/-/state/com.google/starred');

	const publishedSec = Math.floor(entry.publishedAt.getTime() / 1000);
	const crawlMsec = String(entry.id / 1000n);

	return {
		id: toGReaderItemId(entry.id),
		crawlTimeMsec: crawlMsec,
		timestampUsec: entry.id.toString(),
		published: publishedSec,
		title: entry.title,
		canonical: entry.link ? [{ href: entry.link }] : [],
		alternate: entry.link ? [{ href: entry.link, type: 'text/html' }] : [],
		categories: cats,
		origin: {
			streamId: `feed/${feed.id}`,
			htmlUrl: feed.website || feed.url,
			title: feed.name
		},
		summary: {
			content: entry.contentHtml
		},
		author: entry.authors.join(', '),
		enclosure: entry.enclosures.map((e) => ({
			href: e.url,
			type: e.type ?? 'application/octet-stream',
			length: e.length ?? 0
		}))
	};
}

export async function handleGReaderRequest(
	request: Request,
	url: URL,
	subPath: string
): Promise<Response> {
	if (request.method === 'OPTIONS') {
		return new Response(null, { status: 204, headers: GREADER_CORS_HEADERS });
	}

	const cleanPath = subPath
		.replace(/^(\/api)?(\/greader\.php)?/i, '')
		.replace(/^\/+|\/+$/g, '');

	// Root health probe: GET /api/greader.php -> "OK"
	if (cleanPath === '' && url.search === '') {
		return gReaderText('OK', 200);
	}

	const sys = await getSystemSettings();
	if (!sys.apiEnabled) {
		return gReaderText('Service Unavailable', 503);
	}

	// Compatibility probe: /api/greader.php/check/compatibility
	if (cleanPath === 'check/compatibility') {
		const authHeader = request.headers.get('authorization') ?? '';
		if (!/GoogleLogin\s+auth=/i.test(authHeader)) {
			return gReaderText('FAIL get HTTP Authorization header! Wrong Web server configuration.', 200);
		}
		return gReaderText('PASS', 200);
	}

	const contentType = request.headers.get('content-type') ?? '';
	const { rawBody, formParams } = await readRequestBodyParams(request);

	// 1. ClientLogin (no auth header yet)
	if (cleanPath === 'accounts/ClientLogin') {
		const email =
			getParam(url, formParams, 'Email') || getParam(url, formParams, 'email');
		const passwd =
			getParam(url, formParams, 'Passwd') || getParam(url, formParams, 'passwd');
		const verified = await verifyUserApiPassword(email, passwd);
		if (!verified) {
			logger.warn(
				{
					method: request.method,
					path: cleanPath,
					contentType,
					hasEmail: Boolean(email),
					hasPasswd: Boolean(passwd),
					email: email || undefined,
					userAgent: request.headers.get('user-agent') ?? ''
				},
				'GReader ClientLogin failed'
			);
			return gReaderUnauthorized('Error=BadAuthentication\n');
		}
		const userRow = await findUserByUsername(verified.username);
		if (!userRow || !userRow.apiPasswordHash) {
			return gReaderUnauthorized('Error=BadAuthentication\n');
		}
		const auth = signGReaderAuth(userRow.username, userRow.apiPasswordHash);
		return gReaderText(`SID=${auth}\nLSID=null\nAuth=${auth}\n`, 200);
	}

	// Authenticate all other routes
	const authHeader = request.headers.get('authorization');
	const user = await verifyGReaderAuthHeader(authHeader);
	if (!user) {
		logger.warn(
			{
				method: request.method,
				path: cleanPath,
				hasAuthHeader: Boolean(authHeader),
				authScheme: authHeader ? authHeader.split(/\s+/)[0] : undefined,
				userAgent: request.headers.get('user-agent') ?? ''
			},
			'GReader request unauthorized'
		);
		return gReaderUnauthorized();
	}

	const apiPath = cleanPath.replace(/^reader\/api\/0\//, '');
	const origin = sys.baseUrl.replace(/\/+$/, '') || url.origin;

	if (apiPath === 'token') {
		const token = signWriteToken(user);
		return gReaderText(`${token}\n`, 200);
	}

	if (apiPath === 'user-info') {
		return Response.json({
			userId: String(user.id),
			userName: user.username,
			userProfileId: String(user.id),
			userEmail: user.email ?? ''
		});
	}

	if (apiPath === 'subscription/list') {
		const [catRows, feedRows] = await Promise.all([
			db.select().from(categories).where(eq(categories.userId, user.id)),
			db
				.select()
				.from(feeds)
				.where(and(eq(feeds.userId, user.id), ne(feeds.visibility, 'hidden')))
				.orderBy(asc(feeds.name))
		]);
		const catMap = new Map(catRows.map((c) => [c.id, c]));

		return Response.json({
			subscriptions: feedRows.map((f) => {
				const cat = f.categoryId ? catMap.get(f.categoryId) : null;
				const iconHash = f.customFaviconHash ?? f.faviconHash;
				return {
					id: `feed/${f.id}`,
					title: f.name,
					categories: cat ? [{ id: `user/-/label/${cat.name}`, label: cat.name }] : [],
					url: f.url,
					htmlUrl: f.website || f.url,
					iconUrl: iconHash ? `${origin}/api/favicons/${iconHash}` : '',
					'frss:priority': f.visibility === 'main_stream' ? 'main' : f.visibility
				};
			})
		});
	}

	if (apiPath === 'subscription/export') {
		const opml = await exportUserOpml(user.id, { title: `${sys.title} (${user.username})` });
		return new Response(opml, {
			headers: { 'content-type': 'application/xml; charset=utf-8' }
		});
	}

	if (apiPath === 'subscription/import') {
		await importUserOpml(user.id, rawBody);
		return new Response('OK', { headers: { 'content-type': 'text/plain' } });
	}

	if (apiPath === 'subscription/quickadd') {
		const quickadd = getParam(url, formParams, 'quickadd');
		if (!quickadd) return new Response('Bad Request', { status: 400 });
		try {
			const { feed } = await subscribeToFeed(user.id, { url: quickadd });
			return Response.json({
				numResults: 1,
				query: quickadd,
				streamId: `feed/${feed.id}`,
				streamName: feed.name
			});
		} catch (err) {
			return Response.json(
				{ error: err instanceof Error ? err.message : 'Failed', numResults: 0 },
				{ status: 400 }
			);
		}
	}

	if (apiPath === 'subscription/edit') {
		const ac = getParam(url, formParams, 'ac');
		const streamIds = getAllParamValues(url, formParams, 's');
		const titles = getAllParamValues(url, formParams, 't');
		const addLabel = getParam(url, formParams, 'a');
		const removeLabel = getParam(url, formParams, 'r');

		if (streamIds.length === 0) {
			return new Response('Bad Request', { status: 400 });
		}

		const resolveTargetFeed = async (streamId: string) => {
			const idMatch = streamId.match(/^feed\/(\d+)$/);
			if (idMatch) {
				const [f] = await db
					.select()
					.from(feeds)
					.where(and(eq(feeds.id, Number(idMatch[1])), eq(feeds.userId, user.id)))
					.limit(1);
				return f ?? null;
			}
			const feedUrl = streamId.replace(/^feed\//, '');
			const [f] = await db
				.select()
				.from(feeds)
				.where(and(eq(feeds.url, feedUrl), eq(feeds.userId, user.id)))
				.limit(1);
			return f ?? null;
		};

		const resolveCategory = async (labelStream: string): Promise<number | undefined> => {
			const match = labelStream.match(/\/label\/(.+)$/);
			if (!match) return undefined;
			const catName = match[1].trim();
			if (!catName) return undefined;
			const [existing] = await db
				.select()
				.from(categories)
				.where(and(eq(categories.userId, user.id), eq(categories.name, catName)))
				.limit(1);
			if (existing) return existing.id;
			const [created] = await db
				.insert(categories)
				.values({ userId: user.id, name: catName, kind: 'normal' })
				.returning({ id: categories.id });
			return created.id;
		};

		const targetCatId = await resolveCategory(addLabel);
		const defaultCatId = removeLabel ? await ensureDefaultCategory(user.id) : undefined;

		if (ac === 'subscribe') {
			const catId = targetCatId ?? (await ensureDefaultCategory(user.id));
			for (let idx = 0; idx < streamIds.length; idx++) {
				const feedUrl = streamIds[idx].replace(/^feed\//, '');
				await subscribeToFeed(user.id, {
					url: feedUrl,
					name: titles[idx] || undefined,
					categoryId: catId
				});
			}
			return new Response('OK');
		}
		if (ac === 'unsubscribe') {
			for (const streamId of streamIds) {
				const f = await resolveTargetFeed(streamId);
				if (f) await deleteFeed(user.id, f.id);
			}
			return new Response('OK');
		}
		if (ac === 'edit') {
			for (let idx = 0; idx < streamIds.length; idx++) {
				const f = await resolveTargetFeed(streamIds[idx]);
				if (!f) continue;
				const nextCatId = targetCatId ?? defaultCatId;
				await updateFeed(user.id, f.id, {
					...(titles[idx] ? { name: titles[idx] } : {}),
					...(nextCatId ? { categoryId: nextCatId } : {})
				});
			}
			return new Response('OK');
		}
		return new Response('Bad Request', { status: 400 });
	}

	if (apiPath === 'tag/list') {
		const [catRows, labelRows, labelUnreadRows] = await Promise.all([
			db.select().from(categories).where(eq(categories.userId, user.id)).orderBy(asc(categories.name)),
			db.select().from(labels).where(eq(labels.userId, user.id)).orderBy(asc(labels.name)),
			db
				.select({ labelId: entryLabels.labelId, unread: count() })
				.from(entryLabels)
				.innerJoin(entries, eq(entries.id, entryLabels.entryId))
				.where(and(eq(entries.userId, user.id), eq(entries.isRead, false)))
				.groupBy(entryLabels.labelId)
		]);
		const labelUnreadMap = new Map(labelUnreadRows.map((r) => [r.labelId, r.unread]));

		const tags = [
			{ id: 'user/-/state/com.google/starred' },
			{ id: 'user/-/state/com.google/reading-list' },
			{ id: 'user/-/state/org.freshrss/main' },
			{ id: 'user/-/state/org.freshrss/important' },
			...catRows.map((c) => ({ id: `user/-/label/${c.name}`, type: 'folder' })),
			...labelRows.map((l) => ({
				id: `user/-/label/${l.name}`,
				type: 'tag',
				unread_count: labelUnreadMap.get(l.id) ?? 0
			}))
		];
		return Response.json({ tags });
	}

	if (apiPath === 'unread-count') {
		const [feedRows, catRows, unreadRows] = await Promise.all([
			db
				.select()
				.from(feeds)
				.where(and(eq(feeds.userId, user.id), ne(feeds.visibility, 'hidden'))),
			db.select().from(categories).where(eq(categories.userId, user.id)),
			db
				.select({
					feedId: entries.feedId,
					unread: count(),
					newest: sql<string>`max(${entries.id})::text`
				})
				.from(entries)
				.where(and(eq(entries.userId, user.id), eq(entries.isRead, false)))
				.groupBy(entries.feedId)
		]);

		const unreadMap = new Map(unreadRows.map((r) => [r.feedId, r]));
		const catTotals = new Map<number, { count: number; newest: string }>();
		let maxTotal = 0;

		const unreadcounts: Array<{ id: string; count: number; newestItemTimestampUsec: string }> = [];
		for (const f of feedRows) {
			const u = unreadMap.get(f.id);
			const cnt = u?.unread ?? 0;
			maxTotal += cnt;
			unreadcounts.push({
				id: `feed/${f.id}`,
				count: cnt,
				newestItemTimestampUsec: u?.newest ?? '0'
			});
			if (f.categoryId) {
				const prev = catTotals.get(f.categoryId) ?? { count: 0, newest: '0' };
				prev.count += cnt;
				if ((u?.newest ?? '0') > prev.newest) prev.newest = u?.newest ?? '0';
				catTotals.set(f.categoryId, prev);
			}
		}

		for (const c of catRows) {
			const t = catTotals.get(c.id) ?? { count: 0, newest: '0' };
			unreadcounts.push({
				id: `user/-/label/${c.name}`,
				count: t.count,
				newestItemTimestampUsec: t.newest
			});
		}

		return Response.json({ max: maxTotal, unreadcounts });
	}

	if (apiPath === 'stream/items/ids' || apiPath.startsWith('stream/contents')) {
		const streamIdFromPath = apiPath.startsWith('stream/contents/')
			? decodeURIComponent(apiPath.slice('stream/contents/'.length))
			: '';
		const streamId =
			getParam(url, formParams, 's') || streamIdFromPath || 'user/-/state/com.google/reading-list';
		const excludeTargets = getAllParamValues(url, formParams, 'xt');
		const includeTargets = getAllParamValues(url, formParams, 'it');
		const n = Math.min(Math.max(Number(getParam(url, formParams, 'n') || 100), 1), 10000);
		const reverse = getParam(url, formParams, 'r') === 'o';
		const ot = Number(getParam(url, formParams, 'ot') || 0);
		const nt = Number(getParam(url, formParams, 'nt') || 0);
		const continuation = getParam(url, formParams, 'c');

		const conditions: SQL[] = [eq(entries.userId, user.id)];

		if (streamId.endsWith('/state/com.google/starred')) {
			conditions.push(eq(entries.isFavorite, true));
		} else if (streamId.endsWith('/state/com.google/read')) {
			conditions.push(eq(entries.isRead, true));
		} else if (streamId.endsWith('/state/org.freshrss/important')) {
			conditions.push(
				sql`${entries.feedId} IN (SELECT id FROM feeds WHERE user_id = ${user.id} AND visibility = 'important')`
			);
		} else if (streamId.endsWith('/state/org.freshrss/main')) {
			conditions.push(
				sql`${entries.feedId} IN (SELECT id FROM feeds WHERE user_id = ${user.id} AND visibility IN ('important', 'main_stream'))`
			);
		} else if (streamId.startsWith('feed/')) {
			const tail = streamId.slice(5);
			if (/^\d+$/.test(tail)) {
				conditions.push(eq(entries.feedId, Number(tail)));
			} else {
				const [f] = await db
					.select({ id: feeds.id })
					.from(feeds)
					.where(and(eq(feeds.userId, user.id), eq(feeds.url, tail)))
					.limit(1);
				if (!f) {
					return Response.json(
						apiPath === 'stream/items/ids' ? { itemRefs: [] } : { id: streamId, items: [] }
					);
				}
				conditions.push(eq(entries.feedId, f.id));
			}
		} else if (streamId.includes('/label/')) {
			const name = streamId.split('/label/')[1];
			const [cat] = await db
				.select({ id: categories.id })
				.from(categories)
				.where(and(eq(categories.userId, user.id), eq(categories.name, name)))
				.limit(1);
			if (cat) {
				conditions.push(
					sql`${entries.feedId} IN (SELECT id FROM feeds WHERE user_id = ${user.id} AND category_id = ${cat.id} AND visibility <> 'hidden')`
				);
			} else {
				const [lbl] = await db
					.select({ id: labels.id })
					.from(labels)
					.where(and(eq(labels.userId, user.id), eq(labels.name, name)))
					.limit(1);
				if (lbl) {
					conditions.push(
						sql`EXISTS (SELECT 1 FROM ${entryLabels} WHERE ${entryLabels.entryId} = ${entries.id} AND ${entryLabels.labelId} = ${lbl.id})`
					);
				} else {
					return Response.json(
						apiPath === 'stream/items/ids' ? { itemRefs: [] } : { id: streamId, items: [] }
					);
				}
			}
		} else {
			// reading-list excludes hidden feeds
			conditions.push(
				sql`${entries.feedId} IN (SELECT id FROM feeds WHERE user_id = ${user.id} AND visibility <> 'hidden')`
			);
		}

		for (const xt of excludeTargets) {
			if (xt.endsWith('/state/com.google/read')) conditions.push(eq(entries.isRead, false));
			if (xt.endsWith('/state/com.google/starred')) conditions.push(eq(entries.isFavorite, false));
		}
		for (const it of includeTargets) {
			if (it.endsWith('/state/com.google/read')) conditions.push(eq(entries.isRead, true));
			if (it.endsWith('/state/com.google/starred')) conditions.push(eq(entries.isFavorite, true));
		}

		if (ot > 0) conditions.push(gte(entries.id, BigInt(ot) * 1_000_000n));
		if (nt > 0) conditions.push(lte(entries.id, BigInt(nt) * 1_000_000n));
		if (continuation && /^\d+$/.test(continuation)) {
			const contId = BigInt(continuation);
			conditions.push(reverse ? sql`${entries.id} > ${contId}` : sql`${entries.id} < ${contId}`);
		}

		if (apiPath === 'stream/items/ids') {
			const rows = await db
				.select({ id: entries.id })
				.from(entries)
				.where(and(...conditions))
				.orderBy(reverse ? asc(entries.id) : desc(entries.id))
				.limit(n + 1);

			const hasMore = rows.length > n;
			const sliced = hasMore ? rows.slice(0, n) : rows;
			return Response.json({
				itemRefs: sliced.map((r) => ({ id: r.id.toString() })),
				...(hasMore ? { continuation: sliced[sliced.length - 1].id.toString() } : {})
			});
		}

		const rows = await db
			.select({ entry: entries, feed: feeds, catName: categories.name })
			.from(entries)
			.innerJoin(feeds, eq(entries.feedId, feeds.id))
			.leftJoin(categories, eq(feeds.categoryId, categories.id))
			.where(and(...conditions))
			.orderBy(reverse ? asc(entries.id) : desc(entries.id))
			.limit(n + 1);

		const hasMore = rows.length > n;
		const sliced = hasMore ? rows.slice(0, n) : rows;
		const entryIds = sliced.map((r) => r.entry.id);
		const labelRows =
			entryIds.length > 0
				? await db
						.select({ entryId: entryLabels.entryId, name: labels.name })
						.from(entryLabels)
						.innerJoin(labels, eq(labels.id, entryLabels.labelId))
						.where(inArray(entryLabels.entryId, entryIds))
				: [];
		const labelsByEntry = new Map<bigint, string[]>();
		for (const lr of labelRows) {
			const arr = labelsByEntry.get(lr.entryId) ?? [];
			arr.push(lr.name);
			labelsByEntry.set(lr.entryId, arr);
		}

		return Response.json({
			id: streamId,
			updated: Math.floor(Date.now() / 1000),
			items: sliced.map((r) =>
				formatGReaderItem(r.entry, r.feed, r.catName, labelsByEntry.get(r.entry.id) ?? [])
			),
			...(hasMore ? { continuation: sliced[sliced.length - 1].entry.id.toString() } : {})
		});
	}

	if (apiPath === 'stream/items/contents') {
		const rawIds = getAllParamValues(url, formParams, 'i');
		const ids = rawIds.map(parseGReaderItemId).filter((v): v is bigint => v !== null);

		if (ids.length === 0) {
			return Response.json({ id: 'user/-/state/com.google/reading-list', items: [] });
		}

		const rows = await db
			.select({ entry: entries, feed: feeds, catName: categories.name })
			.from(entries)
			.innerJoin(feeds, eq(entries.feedId, feeds.id))
			.leftJoin(categories, eq(feeds.categoryId, categories.id))
			.where(and(eq(entries.userId, user.id), inArray(entries.id, ids)))
			.orderBy(desc(entries.id));

		const labelRows = await db
			.select({ entryId: entryLabels.entryId, name: labels.name })
			.from(entryLabels)
			.innerJoin(labels, eq(labels.id, entryLabels.labelId))
			.where(inArray(entryLabels.entryId, ids));
		const labelsByEntry = new Map<bigint, string[]>();
		for (const lr of labelRows) {
			const arr = labelsByEntry.get(lr.entryId) ?? [];
			arr.push(lr.name);
			labelsByEntry.set(lr.entryId, arr);
		}

		return Response.json({
			id: 'user/-/state/com.google/reading-list',
			updated: Math.floor(Date.now() / 1000),
			items: rows.map((r) =>
				formatGReaderItem(r.entry, r.feed, r.catName, labelsByEntry.get(r.entry.id) ?? [])
			)
		});
	}

	// Write endpoints validate action token `T`
	if (
		apiPath === 'edit-tag' ||
		apiPath === 'rename-tag' ||
		apiPath === 'disable-tag' ||
		apiPath === 'mark-all-as-read'
	) {
		const writeToken = getParam(url, formParams, 'T').trim();
		if (!isValidWriteToken(user, writeToken)) {
			logger.warn(
				{
					method: request.method,
					path: cleanPath,
					userId: user.id,
					tokenLength: writeToken.length
				},
				'GReader invalid write token'
			);
			return gReaderUnauthorized();
		}
	}

	if (apiPath === 'edit-tag') {
		const ids = getAllParamValues(url, formParams, 'i')
			.map(parseGReaderItemId)
			.filter((v): v is bigint => v !== null);
		const addTags = getAllParamValues(url, formParams, 'a');
		const removeTags = getAllParamValues(url, formParams, 'r');

		for (const tag of addTags) {
			if (tag.endsWith('/state/com.google/read')) {
				await markEntriesRead(user.id, ids, true);
			} else if (tag.endsWith('/state/com.google/starred')) {
				await markEntriesFavorite(user.id, ids, true);
			} else if (tag.includes('/label/')) {
				const name = tag.split('/label/')[1].trim();
				if (name) {
					const [existing] = await db
						.select()
						.from(labels)
						.where(and(eq(labels.userId, user.id), eq(labels.name, name)))
						.limit(1);
					const labelId =
						existing?.id ??
						(
							await db
								.insert(labels)
								.values({ userId: user.id, name })
								.returning({ id: labels.id })
						)[0].id;
					for (const eid of ids) {
						await toggleEntryLabel(user.id, eid, labelId, true);
					}
				}
			}
		}

		for (const tag of removeTags) {
			if (tag.endsWith('/state/com.google/read')) {
				await markEntriesRead(user.id, ids, false);
			} else if (tag.endsWith('/state/com.google/starred')) {
				await markEntriesFavorite(user.id, ids, false);
			} else if (tag.includes('/label/')) {
				const name = tag.split('/label/')[1].trim();
				const [existing] = await db
					.select()
					.from(labels)
					.where(and(eq(labels.userId, user.id), eq(labels.name, name)))
					.limit(1);
				if (existing) {
					for (const eid of ids) {
						await toggleEntryLabel(user.id, eid, existing.id, false);
					}
				}
			}
		}

		return new Response('OK');
	}

	if (apiPath === 'rename-tag') {
		const s = getParam(url, formParams, 's');
		const dest = getParam(url, formParams, 'dest');
		const oldName = s.split('/label/')[1]?.trim();
		const newName = dest.split('/label/')[1]?.trim();
		if (oldName && newName) {
			await db
				.update(categories)
				.set({ name: newName })
				.where(and(eq(categories.userId, user.id), eq(categories.name, oldName)));
			await db
				.update(labels)
				.set({ name: newName })
				.where(and(eq(labels.userId, user.id), eq(labels.name, oldName)));
		}
		return new Response('OK');
	}

	if (apiPath === 'disable-tag') {
		const streamIds = getAllParamValues(url, formParams, 's');
		for (const s of streamIds) {
			const name = s.split('/label/')[1]?.trim();
			if (!name) continue;
			await db
				.delete(labels)
				.where(and(eq(labels.userId, user.id), eq(labels.name, name)));
			await db
				.delete(categories)
				.where(
					and(
						eq(categories.userId, user.id),
						eq(categories.name, name),
						ne(categories.name, 'Uncategorized')
					)
				);
		}
		return new Response('OK');
	}

	if (apiPath === 'mark-all-as-read') {
		const s = getParam(url, formParams, 's');
		const ts = getParam(url, formParams, 'ts');
		const maxId = normalizeTimestampToMicros(ts);

		let scope = 'a';
		if (s.endsWith('/state/org.freshrss/important')) {
			scope = 'i';
		} else if (s.endsWith('/state/org.freshrss/main')) {
			scope = 'a';
		} else if (s.endsWith('/state/com.google/reading-list')) {
			scope = 'all';
		} else if (s.startsWith('feed/')) {
			const tail = s.slice(5);
			if (/^\d+$/.test(tail)) {
				scope = `f:${tail}`;
			} else {
				const [f] = await db
					.select({ id: feeds.id })
					.from(feeds)
					.where(and(eq(feeds.userId, user.id), eq(feeds.url, tail)))
					.limit(1);
				if (f) scope = `f:${f.id}`;
			}
		} else if (s.includes('/label/')) {
			const name = s.split('/label/')[1];
			const [cat] = await db
				.select({ id: categories.id })
				.from(categories)
				.where(and(eq(categories.userId, user.id), eq(categories.name, name)))
				.limit(1);
			if (cat) scope = `c:${cat.id}`;
			else {
				const [lbl] = await db
					.select({ id: labels.id })
					.from(labels)
					.where(and(eq(labels.userId, user.id), eq(labels.name, name)))
					.limit(1);
				if (lbl) scope = `t:${lbl.id}`;
			}
		}

		await markScopeRead(user.id, { scope, maxId, isRead: true });
		return new Response('OK');
	}

	logger.warn(
		{ method: request.method, path: cleanPath, query: url.search },
		'GReader unknown endpoint'
	);
	return gReaderText('Not Found', 404);
}
