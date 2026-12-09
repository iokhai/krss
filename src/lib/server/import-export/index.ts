import { and, asc, desc, eq } from 'drizzle-orm';
import { generateOpml, parseOpml } from 'feedsmith';
import { db } from '#lib/server/db';
import {
	categories,
	entries,
	entryLabels,
	feeds,
	filterRules,
	labels,
	savedQueries
} from '#lib/server/db/schema';
import { decodeResponseBody } from '#lib/server/feeds/encoding';
import { fetchUrlSafely } from '#lib/server/feeds/fetcher';
import { nextEntryId } from '#lib/server/feeds/id';
import { sanitizeArticleHtml } from '#lib/server/feeds/sanitizer';
import { ensureDefaultCategory } from '#lib/server/feeds/service';
import { getSystemSettings } from '#lib/server/settings/system';
import type { FeedKind, FeedVisibility } from '#lib/shared/types';
import { createHash } from 'node:crypto';

export async function exportUserOpml(
	userId: number,
	options: { title?: string; categoryId?: number } = {}
): Promise<string> {
	const catRows = await db
		.select()
		.from(categories)
		.where(
			options.categoryId
				? and(eq(categories.userId, userId), eq(categories.id, options.categoryId))
				: eq(categories.userId, userId)
		)
		.orderBy(asc(categories.position), asc(categories.name));

	const feedRows = await db
		.select()
		.from(feeds)
		.where(eq(feeds.userId, userId))
		.orderBy(asc(feeds.name));

	const feedsByCat = new Map<number | null, typeof feedRows>();
	for (const f of feedRows) {
		const arr = feedsByCat.get(f.categoryId) ?? [];
		arr.push(f);
		feedsByCat.set(f.categoryId, arr);
	}

	const outlines = catRows.map((cat) => ({
		text: cat.name,
		title: cat.name,
		outlines: (feedsByCat.get(cat.id) ?? []).map((f) => ({
			text: f.name,
			title: f.name,
			type: f.kind === 'json_feed' ? 'json' : 'rss',
			xmlUrl: f.url,
			htmlUrl: f.website || undefined,
			description: f.description || undefined
		}))
	}));

	return generateOpml({
		head: {
			title: options.title ?? 'krss Subscriptions',
			dateCreated: new Date()
		},
		body: { outlines }
	});
}

interface FlatOpmlFeed {
	categoryName: string;
	name: string;
	url: string;
	website: string;
	description: string;
	kind: FeedKind;
}

const DEFAULT_CATEGORY_ALIASES = new Set([
	'uncategorized',
	'未分类',
	'未分類',
	'non classé',
	'unkategorisiert',
	'sin categoría',
	'без категории'
]);

function normalizeImportedCategoryName(raw: string): string {
	const trimmed = raw.trim();
	if (!trimmed || DEFAULT_CATEGORY_ALIASES.has(trimmed.toLowerCase())) {
		return 'Uncategorized';
	}
	return trimmed;
}

function flattenOpmlOutlines(
	outlines: Array<{
		text?: string;
		title?: string;
		type?: string;
		xmlUrl?: string;
		htmlUrl?: string;
		description?: string;
		outlines?: unknown[];
	}>,
	currentCategory: string,
	acc: FlatOpmlFeed[]
): void {
	for (const node of outlines) {
		const label = (node.title ?? node.text ?? '').trim();
		if (node.xmlUrl?.trim()) {
			acc.push({
				categoryName: normalizeImportedCategoryName(currentCategory),
				name: label || node.xmlUrl.trim(),
				url: node.xmlUrl.trim(),
				website: node.htmlUrl?.trim() ?? '',
				description: node.description?.trim() ?? '',
				kind: node.type?.toLowerCase() === 'json' ? 'json_feed' : 'rss'
			});
		} else if (Array.isArray(node.outlines) && node.outlines.length > 0) {
			flattenOpmlOutlines(
				node.outlines as typeof outlines,
				normalizeImportedCategoryName(label || currentCategory),
				acc
			);
		}
	}
}

