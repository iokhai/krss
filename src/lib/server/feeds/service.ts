import { createHash } from 'node:crypto';
import { and, desc, eq, inArray, lt, ne, notInArray, sql } from 'drizzle-orm';
import pLimit from 'p-limit';
import { db } from '#lib/server/db';
import {
	categories,
	entries,
	entryLabels,
	feeds,
	shareTargets,
	users,
	type FeedRow,
	type UserRow
} from '#lib/server/db/schema';
import { publishUserEvent } from '#lib/server/events/bus';
import { logger } from '#lib/server/logger';
import {
	emitEntryCreatedHooks,
	emitFeedRefreshCompletedHooks,
	runAfterParseHooks,
	runBeforeFetchHooks,
	runBeforeIngestHooks
} from '#lib/server/plugins/manager';
import { evaluateFilterRules, loadRulesForFeed } from '#lib/server/rules/engine';
import { parseIsoDurationMs } from '#lib/server/search/boolean-search';
import { getSystemSettings } from '#lib/server/settings/system';
import type {
	FeedHttpConfig,
	FeedKind,
	FeedPolicyConfig,
	FeedVisibility,
	ScraperConfig
} from '#lib/shared/types';
import { decodeResponseBody } from './encoding';
import { fetchAndStoreSiteFavicon } from './favicon';
import { fetchUrlSafely } from './fetcher';
import { nextEntryId } from './id';
import { discoverFeedsFromHtml, extractFullText, parseFeedDocument, type DiscoveredFeed } from './parser';
import { sanitizeArticleHtml } from './sanitizer';

export async function ensureDefaultCategory(userId: number): Promise<number> {
	const existing = await db
		.select({ id: categories.id })
		.from(categories)
		.where(and(eq(categories.userId, userId), eq(categories.name, 'Uncategorized')))
		.limit(1);

	if (existing[0]) return existing[0].id;

	const [created] = await db
		.insert(categories)
		.values({
			userId,
			name: 'Uncategorized',
			kind: 'normal',
			position: 0
		})
		.onConflictDoNothing()
		.returning({ id: categories.id });

	if (created) return created.id;

	const [fallback] = await db
		.select({ id: categories.id })
		.from(categories)
		.where(eq(categories.userId, userId))
		.limit(1);

	return fallback.id;
}

export async function ensureDefaultShareTargets(userId: number): Promise<void> {
	const existing = await db
		.select({ id: shareTargets.id })
		.from(shareTargets)
		.where(eq(shareTargets.userId, userId))
		.limit(1);

	if (existing.length > 0) return;

	await db.insert(shareTargets).values([
		{ userId, type: 'clipboard', name: 'Copy link', position: 0 },
		{ userId, type: 'email', name: 'Email', position: 1 }
	]);
}

export interface RefreshFeedResult {
	feedId: number;
	userId?: number;
	feedName: string;
	status: 'ok' | 'not_modified' | 'rate_limited' | 'error';
	newEntries: number;
	updatedEntries: number;
	error?: string;
}

export interface ActiveRefreshStatus {
	running: boolean;
	total: number;
	completed: number;
	totalNewEntries: number;
	currentFeedName: string;
}

export interface StartRefreshResult extends ActiveRefreshStatus {
	started: boolean;
	alreadyRunning: boolean;
}

const activeRefreshByUser = new Map<number, ActiveRefreshStatus>();

export function getUserRefreshStatus(userId: number): ActiveRefreshStatus {
	const current = activeRefreshByUser.get(userId);
	if (!current) {
		return {
			running: false,
			total: 0,
			completed: 0,
			totalNewEntries: 0,
			currentFeedName: ''
		};
	}
	return { ...current };
}

