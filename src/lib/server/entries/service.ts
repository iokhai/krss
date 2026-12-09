import { and, asc, count, desc, eq, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db';
import {
	categories,
	entries,
	entryLabels,
	feeds,
	labels,
	savedQueries,
	shareTargets,
	type EntryRow
} from '#lib/server/db/schema';
import { publishUserEvent } from '#lib/server/events/bus';
import {
	emitEntriesFavoriteChangedHooks,
	emitEntriesReadChangedHooks,
	listActiveEntryActionsForUser
} from '#lib/server/plugins/manager';
import { compileSearchAstToSql, parseBooleanSearch } from '#lib/server/search/boolean-search';
import type { Locale } from '#lib/shared/config';
import type { ActiveEntryAction } from '#lib/shared/plugins';
import { sortByLocaleName, sortCategoriesByPositionAndLocale } from '#lib/shared/sort';

export interface SidebarFeedItem {
	id: number;
	categoryId: number | null;
	name: string;
	url: string;
	website: string;
	kind: string;
	visibility: string;
	faviconHash: string | null;
	muted: boolean;
	inError: boolean;
	lastError: string | null;
	unreadCount: number;
	favoriteCount: number;
}

export interface SidebarCategoryItem {
	id: number;
	name: string;
	position: number;
	kind: string;
	opmlUrl: string | null;
	unreadCount: number;
	favoriteCount: number;
	feeds: SidebarFeedItem[];
}

export interface SidebarData {
	totalUnread: number;
	importantUnread: number;
	favoritesCount: number;
	categories: SidebarCategoryItem[];
	labels: Array<{ id: number; name: string; color: string | null; unreadCount: number }>;
	savedQueries: Array<{
		id: number;
		name: string;
		scope: string;
		searchQuery: string;
		stateFilter: string;
		sortBy: string;
		sortOrder: string;
		shareToken: string | null;
		shareRss: boolean;
		shareOpml: boolean;
	}>;
	shareTargets: Array<{ id: number; type: string; name: string; customUrl: string | null }>;
	entryActions: ActiveEntryAction[];
}

export async function getSidebarData(
	userId: number,
	locale: Locale = 'en'
): Promise<SidebarData> {
	const [
		catRows,
		feedRows,
		countsByFeedRows,
		labelRows,
		labelUnreadRows,
		queryRows,
		shareRows,
		entryActions
	] = await Promise.all([
			db
				.select()
				.from(categories)
				.where(eq(categories.userId, userId))
				.orderBy(asc(categories.position), asc(categories.name)),
			db
				.select()
				.from(feeds)
				.where(eq(feeds.userId, userId))
				.orderBy(asc(feeds.name)),
			db
				.select({
					feedId: entries.feedId,
					unread: sql<number>`count(*) filter (where ${entries.isRead} = false)::int`,
					favorites: sql<number>`count(*) filter (where ${entries.isFavorite} = true)::int`
				})
				.from(entries)
				.where(eq(entries.userId, userId))
				.groupBy(entries.feedId),
			db
				.select()
				.from(labels)
				.where(eq(labels.userId, userId))
				.orderBy(asc(labels.name)),
			db
				.select({ labelId: entryLabels.labelId, unread: count() })
				.from(entryLabels)
				.innerJoin(entries, eq(entries.id, entryLabels.entryId))
				.where(and(eq(entries.userId, userId), eq(entries.isRead, false)))
				.groupBy(entryLabels.labelId),
			db
				.select()
				.from(savedQueries)
				.where(eq(savedQueries.userId, userId))
				.orderBy(asc(savedQueries.position), asc(savedQueries.name)),
			db
				.select()
				.from(shareTargets)
				.where(eq(shareTargets.userId, userId))
				.orderBy(asc(shareTargets.position), asc(shareTargets.id)),
			listActiveEntryActionsForUser(userId)
		]);

	const unreadMap = new Map<number, number>(countsByFeedRows.map((r) => [r.feedId, r.unread]));
	const favMap = new Map<number, number>(countsByFeedRows.map((r) => [r.feedId, r.favorites]));
	const labelUnreadMap = new Map<number, number>(labelUnreadRows.map((r) => [r.labelId, r.unread]));

	let totalUnread = 0;
	let importantUnread = 0;
	let favoritesCount = 0;

	const feedsByCat = new Map<number | null, SidebarFeedItem[]>();
	for (const f of feedRows) {
		const unreadCount = unreadMap.get(f.id) ?? 0;
		const favoriteCount = favMap.get(f.id) ?? 0;
		favoritesCount += favoriteCount;
		if (f.visibility === 'important' || f.visibility === 'main_stream') {
			totalUnread += unreadCount;
		}
		if (f.visibility === 'important') {
			importantUnread += unreadCount;
		}

		const item: SidebarFeedItem = {
			id: f.id,
			categoryId: f.categoryId,
			name: f.name,
			url: f.url,
			website: f.website,
			kind: f.kind,
			visibility: f.visibility,
			faviconHash: f.customFaviconHash ?? f.faviconHash,
			muted: f.muted,
			inError: f.errorSince !== null && !f.muted,
			lastError: f.lastError,
			unreadCount,
			favoriteCount
		};

		const list = feedsByCat.get(f.categoryId) ?? [];
		list.push(item);
		feedsByCat.set(f.categoryId, list);
	}

	const sortedCats = sortCategoriesByPositionAndLocale(catRows, locale);
	const sidebarCategories: SidebarCategoryItem[] = sortedCats.map((c) => {
		const catFeeds = sortByLocaleName(feedsByCat.get(c.id) ?? [], locale);
		const visibleFeeds = catFeeds.filter((f) => f.visibility !== 'hidden');
		const unreadCount = visibleFeeds.reduce((sum, f) => sum + f.unreadCount, 0);
		const favoriteCount = visibleFeeds.reduce((sum, f) => sum + f.favoriteCount, 0);
		return {
			id: c.id,
			name: c.name,
			position: c.position,
			kind: c.kind,
			opmlUrl: c.opmlUrl,
			unreadCount,
			favoriteCount,
			feeds: catFeeds
		};
	});

	return {
		totalUnread,
		importantUnread,
		favoritesCount,
		categories: sidebarCategories,
		labels: sortByLocaleName(
			labelRows.map((l) => ({
				id: l.id,
				name: l.name,
				color: l.color,
				unreadCount: labelUnreadMap.get(l.id) ?? 0
			})),
			locale
		),
		savedQueries: queryRows.map((q) => ({
			id: q.id,
			name: q.name,
			scope: q.scope,
			searchQuery: q.searchQuery,
			stateFilter: q.stateFilter,
			sortBy: q.sortBy,
			sortOrder: q.sortOrder,
			shareToken: q.shareToken,
			shareRss: q.shareRss,
			shareOpml: q.shareOpml
		})),
		shareTargets: shareRows.map((s) => ({
			id: s.id,
			type: s.type,
			name: s.name,
			customUrl: s.customUrl
		})),
		entryActions
	};
}

export interface ListEntriesQuery {
	scope?: string; // 'a' | 'i' | 's' | 'c:<id>' | 'f:<id>' | 't:<id>' | 'q:<id>'
	state?: 'unread' | 'read' | 'all' | 'favorites';
	search?: string;
	sort?: 'id' | 'date' | 'title' | 'link' | 'feed' | 'category' | 'length' | 'rand';
	order?: 'DESC' | 'ASC';
	limit?: number;
	offset?: number;
	beforeId?: bigint;
}

export interface EntryListItem {
	id: string;
	feedId: number;
	feedName: string;
	feedFaviconHash: string | null;
	categoryName: string | null;
	guid: string;
	title: string;
	authors: string[];
	summary: string;
	contentHtml: string;
	link: string;
	thumbnailUrl: string | null;
	publishedAt: string;
	isRead: boolean;
	isFavorite: boolean;
	articleTags: string[];
	enclosures: EntryRow['enclosures'];
	labelIds: number[];
}

export async function listEntries(
	userId: number,
	query: ListEntriesQuery
): Promise<{ items: EntryListItem[]; hasMore: boolean }> {
	let scope = query.scope ?? 'a';
	let state = query.state ?? 'unread';
	let searchText = query.search?.trim() ?? '';
	let sort = query.sort ?? 'id';
	let order = query.order ?? 'DESC';

	// Resolve saved query scope `q:<id>`
	if (scope.startsWith('q:')) {
		const qId = Number(scope.slice(2));
		const [sq] = await db
			.select()
			.from(savedQueries)
			.where(and(eq(savedQueries.id, qId), eq(savedQueries.userId, userId)))
			.limit(1);
		if (sq) {
			scope = sq.scope;
			if (!query.state) {
				state = (sq.stateFilter as ListEntriesQuery['state']) || 'all';
			}
			searchText = [sq.searchQuery, searchText].filter(Boolean).join(' AND ');
			if (!query.sort) sort = (sq.sortBy as ListEntriesQuery['sort']) || 'id';
			if (!query.order) order = sq.sortOrder === 'ASC' ? 'ASC' : 'DESC';
		}
	}

	const conditions: SQL[] = [eq(entries.userId, userId)];

	if (scope === 'a') {
		conditions.push(or(eq(feeds.visibility, 'important'), eq(feeds.visibility, 'main_stream'))!);
	} else if (scope === 'i') {
		conditions.push(eq(feeds.visibility, 'important'));
	} else if (scope === 's') {
		conditions.push(eq(entries.isFavorite, true));
	} else if (scope.startsWith('c:')) {
		const catId = Number(scope.slice(2));
		conditions.push(eq(feeds.categoryId, catId));
		conditions.push(sql`${feeds.visibility} <> 'hidden'`);
	} else if (scope.startsWith('f:')) {
		const feedId = Number(scope.slice(2));
		conditions.push(eq(entries.feedId, feedId));
	} else if (scope.startsWith('t:')) {
		const labelId = Number(scope.slice(2));
		conditions.push(
			sql`EXISTS (SELECT 1 FROM ${entryLabels} WHERE ${entryLabels.entryId} = ${entries.id} AND ${entryLabels.labelId} = ${labelId})`
		);
	}

	if (state === 'unread') {
		conditions.push(eq(entries.isRead, false));
	} else if (state === 'read') {
		conditions.push(eq(entries.isRead, true));
	} else if (state === 'favorites') {
		conditions.push(eq(entries.isFavorite, true));
	}

	if (query.beforeId) {
		conditions.push(sql`${entries.id} < ${query.beforeId}`);
	}

	if (searchText) {
		const ast = parseBooleanSearch(searchText);
		if (ast) {
			conditions.push(compileSearchAstToSql(ast, { userId }));
		}
	}

	const dir = order === 'ASC' ? asc : desc;
	let orderExpr: SQL;
	switch (sort) {
		case 'date':
			orderExpr = dir(entries.publishedAt);
			break;
		case 'title':
			orderExpr = dir(entries.title);
			break;
		case 'link':
			orderExpr = dir(entries.link);
			break;
		case 'feed':
			orderExpr = dir(feeds.name);
			break;
		case 'category':
			orderExpr = dir(categories.name);
			break;
		case 'length':
			orderExpr = order === 'ASC' ? sql`length(${entries.contentText}) ASC` : sql`length(${entries.contentText}) DESC`;
			break;
		case 'rand':
			orderExpr = sql`random()`;
			break;
		case 'id':
		default:
			orderExpr = dir(entries.id);
			break;
	}

	const pageLimit = Math.min(Math.max(query.limit ?? 50, 1), 200);
	const pageOffset = Math.max(query.offset ?? 0, 0);

	const rows = await db
		.select({
			entry: entries,
			feedName: feeds.name,
			feedFaviconHash: feeds.faviconHash,
			feedCustomFaviconHash: feeds.customFaviconHash,
			categoryName: categories.name
		})
		.from(entries)
		.innerJoin(feeds, eq(entries.feedId, feeds.id))
		.leftJoin(categories, eq(feeds.categoryId, categories.id))
		.where(and(...conditions))
		.orderBy(orderExpr, desc(entries.id))
		.limit(pageLimit + 1)
		.offset(pageOffset);

	const hasMore = rows.length > pageLimit;
	const sliced = hasMore ? rows.slice(0, pageLimit) : rows;
	const ids = sliced.map((r) => r.entry.id);

	const labelLinks =
		ids.length > 0
			? await db
					.select()
					.from(entryLabels)
					.where(inArray(entryLabels.entryId, ids))
			: [];

	const labelsByEntry = new Map<bigint, number[]>();
	for (const link of labelLinks) {
		const arr = labelsByEntry.get(link.entryId) ?? [];
		arr.push(link.labelId);
		labelsByEntry.set(link.entryId, arr);
	}

	return {
		hasMore,
		items: sliced.map((r) => ({
			id: r.entry.id.toString(),
			feedId: r.entry.feedId,
			feedName: r.feedName,
			feedFaviconHash: r.feedCustomFaviconHash ?? r.feedFaviconHash,
			categoryName: r.categoryName,
			guid: r.entry.guid,
			title: r.entry.title,
			authors: r.entry.authors,
			summary: r.entry.summary,
			contentHtml: r.entry.contentHtml,
			link: r.entry.link,
			thumbnailUrl: r.entry.thumbnailUrl,
			publishedAt: r.entry.publishedAt.toISOString(),
			isRead: r.entry.isRead,
			isFavorite: r.entry.isFavorite,
			articleTags: r.entry.articleTags,
			enclosures: r.entry.enclosures,
			labelIds: labelsByEntry.get(r.entry.id) ?? []
		}))
	};
}

export async function markEntriesRead(
	userId: number,
	entryIds: bigint[],
	isRead: boolean
): Promise<number> {
	if (entryIds.length === 0) return 0;
	const updated = await db
		.update(entries)
		.set({ isRead, userModifiedAt: new Date() })
		.where(and(eq(entries.userId, userId), inArray(entries.id, entryIds)))
		.returning({ id: entries.id });

	if (updated.length > 0) {
		publishUserEvent(userId, { type: 'entries_changed' });
		void emitEntriesReadChangedHooks(
			userId,
			updated.map((r) => r.id.toString()),
			isRead
		);
	}
	return updated.length;
}

export async function markEntriesFavorite(
	userId: number,
	entryIds: bigint[],
	isFavorite: boolean
): Promise<number> {
	if (entryIds.length === 0) return 0;
	const updated = await db
		.update(entries)
		.set({ isFavorite, userModifiedAt: new Date() })
		.where(and(eq(entries.userId, userId), inArray(entries.id, entryIds)))
		.returning({ id: entries.id });

	if (updated.length > 0) {
		publishUserEvent(userId, { type: 'entries_changed' });
		void emitEntriesFavoriteChangedHooks(
			userId,
			updated.map((r) => r.id.toString()),
			isFavorite
		);
	}
	return updated.length;
}

export async function markScopeRead(
	userId: number,
	options: {
		scope: string;
		beforeDate?: Date;
		maxId?: bigint;
		isRead?: boolean;
	}
): Promise<number> {
	const isRead = options.isRead ?? true;
	const conditions: SQL[] = [eq(entries.userId, userId), eq(entries.isRead, !isRead)];

	if (options.beforeDate) {
		conditions.push(lte(entries.publishedAt, options.beforeDate));
	}
	if (options.maxId) {
		conditions.push(lte(entries.id, options.maxId));
	}

	const scope = options.scope;
	if (scope === 'i') {
		conditions.push(
			sql`${entries.feedId} IN (SELECT id FROM feeds WHERE user_id = ${userId} AND visibility = 'important')`
		);
	} else if (scope === 'a') {
		conditions.push(
			sql`${entries.feedId} IN (SELECT id FROM feeds WHERE user_id = ${userId} AND visibility IN ('important', 'main_stream'))`
		);
	} else if (scope === 's') {
		conditions.push(eq(entries.isFavorite, true));
	} else if (scope.startsWith('c:')) {
		const catId = Number(scope.slice(2));
		conditions.push(
			sql`${entries.feedId} IN (SELECT id FROM feeds WHERE user_id = ${userId} AND category_id = ${catId})`
		);
	} else if (scope.startsWith('f:')) {
		conditions.push(eq(entries.feedId, Number(scope.slice(2))));
	} else if (scope.startsWith('t:')) {
		const labelId = Number(scope.slice(2));
		conditions.push(
			sql`EXISTS (SELECT 1 FROM ${entryLabels} WHERE ${entryLabels.entryId} = ${entries.id} AND ${entryLabels.labelId} = ${labelId})`
		);
	}

	const updated = await db
		.update(entries)
		.set({ isRead, userModifiedAt: new Date() })
		.where(and(...conditions))
		.returning({ id: entries.id });

	if (updated.length > 0) {
		publishUserEvent(userId, { type: 'entries_changed' });
	}
	return updated.length;
}

export async function toggleEntryLabel(
	userId: number,
	entryId: bigint,
	labelId: number,
	attach: boolean
): Promise<boolean> {
	const [entry] = await db
		.select({ id: entries.id })
		.from(entries)
		.where(and(eq(entries.id, entryId), eq(entries.userId, userId)))
		.limit(1);
	const [label] = await db
		.select({ id: labels.id })
		.from(labels)
		.where(and(eq(labels.id, labelId), eq(labels.userId, userId)))
		.limit(1);

	if (!entry || !label) return false;

	if (attach) {
		await db.insert(entryLabels).values({ entryId, labelId }).onConflictDoNothing();
	} else {
		await db
			.delete(entryLabels)
			.where(and(eq(entryLabels.entryId, entryId), eq(entryLabels.labelId, labelId)));
	}

	await db
		.update(entries)
		.set({ userModifiedAt: new Date() })
		.where(eq(entries.id, entryId));

	publishUserEvent(userId, { type: 'entries_changed' });
	return true;
}