export async function importUserOpml(
	userId: number,
	opmlXml: string,
	options: { targetCategoryId?: number } = {}
): Promise<{ importedCategories: number; importedFeeds: number; skippedFeeds: number }> {
	const parsed = parseOpml(opmlXml);
	const flat: FlatOpmlFeed[] = [];
	flattenOpmlOutlines(
		(parsed.body?.outlines ?? []) as Parameters<typeof flattenOpmlOutlines>[0],
		'Uncategorized',
		flat
	);

	const existingCats = await db
		.select()
		.from(categories)
		.where(eq(categories.userId, userId));
	const catMap = new Map<string, number>(existingCats.map((c) => [c.name.toLowerCase(), c.id]));

	const existingFeeds = await db
		.select({ url: feeds.url })
		.from(feeds)
		.where(eq(feeds.userId, userId));
	const existingUrls = new Set(existingFeeds.map((f) => f.url));

	let importedCategories = 0;
	let importedFeeds = 0;
	let skippedFeeds = 0;

	for (const item of flat) {
		if (existingUrls.has(item.url)) {
			skippedFeeds++;
			continue;
		}

		let catId = options.targetCategoryId;
		if (!catId) {
			const key = item.categoryName.toLowerCase();
			catId = catMap.get(key);
			if (!catId) {
				const [createdCat] = await db
					.insert(categories)
					.values({
						userId,
						name: item.categoryName,
						kind: 'normal'
					})
					.onConflictDoNothing()
					.returning({ id: categories.id });
				catId = createdCat?.id ?? (await ensureDefaultCategory(userId));
				catMap.set(key, catId);
				importedCategories++;
			}
		}

		await db
			.insert(feeds)
			.values({
				userId,
				categoryId: catId,
				url: item.url,
				kind: item.kind,
				visibility: 'main_stream',
				name: item.name,
				website: item.website,
				description: item.description,
				nextFetchAt: new Date()
			})
			.onConflictDoNothing();

		existingUrls.add(item.url);
		importedFeeds++;
	}

	return { importedCategories, importedFeeds, skippedFeeds };
}

export async function syncDynamicOpmlCategory(
	userId: number,
	categoryId: number
): Promise<{ importedFeeds: number; removedFeeds: number }> {
	const [cat] = await db
		.select()
		.from(categories)
		.where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
		.limit(1);

	if (!cat || cat.kind !== 'dynamic_opml' || !cat.opmlUrl) {
		throw new Error('Category is not a Dynamic OPML category');
	}

	const sys = await getSystemSettings();
	const now = new Date();
	try {
		const res = await fetchUrlSafely({
			url: cat.opmlUrl,
			systemHttp: sys.httpOptions,
			limits: sys.limits,
			internalHostAllowlist: sys.internalHostAllowlist
		});
		if (res.status !== 'ok') {
			return { importedFeeds: 0, removedFeeds: 0 };
		}

		const xml = decodeResponseBody(res.body, res.contentType);
		const parsed = parseOpml(xml);
		const flat: FlatOpmlFeed[] = [];
		flattenOpmlOutlines(
			(parsed.body?.outlines ?? []) as Parameters<typeof flattenOpmlOutlines>[0],
			cat.name,
			flat
		);

		const remoteUrls = new Set(flat.map((f) => f.url));
		const existingCatFeeds = await db
			.select()
			.from(feeds)
			.where(and(eq(feeds.userId, userId), eq(feeds.categoryId, cat.id)));

		let removedFeeds = 0;
		for (const f of existingCatFeeds) {
			if (!remoteUrls.has(f.url)) {
				await db.delete(feeds).where(eq(feeds.id, f.id));
				removedFeeds++;
			}
		}

		const { importedFeeds } = await importUserOpml(userId, xml, { targetCategoryId: cat.id });

		await db
			.update(categories)
			.set({ lastFetchedAt: now, errorSince: null, lastError: null })
			.where(eq(categories.id, cat.id));

		return { importedFeeds, removedFeeds };
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		await db
			.update(categories)
			.set({ errorSince: cat.errorSince ?? now, lastError: message.slice(0, 500) })
			.where(eq(categories.id, cat.id));
		throw err;
	}
}