export async function archiveFeedEntries(feed: FeedRow, user: UserRow): Promise<number> {
	const userArch = user.preferences.archiving;
	const feedArch = feed.policyConfig.archiving ?? {};
	const keepPeriod = feedArch.keepPeriod ?? userArch.keepPeriod;
	const keepMax = feedArch.keepMax ?? userArch.keepMax;
	const keepMin = feedArch.keepMin ?? userArch.keepMin;
	const keepFavorites = feedArch.keepFavorites ?? userArch.keepFavorites;
	const keepLabels = feedArch.keepLabels ?? userArch.keepLabels;
	const keepUnreads = feedArch.keepUnreads ?? userArch.keepUnreads;

	// Fetch candidate entry IDs ordered newest -> oldest
	const allRows = await db
		.select({
			id: entries.id,
			publishedAt: entries.publishedAt,
			isRead: entries.isRead,
			isFavorite: entries.isFavorite
		})
		.from(entries)
		.where(eq(entries.feedId, feed.id))
		.orderBy(desc(entries.id));

	if (allRows.length <= keepMin) return 0;

	const labeledRows = keepLabels
		? await db
				.select({ entryId: entryLabels.entryId })
				.from(entryLabels)
				.innerJoin(entries, eq(entries.id, entryLabels.entryId))
				.where(eq(entries.feedId, feed.id))
		: [];
	const labeledSet = new Set(labeledRows.map((r) => r.entryId));

	const periodMs = keepPeriod ? parseIsoDurationMs(keepPeriod) : null;
	const cutoffMs = periodMs ? Date.now() - periodMs : null;

	const toDelete: bigint[] = [];
	for (let i = 0; i < allRows.length; i++) {
		const row = allRows[i];
		if (i < keepMin) continue;
		if (keepFavorites && row.isFavorite) continue;
		if (keepLabels && labeledSet.has(row.id)) continue;
		if (keepUnreads && !row.isRead) continue;

		const exceedsMax = keepMax > 0 && i >= keepMax;
		const exceedsAge = cutoffMs !== null && row.publishedAt.getTime() < cutoffMs;
		if (exceedsMax || exceedsAge) {
			toDelete.push(row.id);
		}
	}

	if (toDelete.length === 0) return 0;

	for (let i = 0; i < toDelete.length; i += 500) {
		await db.delete(entries).where(inArray(entries.id, toDelete.slice(i, i + 500)));
	}
	return toDelete.length;
}

export async function purgeUserArchive(userId: number): Promise<number> {
	const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
	if (!user) return 0;

	const userFeeds = await db.select().from(feeds).where(eq(feeds.userId, userId));
	let totalDeleted = 0;
	for (const feed of userFeeds) {
		totalDeleted += await archiveFeedEntries(feed, user);
	}
	return totalDeleted;
}