export interface KrssJsonBackup {
	version: 1;
	exportedAt: string;
	categories: Array<{ name: string; kind: string; opmlUrl: string | null }>;
	feeds: Array<{
		url: string;
		name: string;
		categoryName: string;
		kind: FeedKind;
		visibility: FeedVisibility;
		website: string;
		description: string;
		ttlSeconds: number;
		muted: boolean;
		pathEntries: string | null;
	}>;
	labels: Array<{ name: string; color: string | null }>;
	filterRules: Array<{
		scope: string;
		categoryName?: string;
		feedUrl?: string;
		searchQuery: string;
		actions: { markRead?: boolean; markFavorite?: boolean; labelNames?: string[] };
		enabled: boolean;
	}>;
	savedQueries: Array<{
		name: string;
		description: string;
		scope: string;
		searchQuery: string;
		stateFilter: string;
		sortBy: string;
		sortOrder: string;
		shareRss: boolean;
		shareOpml: boolean;
	}>;
	entries?: Array<{
		feedUrl: string;
		guid: string;
		title: string;
		authors: string[];
		contentHtml: string;
		link: string;
		publishedAt: string;
		isRead: boolean;
		isFavorite: boolean;
		articleTags: string[];
		labelNames: string[];
	}>;
}

export async function exportUserJson(
	userId: number,
	options: { includeEntries?: boolean; maxEntries?: number } = {}
): Promise<KrssJsonBackup> {
	const [catRows, feedRows, labelRows, ruleRows, queryRows] = await Promise.all([
		db.select().from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.id)),
		db.select().from(feeds).where(eq(feeds.userId, userId)).orderBy(asc(feeds.id)),
		db.select().from(labels).where(eq(labels.userId, userId)).orderBy(asc(labels.id)),
		db.select().from(filterRules).where(eq(filterRules.userId, userId)).orderBy(asc(filterRules.position)),
		db.select().from(savedQueries).where(eq(savedQueries.userId, userId)).orderBy(asc(savedQueries.position))
	]);

	const catById = new Map(catRows.map((c) => [c.id, c.name]));
	const feedById = new Map(feedRows.map((f) => [f.id, f.url]));
	const labelById = new Map(labelRows.map((l) => [l.id, l.name]));

	const backup: KrssJsonBackup = {
		version: 1,
		exportedAt: new Date().toISOString(),
		categories: catRows.map((c) => ({ name: c.name, kind: c.kind, opmlUrl: c.opmlUrl })),
		feeds: feedRows.map((f) => ({
			url: f.url,
			name: f.name,
			categoryName: (f.categoryId ? catById.get(f.categoryId) : null) ?? 'Uncategorized',
			kind: f.kind,
			visibility: f.visibility,
			website: f.website,
			description: f.description,
			ttlSeconds: f.ttlSeconds,
			muted: f.muted,
			pathEntries: f.pathEntries
		})),
		labels: labelRows.map((l) => ({ name: l.name, color: l.color })),
		filterRules: ruleRows.map((r) => ({
			scope: r.scope,
			categoryName: r.categoryId ? catById.get(r.categoryId) : undefined,
			feedUrl: r.feedId ? feedById.get(r.feedId) : undefined,
			searchQuery: r.searchQuery,
			actions: {
				markRead: r.actions.markRead,
				markFavorite: r.actions.markFavorite,
				labelNames: (r.actions.labelIds ?? [])
					.map((id) => labelById.get(id))
					.filter((v): v is string => Boolean(v))
			},
			enabled: r.enabled
		})),
		savedQueries: queryRows.map((q) => ({
			name: q.name,
			description: q.description,
			scope: q.scope,
			searchQuery: q.searchQuery,
			stateFilter: q.stateFilter,
			sortBy: q.sortBy,
			sortOrder: q.sortOrder,
			shareRss: q.shareRss,
			shareOpml: q.shareOpml
		}))
	};

	if (options.includeEntries) {
		const entryRows = await db
			.select()
			.from(entries)
			.where(eq(entries.userId, userId))
			.orderBy(desc(entries.id))
			.limit(options.maxEntries ?? 5000);

		const elRows = await db
			.select({ entryId: entryLabels.entryId, labelId: entryLabels.labelId })
			.from(entryLabels)
			.innerJoin(entries, eq(entries.id, entryLabels.entryId))
			.where(eq(entries.userId, userId));

		const labelsByEntry = new Map<bigint, string[]>();
		for (const row of elRows) {
			const name = labelById.get(row.labelId);
			if (!name) continue;
			const list = labelsByEntry.get(row.entryId) ?? [];
			list.push(name);
			labelsByEntry.set(row.entryId, list);
		}

		backup.entries = entryRows.map((e) => ({
			feedUrl: feedById.get(e.feedId) ?? '',
			guid: e.guid,
			title: e.title,
			authors: e.authors,
			contentHtml: e.contentHtml,
			link: e.link,
			publishedAt: e.publishedAt.toISOString(),
			isRead: e.isRead,
			isFavorite: e.isFavorite,
			articleTags: e.articleTags,
			labelNames: labelsByEntry.get(e.id) ?? []
		}));
	}

	return backup;
}