export async function refreshFeed(
	feedId: number,
	options: { emitEntriesChanged?: boolean } = {}
): Promise<RefreshFeedResult> {
	const [feed] = await db.select().from(feeds).where(eq(feeds.id, feedId)).limit(1);
	if (!feed) {
		return { feedId, feedName: '', status: 'error', newEntries: 0, updatedEntries: 0, error: 'Feed not found' };
	}

	const [user] = await db.select().from(users).where(eq(users.id, feed.userId)).limit(1);
	if (!user || !user.enabled) {
		return {
			feedId,
			userId: feed.userId,
			feedName: feed.name,
			status: 'error',
			newEntries: 0,
			updatedEntries: 0,
			error: 'User disabled'
		};
	}

	const sys = await getSystemSettings();
	const effectiveTtl = feed.ttlSeconds > 0 ? feed.ttlSeconds : user.preferences.ttlDefault || 3600;
	const now = new Date();
	const feedInfo = {
		id: feed.id,
		userId: feed.userId,
		categoryId: feed.categoryId,
		name: feed.name,
		url: feed.url,
		website: feed.website,
		kind: feed.kind
	};

	try {
		const beforeFetch = await runBeforeFetchHooks(feed.userId, feedInfo, {
			url: feed.url,
			headers: { ...(feed.httpConfig.headers ?? {}) }
		});
		if (beforeFetch.skip) {
			return {
				feedId: feed.id,
				userId: feed.userId,
				feedName: feed.name,
				status: 'not_modified',
				newEntries: 0,
				updatedEntries: 0
			};
		}

		const fetchRes = await fetchUrlSafely({
			url: beforeFetch.url,
			etag: feed.etag,
			lastModified: feed.lastModifiedHeader,
			httpAuth: feed.httpAuth,
			httpConfig: { ...feed.httpConfig, headers: beforeFetch.headers },
			systemHttp: sys.httpOptions,
			limits: sys.limits,
			internalHostAllowlist: sys.internalHostAllowlist
		});

		if (fetchRes.status === 'rate_limited') {
			await db
				.update(feeds)
				.set({ nextFetchAt: fetchRes.retryUntil })
				.where(eq(feeds.id, feed.id));
			return {
				feedId: feed.id,
				userId: feed.userId,
				feedName: feed.name,
				status: 'rate_limited',
				newEntries: 0,
				updatedEntries: 0
			};
		}

		if (fetchRes.status === 'not_modified') {
			const nextTtl = Math.max(effectiveTtl, fetchRes.suggestedTtlSeconds ?? 0);
			await db
				.update(feeds)
				.set({
					etag: fetchRes.etag,
					lastModifiedHeader: fetchRes.lastModified,
					lastFetchedAt: now,
					nextFetchAt: new Date(now.getTime() + nextTtl * 1000),
					errorSince: null,
					consecutiveErrors: 0,
					lastError: null
				})
				.where(eq(feeds.id, feed.id));
			return {
				feedId: feed.id,
				userId: feed.userId,
				feedName: feed.name,
				status: 'not_modified',
				newEntries: 0,
				updatedEntries: 0
			};
		}

		const parsedRaw = parseFeedDocument(
			fetchRes.body,
			fetchRes.finalUrl,
			feed.kind,
			feed.scraperConfig,
			fetchRes.contentType
		);
		const parsed = await runAfterParseHooks(feed.userId, feedInfo, parsedRaw);

		// Load applicable filter rules (global + category + feed)
		const compiledRules = await loadRulesForFeed(feed.userId, feed.id, feed.categoryId);

		// Effective mark_when & content policies
		const markWhen = {
			...user.preferences.markWhen,
			...(feed.policyConfig.markWhen ?? {})
		};
		const markUpdatedUnread =
			feed.policyConfig.markUpdatedArticleUnread ?? user.preferences.markUpdatedArticleUnread;

		// Lookup existing GUIDs & hashes for this feed so we only run full-text fetch on genuinely new items
		const incomingGuids = parsed.items.map((i) => i.guid).slice(0, 400);
		const existingRows =
			incomingGuids.length > 0
				? await db
						.select({
							id: entries.id,
							guid: entries.guid,
							contentHash: entries.contentHash
						})
						.from(entries)
						.where(and(eq(entries.feedId, feed.id), inArray(entries.guid, incomingGuids)))
				: [];
		const existingByGuid = new Map(existingRows.map((r) => [r.guid, r]));

		// Optional same-title deduplication set
		let existingTitles = new Set<string>();
		if (markWhen.sameTitleInFeed) {
			const recentTitles = await db
				.select({ title: entries.title })
				.from(entries)
				.where(eq(entries.feedId, feed.id))
				.orderBy(desc(entries.id))
				.limit(500);
			existingTitles = new Set(recentTitles.map((r) => r.title.toLowerCase()));
		}

		const itemsToProcess = parsed.items.slice(0, 400);

		// Optional full-text CSS/XPath extraction for new articles when feed.pathEntries is set
		const fullTextByGuid = new Map<string, string>();
		if (feed.pathEntries?.trim()) {
			const selector = feed.pathEntries.trim();
			const limit = pLimit(4);
			await Promise.all(
				itemsToProcess
					.filter((item) => item.link && !existingByGuid.has(item.guid))
					.slice(0, 25)
					.map((item) =>
						limit(async () => {
							try {
								const pageRes = await fetchUrlSafely({
									url: item.link,
									httpAuth: feed.httpAuth,
									httpConfig: feed.httpConfig,
									systemHttp: sys.httpOptions,
									limits: sys.limits,
									internalHostAllowlist: sys.internalHostAllowlist
								});
								if (pageRes.status === 'ok') {
									const extracted = extractFullText(
										decodeResponseBody(pageRes.body, pageRes.contentType),
										selector
									);
									if (extracted) {
										fullTextByGuid.set(item.guid, extracted);
									}
								}
							} catch {
								// Keep original feed content if full-text extraction fails
							}
						})
					)
			);
		}

		let newCount = 0;
		let updatedCount = 0;
		const seenGuids: string[] = [];

		// Process oldest-first so monotonic entry IDs mirror publication order
		const chronological = [...itemsToProcess].reverse();

		for (const item of chronological) {
			seenGuids.push(item.guid);
			const rawContent = feed.policyConfig.clearContent
				? ''
				: (fullTextByGuid.get(item.guid) ?? item.contentHtml);
			const baseUrl = item.link || parsed.website || feed.website || feed.url;
			const sanitized = sanitizeArticleHtml(rawContent, baseUrl);
			const thumbnailUrl = item.thumbnailUrl ?? sanitized.firstImageUrl;
			const contentHash = createHash('sha256')
				.update(`${item.title}\0${sanitized.html}\0${item.link}`)
				.digest('hex')
				.slice(0, 32);

			const existing = existingByGuid.get(item.guid);
			if (existing) {
				if (existing.contentHash !== contentHash) {
					await db
						.update(entries)
						.set({
							title: item.title,
							authors: item.authors,
							contentHtml: sanitized.html,
							contentText: sanitized.text,
							summary: sanitized.summary,
							link: item.link,
							thumbnailUrl,
							articleTags: item.tags,
							enclosures: item.enclosures,
							contentHash,
							lastSeenAt: now,
							contentModifiedAt: now,
							...(markUpdatedUnread ? { isRead: false } : {})
						})
						.where(eq(entries.id, existing.id));
					updatedCount++;
				}
				continue;
			}

			// Evaluate filter rules on new article
			const ruleResult = evaluateFilterRules(compiledRules, {
				feedId: feed.id,
				categoryId: feed.categoryId,
				title: item.title,
				contentText: sanitized.text,
				link: item.link,
				authors: item.authors,
				articleTags: item.tags,
				publishedAt: item.publishedAt
			});

			let isRead = Boolean(markWhen.reception || ruleResult.markRead);
			if (markWhen.sameTitleInFeed && existingTitles.has(item.title.toLowerCase())) {
				isRead = true;
			}
			existingTitles.add(item.title.toLowerCase());

			// Run plugin beforeIngest hooks (may enrich full-text, alter flags, or drop item with null)
			const hooked = await runBeforeIngestHooks(feed.userId, feedInfo, {
				guid: item.guid,
				title: item.title,
				link: item.link,
				contentHtml: sanitized.html,
				contentText: sanitized.text,
				authors: item.authors,
				publishedAt: item.publishedAt,
				tags: item.tags,
				thumbnailUrl,
				enclosures: item.enclosures,
				isRead,
				isFavorite: ruleResult.markFavorite
			});
			if (hooked === null) {
				continue;
			}

			// Re-sanitize if a plugin replaced contentHtml (e.g. Readability full-text)
			const finalSanitized =
				hooked.contentHtml !== sanitized.html
					? sanitizeArticleHtml(hooked.contentHtml, hooked.link || baseUrl)
					: sanitized;
			const finalThumb = hooked.thumbnailUrl ?? finalSanitized.firstImageUrl;
			const finalHash =
				hooked.contentHtml !== sanitized.html || hooked.title !== item.title
					? createHash('sha256')
							.update(`${hooked.title}\0${finalSanitized.html}\0${hooked.link}`)
							.digest('hex')
							.slice(0, 32)
					: contentHash;

			const entryId = nextEntryId();
			const inserted = await db
				.insert(entries)
				.values({
					id: entryId,
					userId: feed.userId,
					feedId: feed.id,
					guid: hooked.guid,
					title: hooked.title,
					authors: hooked.authors,
					contentHtml: finalSanitized.html,
					contentText: finalSanitized.text,
					summary: finalSanitized.summary,
					link: hooked.link,
					thumbnailUrl: finalThumb,
					publishedAt: hooked.publishedAt,
					lastSeenAt: now,
					contentHash: finalHash,
					isRead: hooked.isRead,
					isFavorite: hooked.isFavorite,
					articleTags: hooked.tags,
					enclosures: hooked.enclosures
				})
				.onConflictDoNothing()
				.returning({ id: entries.id });

			if (inserted[0]) {
				newCount++;
				if (ruleResult.labelIds.length > 0) {
					await db
						.insert(entryLabels)
						.values(ruleResult.labelIds.map((labelId) => ({ labelId, entryId: inserted[0].id })))
						.onConflictDoNothing();
				}
				void emitEntryCreatedHooks(feed.userId, feedInfo, {
					id: inserted[0].id.toString(),
					feedId: feed.id,
					feedName: feed.name,
					guid: hooked.guid,
					title: hooked.title,
					link: hooked.link,
					contentHtml: finalSanitized.html,
					contentText: finalSanitized.text,
					summary: finalSanitized.summary,
					authors: hooked.authors,
					publishedAt: hooked.publishedAt.toISOString(),
					isRead: hooked.isRead,
					isFavorite: hooked.isFavorite,
					articleTags: hooked.tags
				});
			}
		}

		// Post-ingest mark_when: mark gone entries read
		if (markWhen.gone && seenGuids.length > 0) {
			await db
				.update(entries)
				.set({ isRead: true, userModifiedAt: now })
				.where(
					and(
						eq(entries.feedId, feed.id),
						eq(entries.isRead, false),
						notInArray(entries.guid, seenGuids)
					)
				);
		}

		// Post-ingest mark_when: max_n_unread
		if (typeof markWhen.maxNUnread === 'number' && markWhen.maxNUnread > 0) {
			const unreadIds = await db
				.select({ id: entries.id })
				.from(entries)
				.where(and(eq(entries.feedId, feed.id), eq(entries.isRead, false)))
				.orderBy(desc(entries.id));

			if (unreadIds.length > markWhen.maxNUnread) {
				const excessIds = unreadIds.slice(markWhen.maxNUnread).map((r) => r.id);
				await db
					.update(entries)
					.set({ isRead: true, userModifiedAt: now })
					.where(inArray(entries.id, excessIds));
			}
		}

		// Fetch favicon if feed has none yet
		let faviconHash = feed.faviconHash;
		if (!faviconHash && (parsed.website || feed.website || feed.url)) {
			faviconHash = await fetchAndStoreSiteFavicon(parsed.website || feed.website || feed.url, {
				systemHttp: sys.httpOptions,
				limits: sys.limits,
				internalHostAllowlist: sys.internalHostAllowlist
			});
		}

		const nextTtl = Math.max(effectiveTtl, fetchRes.suggestedTtlSeconds ?? 0);
		await db
			.update(feeds)
			.set({
				website: feed.website || parsed.website,
				description: feed.description || parsed.description,
				faviconHash,
				etag: fetchRes.etag,
				lastModifiedHeader: fetchRes.lastModified,
				lastFetchedAt: now,
				nextFetchAt: new Date(now.getTime() + nextTtl * 1000),
				errorSince: null,
				consecutiveErrors: 0,
				lastError: null
			})
			.where(eq(feeds.id, feed.id));

		await archiveFeedEntries(feed, user);

		if (options.emitEntriesChanged !== false && newCount > 0) {
			publishUserEvent(feed.userId, { type: 'entries_changed', newEntries: newCount });
		}

		void emitFeedRefreshCompletedHooks(feed.userId, feedInfo, {
			status: 'ok',
			newEntries: newCount,
			updatedEntries: updatedCount
		});

		return {
			feedId: feed.id,
			userId: feed.userId,
			feedName: feed.name,
			status: 'ok',
			newEntries: newCount,
			updatedEntries: updatedCount
		};
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		const consecutive = feed.consecutiveErrors + 1;
		const isPermanentError =
			/^HTTP (401|403|404|410)\b|ENOTFOUND|Unrecognized feed format|certificate has expired/i.test(
				message
			);
		const maxBackoffSeconds = isPermanentError
			? 7 * 86_400
			: consecutive >= 14
				? 3 * 86_400
				: 86_400;
		const backoffSeconds = Math.min(
			effectiveTtl * Math.pow(2, Math.min(consecutive - 1, 8)),
			maxBackoffSeconds
		);

		await db
			.update(feeds)
			.set({
				errorSince: feed.errorSince ?? now,
				consecutiveErrors: consecutive,
				lastError: message.slice(0, 500),
				nextFetchAt: new Date(now.getTime() + backoffSeconds * 1000)
			})
			.where(eq(feeds.id, feed.id));

		if (consecutive <= 3 || consecutive % 5 === 0) {
			logger.warn(
				{ feedId: feed.id, url: feed.url, consecutiveErrors: consecutive, backoffSeconds, err: message },
				'Feed refresh failed'
			);
		} else {
			logger.debug(
				{ feedId: feed.id, url: feed.url, consecutiveErrors: consecutive, backoffSeconds, err: message },
				'Feed refresh failed'
			);
		}

		return {
			feedId: feed.id,
			userId: feed.userId,
			feedName: feed.name,
			status: 'error',
			newEntries: 0,
			updatedEntries: 0,
			error: message
		};
	}
}

async function resolveTargetFeedIds(
	userId: number,
	options: { categoryId?: number; feedId?: number } = {}
): Promise<number[]> {
	const conditions = [eq(feeds.userId, userId), eq(feeds.muted, false)];
	if (options.feedId) conditions.push(eq(feeds.id, options.feedId));
	if (options.categoryId) conditions.push(eq(feeds.categoryId, options.categoryId));

	const targetFeeds = await db
		.select({ id: feeds.id })
		.from(feeds)
		.where(and(...conditions));
	return targetFeeds.map((f) => f.id);
}

async function runUserFeedRefreshBatch(
	userId: number,
	targetFeedIds: number[],
	options: { feedId?: number } = {}
): Promise<RefreshFeedResult[]> {
	const total = targetFeedIds.length;
	const state: ActiveRefreshStatus = {
		running: true,
		total,
		completed: 0,
		totalNewEntries: 0,
		currentFeedName: ''
	};
	activeRefreshByUser.set(userId, state);

	publishUserEvent(userId, {
		type: 'refresh_start',
		feedId: options.feedId,
		total
	});

	try {
		const sys = await getSystemSettings();
		const limit = pLimit(Math.max(1, sys.limits.parallelRefresh));

		const results = await Promise.all(
			targetFeedIds.map((feedId) =>
				limit(async () => {
					const res = await refreshFeed(feedId, { emitEntriesChanged: false });
					state.completed += 1;
					state.totalNewEntries += res.newEntries;
					state.currentFeedName = res.feedName;
					publishUserEvent(userId, {
						type: 'refresh_progress',
						feedId: res.feedId,
						feedName: res.feedName,
						newEntries: res.newEntries,
						completed: state.completed,
						total,
						error: res.error
					});
					return res;
				})
			)
		);

		return results;
	} finally {
		const totalNewEntries = state.totalNewEntries;
		activeRefreshByUser.delete(userId);
		publishUserEvent(userId, { type: 'refresh_done', totalNewEntries });
		if (totalNewEntries > 0) {
			publishUserEvent(userId, { type: 'entries_changed', newEntries: totalNewEntries });
		}
	}
}