export async function importUserJson(
	userId: number,
	rawJson: string
): Promise<{ importedFeeds: number; importedEntries: number; importedLabels: number }> {
	const data = JSON.parse(rawJson) as Partial<KrssJsonBackup> & {
		items?: Array<{
			id?: string;
			title?: string;
			content?: { content?: string };
			summary?: { content?: string };
			canonical?: Array<{ href?: string }>;
			alternate?: Array<{ href?: string }>;
			author?: string;
			published?: number;
			origin?: { streamId?: string; title?: string; htmlUrl?: string };
			categories?: string[];
		}>;
	};

	const existingCats = await db.select().from(categories).where(eq(categories.userId, userId));
	const catMap = new Map(existingCats.map((c) => [c.name.toLowerCase(), c.id]));

	const ensureCat = async (name: string): Promise<number> => {
		const normalized = normalizeImportedCategoryName(name);
		const key = normalized.toLowerCase();
		const hit = catMap.get(key);
		if (hit) return hit;
		const [created] = await db
			.insert(categories)
			.values({ userId, name: normalized, kind: 'normal' })
			.onConflictDoNothing()
			.returning({ id: categories.id });
		const id = created?.id ?? (await ensureDefaultCategory(userId));
		catMap.set(key, id);
		return id;
	};

	const existingLabels = await db.select().from(labels).where(eq(labels.userId, userId));
	const labelMap = new Map(existingLabels.map((l) => [l.name.toLowerCase(), l.id]));
	let importedLabels = 0;

	const ensureLabel = async (name: string, color?: string | null): Promise<number> => {
		const key = name.trim().toLowerCase();
		const hit = labelMap.get(key);
		if (hit) return hit;
		const [created] = await db
			.insert(labels)
			.values({ userId, name: name.trim(), color: color ?? null })
			.onConflictDoNothing()
			.returning({ id: labels.id });
		if (created) {
			labelMap.set(key, created.id);
			importedLabels++;
			return created.id;
		}
		const [again] = await db
			.select()
			.from(labels)
			.where(and(eq(labels.userId, userId), eq(labels.name, name.trim())))
			.limit(1);
		labelMap.set(key, again.id);
		return again.id;
	};

	for (const c of data.categories ?? []) {
		await ensureCat(c.name);
	}
	for (const l of data.labels ?? []) {
		if (l.name) await ensureLabel(l.name, l.color);
	}

	const existingFeeds = await db.select().from(feeds).where(eq(feeds.userId, userId));
	const feedMap = new Map(existingFeeds.map((f) => [f.url, f.id]));
	let importedFeeds = 0;

	for (const f of data.feeds ?? []) {
		if (!f.url || feedMap.has(f.url)) continue;
		const catId = await ensureCat(f.categoryName);
		const [created] = await db
			.insert(feeds)
			.values({
				userId,
				categoryId: catId,
				url: f.url,
				name: f.name || f.url,
				kind: f.kind ?? 'rss',
				visibility: f.visibility ?? 'main_stream',
				website: f.website ?? '',
				description: f.description ?? '',
				ttlSeconds: f.ttlSeconds ?? 0,
				muted: f.muted ?? false,
				pathEntries: f.pathEntries ?? null
			})
			.onConflictDoNothing()
			.returning({ id: feeds.id });
		if (created) {
			feedMap.set(f.url, created.id);
			importedFeeds++;
		}
	}

	let importedEntries = 0;

	// Native krss JSON entries
	for (const e of data.entries ?? []) {
		const feedId = feedMap.get(e.feedUrl);
		if (!feedId) continue;
		const sanitized = sanitizeArticleHtml(e.contentHtml || '', e.link || e.feedUrl);
		const contentHash = createHash('sha256')
			.update(`${e.title}\0${sanitized.html}\0${e.link}`)
			.digest('hex')
			.slice(0, 32);

		const entryId = nextEntryId();
		const [inserted] = await db
			.insert(entries)
			.values({
				id: entryId,
				userId,
				feedId,
				guid: e.guid,
				title: e.title,
				authors: e.authors ?? [],
				contentHtml: sanitized.html,
				contentText: sanitized.text,
				summary: sanitized.summary,
				link: e.link ?? '',
				thumbnailUrl: sanitized.firstImageUrl,
				publishedAt: new Date(e.publishedAt || Date.now()),
				contentHash,
				isRead: Boolean(e.isRead),
				isFavorite: Boolean(e.isFavorite),
				articleTags: e.articleTags ?? []
			})
			.onConflictDoNothing()
			.returning({ id: entries.id });

		if (inserted) {
			importedEntries++;
			for (const lname of e.labelNames ?? []) {
				const lid = await ensureLabel(lname);
				await db.insert(entryLabels).values({ entryId: inserted.id, labelId: lid }).onConflictDoNothing();
			}
		}
	}

	// Google Reader JSON export compatibility (`items` array)
	for (const item of data.items ?? []) {
		const feedUrl = item.origin?.streamId?.replace(/^feed\//, '') || '';
		if (!feedUrl) continue;
		let feedId = feedMap.get(feedUrl);
		if (!feedId) {
			const catId = await ensureCat('Uncategorized');
			const [created] = await db
				.insert(feeds)
				.values({
					userId,
					categoryId: catId,
					url: feedUrl,
					name: item.origin?.title || feedUrl,
					website: item.origin?.htmlUrl || ''
				})
				.onConflictDoNothing()
				.returning({ id: feeds.id });
			if (created) {
				feedId = created.id;
				feedMap.set(feedUrl, feedId);
				importedFeeds++;
			}
		}
		if (!feedId) continue;

		const link = item.canonical?.[0]?.href ?? item.alternate?.[0]?.href ?? '';
		const rawHtml = item.content?.content ?? item.summary?.content ?? '';
		const sanitized = sanitizeArticleHtml(rawHtml, link || feedUrl);
		const guid = item.id || link || createHash('sha1').update(`${item.title}\0${link}`).digest('hex');
		const contentHash = createHash('sha256')
			.update(`${item.title ?? ''}\0${sanitized.html}\0${link}`)
			.digest('hex')
			.slice(0, 32);
		const cats = item.categories ?? [];
		const isRead = cats.some((c) => c.endsWith('/state/com.google/read'));
		const isFavorite = cats.some((c) => c.endsWith('/state/com.google/starred'));

		const [inserted] = await db
			.insert(entries)
			.values({
				id: nextEntryId(),
				userId,
				feedId,
				guid,
				title: item.title || link || 'Untitled',
				authors: item.author ? [item.author] : [],
				contentHtml: sanitized.html,
				contentText: sanitized.text,
				summary: sanitized.summary,
				link,
				thumbnailUrl: sanitized.firstImageUrl,
				publishedAt: item.published ? new Date(item.published * 1000) : new Date(),
				contentHash,
				isRead,
				isFavorite
			})
			.onConflictDoNothing()
			.returning({ id: entries.id });

		if (inserted) importedEntries++;
	}

	return { importedFeeds, importedEntries, importedLabels };
}