export async function refreshUserFeeds(
	userId: number,
	options: { categoryId?: number; feedId?: number } = {}
): Promise<RefreshFeedResult[]> {
	const targetFeedIds = await resolveTargetFeedIds(userId, options);
	return runUserFeedRefreshBatch(userId, targetFeedIds, { feedId: options.feedId });
}

export async function startUserFeedRefresh(
	userId: number,
	options: { categoryId?: number; feedId?: number } = {}
): Promise<StartRefreshResult> {
	const existing = activeRefreshByUser.get(userId);
	if (existing?.running) {
		return {
			...existing,
			started: false,
			alreadyRunning: true
		};
	}

	const targetFeedIds = await resolveTargetFeedIds(userId, options);
	if (targetFeedIds.length === 0) {
		return {
			running: false,
			total: 0,
			completed: 0,
			totalNewEntries: 0,
			currentFeedName: '',
			started: false,
			alreadyRunning: false
		};
	}

	// Re-check after async query to avoid racing concurrent triggers
	const raced = activeRefreshByUser.get(userId);
	if (raced?.running) {
		return {
			...raced,
			started: false,
			alreadyRunning: true
		};
	}

	// Mark active immediately before detaching background work
	const initial: ActiveRefreshStatus = {
		running: true,
		total: targetFeedIds.length,
		completed: 0,
		totalNewEntries: 0,
		currentFeedName: ''
	};
	activeRefreshByUser.set(userId, initial);

	void runUserFeedRefreshBatch(userId, targetFeedIds, { feedId: options.feedId }).catch((err) => {
		logger.error({ userId, err }, 'Background feed refresh batch failed');
	});

	return {
		...initial,
		started: true,
		alreadyRunning: false
	};
}

export interface SubscribeFeedInput {
	url: string;
	categoryId?: number | null;
	name?: string;
	kind?: FeedKind;
	visibility?: FeedVisibility;
	ttlSeconds?: number;
	pathEntries?: string | null;
	httpAuth?: string | null;
	scraperConfig?: ScraperConfig;
	httpConfig?: FeedHttpConfig;
	policyConfig?: FeedPolicyConfig;
}

export async function discoverFeedCandidates(rawUrl: string): Promise<DiscoveredFeed[]> {
	const sys = await getSystemSettings();
	const res = await fetchUrlSafely({
		url: rawUrl,
		systemHttp: sys.httpOptions,
		limits: sys.limits,
		internalHostAllowlist: sys.internalHostAllowlist
	});
	if (res.status !== 'ok') return [];
	const text = decodeResponseBody(res.body, res.contentType);

	// First see if the URL itself parses as a feed
	try {
		const parsed = parseFeedDocument(res.body, res.finalUrl, 'rss', {}, res.contentType);
		return [{ url: res.finalUrl, title: parsed.title, kind: 'rss' }];
	} catch {
		// Otherwise inspect HTML <link rel="alternate">
		return discoverFeedsFromHtml(text, res.finalUrl);
	}
}

export async function subscribeToFeed(
	userId: number,
	input: SubscribeFeedInput
): Promise<{ feed: FeedRow; refresh: RefreshFeedResult }> {
	const sys = await getSystemSettings();
	const kind = input.kind ?? 'rss';
	let targetUrl = input.url.trim();
	let resolvedTitle = input.name?.trim() || '';
	let website = '';
	let description = '';
	let resolvedKind: FeedKind = kind;

	// Probe URL (auto-discover if standard RSS/HTML page)
	const probe = await fetchUrlSafely({
		url: targetUrl,
		httpAuth: input.httpAuth,
		httpConfig: input.httpConfig,
		systemHttp: sys.httpOptions,
		limits: sys.limits,
		internalHostAllowlist: sys.internalHostAllowlist
	});

	if (probe.status === 'ok') {
		targetUrl = probe.finalUrl;
		if (kind === 'rss') {
			try {
				const parsed = parseFeedDocument(probe.body, probe.finalUrl, 'rss', {}, probe.contentType);
				if (!resolvedTitle) resolvedTitle = parsed.title;
				website = parsed.website;
				description = parsed.description;
			} catch {
				const discovered = discoverFeedsFromHtml(
					decodeResponseBody(probe.body, probe.contentType),
					probe.finalUrl
				);
				if (discovered.length === 0) {
					throw new Error('URL is not a valid feed and no alternate feed links were found');
				}
				targetUrl = discovered[0].url;
				resolvedKind = discovered[0].kind;
				if (!resolvedTitle) resolvedTitle = discovered[0].title;
			}
		} else {
			const parsed = parseFeedDocument(
				probe.body,
				probe.finalUrl,
				kind,
				input.scraperConfig,
				probe.contentType
			);
			if (!resolvedTitle) resolvedTitle = parsed.title;
			website = parsed.website;
			description = parsed.description;
		}
	}

	const categoryId = input.categoryId ?? (await ensureDefaultCategory(userId));

	const existing = await db
		.select()
		.from(feeds)
		.where(and(eq(feeds.userId, userId), eq(feeds.url, targetUrl)))
		.limit(1);

	if (existing[0]) {
		throw new Error('Already subscribed to this feed');
	}

	const [created] = await db
		.insert(feeds)
		.values({
			userId,
			categoryId,
			url: targetUrl,
			kind: resolvedKind,
			visibility: input.visibility ?? 'main_stream',
			name: resolvedTitle || targetUrl,
			website,
			description,
			ttlSeconds: input.ttlSeconds ?? 0,
			pathEntries: input.pathEntries?.trim() || null,
			httpAuth: input.httpAuth?.trim() || null,
			scraperConfig: input.scraperConfig ?? {},
			httpConfig: input.httpConfig ?? {},
			policyConfig: input.policyConfig ?? {},
			nextFetchAt: new Date()
		})
		.returning();

	const refresh = await refreshFeed(created.id);
	const [freshFeed] = await db.select().from(feeds).where(eq(feeds.id, created.id)).limit(1);

	return { feed: freshFeed ?? created, refresh };
}

export async function claimDueFeeds(batchSize: number): Promise<number[]> {
	const rows = await db.execute<{ id: number }>(sql`
		WITH due AS (
			SELECT f.id
			FROM feeds f
			INNER JOIN users u ON u.id = f.user_id
			WHERE NOT f.muted
			  AND u.enabled = true
			  AND f.next_fetch_at <= now()
			ORDER BY f.next_fetch_at ASC
			LIMIT ${batchSize}
			FOR UPDATE OF f SKIP LOCKED
		)
		UPDATE feeds
		SET next_fetch_at = now() + interval '10 minutes'
		FROM due
		WHERE feeds.id = due.id
		RETURNING feeds.id
	`);

	return [...rows].map((r) => Number(r.id));
}

export async function updateFeed(
	userId: number,
	feedId: number,
	patch: Partial<{
		name: string;
		url: string;
		categoryId: number | null;
		kind: FeedKind;
		visibility: FeedVisibility;
		ttlSeconds: number;
		muted: boolean;
		pathEntries: string | null;
		httpAuth: string | null;
		scraperConfig: ScraperConfig;
		httpConfig: FeedHttpConfig;
		policyConfig: FeedPolicyConfig;
		customFaviconHash: string | null;
	}>
): Promise<FeedRow | null> {
	const [updated] = await db
		.update(feeds)
		.set(patch)
		.where(and(eq(feeds.id, feedId), eq(feeds.userId, userId)))
		.returning();
	return updated ?? null;
}

export async function deleteFeed(userId: number, feedId: number): Promise<boolean> {
	const deleted = await db
		.delete(feeds)
		.where(and(eq(feeds.id, feedId), eq(feeds.userId, userId)))
		.returning({ id: feeds.id });
	return deleted.length > 0;
}

export async function deleteCategory(userId: number, categoryId: number): Promise<boolean> {
	const fallbackId = await ensureDefaultCategory(userId);
	if (fallbackId === categoryId) {
		return false;
	}
	await db
		.update(feeds)
		.set({ categoryId: fallbackId })
		.where(and(eq(feeds.userId, userId), eq(feeds.categoryId, categoryId)));

	const deleted = await db
		.delete(categories)
		.where(and(eq(categories.id, categoryId), eq(categories.userId, userId), ne(categories.id, fallbackId)))
		.returning({ id: categories.id });
	return deleted.length > 0;
}
