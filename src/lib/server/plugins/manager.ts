import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Cron } from 'croner';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { entries, feeds, pluginKv, pluginStates } from '#lib/server/db/schema';
import { publishUserEvent } from '#lib/server/events/bus';
import { decodeResponseBody } from '#lib/server/feeds/encoding';
import { fetchUrlSafely } from '#lib/server/feeds/fetcher';
import type { ParsedFeed } from '#lib/server/feeds/parser';
import { sanitizeArticleHtml } from '#lib/server/feeds/sanitizer';
import { logger } from '#lib/server/logger';
import { getSystemSettings } from '#lib/server/settings/system';
import type {
	ActiveEntryAction,
	PluginConfigField,
	PluginEntryActionResult,
	PluginManifest,
	PluginScope,
	PluginSummary
} from '#lib/shared/plugins';
import type {
	KrssPlugin,
	PluginContext,
	PluginEntryCandidate,
	PluginEntryRecord,
	PluginFeedInfo,
	PluginFetchOptions,
	PluginFetchResponse,
	PluginKvStore
} from './types';

const HOOK_TIMEOUT_MS = 12_000;

interface LoadedPlugin {
	manifest: PluginManifest;
	plugin: KrssPlugin;
}

declare global {
	var __krssLoadedPlugins: Map<string, LoadedPlugin> | undefined;
	var __krssPluginsLoadPromise: Promise<Map<string, LoadedPlugin>> | undefined;
	var __krssPluginJobs: Cron[] | undefined;
}

function getPluginsDir(): string {
	return path.resolve(process.env.KRSS_PLUGINS_DIR || path.join(process.cwd(), 'plugins'));
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`Plugin timeout (${ms}ms): ${label}`)), ms);
		promise.then(
			(val) => {
				clearTimeout(timer);
				resolve(val);
			},
			(err) => {
				clearTimeout(timer);
				reject(err);
			}
		);
	});
}

function buildDefaultConfig(fields: PluginConfigField[] = []): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const field of fields) {
		if (field.default !== undefined) {
			out[field.key] = field.default;
		} else if (field.type === 'boolean') {
			out[field.key] = false;
		} else if (field.type === 'number') {
			out[field.key] = 0;
		} else {
			out[field.key] = '';
		}
	}
	return out;
}

function sanitizeConfigForSave(
	fields: PluginConfigField[] = [],
	incoming: Record<string, unknown>,
	existing: Record<string, unknown>
): Record<string, unknown> {
	const result: Record<string, unknown> = { ...buildDefaultConfig(fields) };

	for (const field of fields) {
		const raw = incoming[field.key];
		if (field.type === 'secret') {
			// Empty string keeps existing secret; explicit "__CLEAR__" clears it
			if (raw === '__CLEAR__') {
				result[field.key] = '';
			} else if (typeof raw === 'string' && raw.trim() !== '') {
				result[field.key] = raw.trim();
			} else if (typeof existing[field.key] === 'string') {
				result[field.key] = existing[field.key];
			} else {
				result[field.key] = '';
			}
			continue;
		}

		if (raw === undefined) {
			if (existing[field.key] !== undefined) result[field.key] = existing[field.key];
			continue;
		}

		if (field.type === 'boolean') {
			result[field.key] = Boolean(raw);
		} else if (field.type === 'number') {
			const num = Number(raw);
			if (Number.isFinite(num)) {
				let clamped = num;
				if (field.min !== undefined) clamped = Math.max(field.min, clamped);
				if (field.max !== undefined) clamped = Math.min(field.max, clamped);
				result[field.key] = clamped;
			}
		} else if (field.type === 'select') {
			const str = String(raw);
			const allowed = (field.options ?? []).map((o) => o.value);
			if (allowed.length === 0 || allowed.includes(str)) {
				result[field.key] = str;
			}
		} else {
			result[field.key] = String(raw);
		}
	}

	return result;
}

function maskConfigForClient(
	fields: PluginConfigField[] = [],
	stored: Record<string, unknown>
): { config: Record<string, string | number | boolean>; configuredSecrets: string[] } {
	const merged = { ...buildDefaultConfig(fields), ...stored };
	const config: Record<string, string | number | boolean> = {};
	const configuredSecrets: string[] = [];

	for (const field of fields) {
		const val = merged[field.key];
		if (field.type === 'secret') {
			if (typeof val === 'string' && val.length > 0) {
				configuredSecrets.push(field.key);
			}
			continue;
		}
		if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
			config[field.key] = val;
		}
	}

	return { config, configuredSecrets };
}

function createKvStore(pluginId: string, userId: number | null): PluginKvStore {
	const ownerId = userId ?? 0;
	return {
		async get<T = unknown>(key: string): Promise<T | null> {
			const rows = await db
				.select()
				.from(pluginKv)
				.where(
					and(
						eq(pluginKv.pluginId, pluginId),
						eq(pluginKv.userId, ownerId),
						eq(pluginKv.key, key)
					)
				)
				.limit(1);
			const row = rows[0];
			if (!row) return null;
			if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
				await db
					.delete(pluginKv)
					.where(
						and(
							eq(pluginKv.pluginId, pluginId),
							eq(pluginKv.userId, ownerId),
							eq(pluginKv.key, key)
						)
					);
				return null;
			}
			return row.value as T;
		},

		async set(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
			const expiresAt = ttlSeconds && ttlSeconds > 0 ? new Date(Date.now() + ttlSeconds * 1000) : null;
			await db
				.insert(pluginKv)
				.values({
					pluginId,
					userId: ownerId,
					key,
					value,
					expiresAt,
					updatedAt: new Date()
				})
				.onConflictDoUpdate({
					target: [pluginKv.pluginId, pluginKv.userId, pluginKv.key],
					set: { value, expiresAt, updatedAt: new Date() }
				});
		},

		async delete(key: string): Promise<void> {
			await db
				.delete(pluginKv)
				.where(
					and(
						eq(pluginKv.pluginId, pluginId),
						eq(pluginKv.userId, ownerId),
						eq(pluginKv.key, key)
					)
				);
		}
	};
}

function createPluginContext(
	pluginId: string,
	userId: number | null,
	config: Record<string, unknown>
): PluginContext {
	const pluginLogger = logger.child({ pluginId, userId });

	return {
		pluginId,
		userId,
		config,
		kv: createKvStore(pluginId, userId),
		logger: pluginLogger,

		async fetch(url: string, options: PluginFetchOptions = {}): Promise<PluginFetchResponse> {
			const sys = await getSystemSettings();
			const method = options.method === 'POST' ? 'POST' : 'GET';
			const res = await fetchUrlSafely({
				url,
				systemHttp: sys.httpOptions,
				limits: {
					...sys.limits,
					timeoutSeconds: options.timeoutSeconds ?? Math.min(sys.limits.timeoutSeconds, 12)
				},
				internalHostAllowlist: sys.internalHostAllowlist,
				httpConfig: {
					method,
					headers: options.headers,
					postBody: options.body
				}
			});
			if (res.status !== 'ok') {
				throw new Error(`Fetch returned ${res.status}`);
			}
			return {
				status: res.httpStatus,
				finalUrl: res.finalUrl,
				contentType: res.contentType,
				body: res.body,
				text: () => decodeResponseBody(res.body, res.contentType),
				json: <T = unknown>() => JSON.parse(decodeResponseBody(res.body, res.contentType)) as T
			};
		},

		entries: {
			async updateContent(entryId: string, rawHtml: string) {
				if (userId === null || !/^\d+$/.test(entryId)) return null;
				const id = BigInt(entryId);
				const [existing] = await db
					.select({ id: entries.id, link: entries.link })
					.from(entries)
					.where(and(eq(entries.id, id), eq(entries.userId, userId)))
					.limit(1);
				if (!existing) return null;

				const sanitized = sanitizeArticleHtml(rawHtml, existing.link || 'https://example.com');
				await db
					.update(entries)
					.set({
						contentHtml: sanitized.html,
						contentText: sanitized.text,
						summary: sanitized.summary,
						...(sanitized.firstImageUrl ? { thumbnailUrl: sanitized.firstImageUrl } : {}),
						contentModifiedAt: new Date()
					})
					.where(eq(entries.id, id));

				publishUserEvent(userId, { type: 'entries_changed' });
				return {
					html: sanitized.html,
					text: sanitized.text,
					summary: sanitized.summary
				};
			},

			async markRead(entryIds: string[], isRead: boolean) {
				if (userId === null || entryIds.length === 0) return 0;
				const bigIds = entryIds.filter((s) => /^\d+$/.test(s)).map((s) => BigInt(s));
				if (bigIds.length === 0) return 0;
				const updated = await db
					.update(entries)
					.set({ isRead, userModifiedAt: new Date() })
					.where(and(eq(entries.userId, userId), inArray(entries.id, bigIds)))
					.returning({ id: entries.id });
				if (updated.length > 0) publishUserEvent(userId, { type: 'entries_changed' });
				return updated.length;
			},

			async markFavorite(entryIds: string[], isFavorite: boolean) {
				if (userId === null || entryIds.length === 0) return 0;
				const bigIds = entryIds.filter((s) => /^\d+$/.test(s)).map((s) => BigInt(s));
				if (bigIds.length === 0) return 0;
				const updated = await db
					.update(entries)
					.set({ isFavorite, userModifiedAt: new Date() })
					.where(and(eq(entries.userId, userId), inArray(entries.id, bigIds)))
					.returning({ id: entries.id });
				if (updated.length > 0) publishUserEvent(userId, { type: 'entries_changed' });
				return updated.length;
			}
		}
	};
}

export async function loadPlugins(): Promise<Map<string, LoadedPlugin>> {
	if (globalThis.__krssLoadedPlugins) {
		return globalThis.__krssLoadedPlugins;
	}
	if (globalThis.__krssPluginsLoadPromise) {
		return globalThis.__krssPluginsLoadPromise;
	}

	globalThis.__krssPluginsLoadPromise = (async () => {
		const loaded = new Map<string, LoadedPlugin>();
		const dir = getPluginsDir();

		let dirents: Array<{ name: string; isDirectory(): boolean }> = [];
		try {
			dirents = await readdir(dir, { withFileTypes: true });
		} catch {
			globalThis.__krssLoadedPlugins = loaded;
			return loaded;
		}

		for (const ent of dirents) {
			if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
			const pluginDir = path.join(dir, ent.name);
			const manifestPath = path.join(pluginDir, 'manifest.json');

			try {
				const raw = await readFile(manifestPath, 'utf8');
				const manifest = JSON.parse(raw) as PluginManifest;
				if (!manifest.id || !manifest.entry || !manifest.scope) {
					logger.warn({ pluginDir }, 'Skipping plugin with incomplete manifest.json');
					continue;
				}
				const entryAbs = path.resolve(pluginDir, manifest.entry);
				if (!entryAbs.startsWith(pluginDir)) {
					logger.warn({ pluginDir }, 'Skipping plugin with out-of-directory entry path');
					continue;
				}
				const mod = (await import(pathToFileURL(entryAbs).href)) as { default?: KrssPlugin };
				const plugin = mod.default;
				if (!plugin || typeof plugin !== 'object' || plugin.id !== manifest.id) {
					logger.warn({ pluginDir }, 'Skipping plugin whose default export id mismatches manifest');
					continue;
				}

				loaded.set(manifest.id, { manifest, plugin });
				logger.info({ pluginId: manifest.id, version: manifest.version, scope: manifest.scope }, 'Loaded plugin');
			} catch (err) {
				logger.error({ pluginDir, err }, 'Failed to load plugin');
			}
		}

		globalThis.__krssLoadedPlugins = loaded;

		// Register system-level plugin jobs
		if (process.env.KRSS_DISABLE_SCHEDULER !== 'true') {
			const jobs: Cron[] = [];
			for (const { plugin } of loaded.values()) {
				for (const job of plugin.jobs ?? []) {
					const cronJob = new Cron(job.cron, async () => {
						const state = await getPluginStateRow(plugin.id, 'system', null);
						if (!state?.enabled) return;
						const config = { ...buildDefaultConfig(plugin.configFields), ...state.config };
						const ctx = createPluginContext(plugin.id, null, config);
						try {
							await withTimeout(job.run(ctx), 30_000, `${plugin.id}:${job.name}`);
						} catch (err) {
							ctx.logger.error({ err, job: job.name }, 'Plugin job failed');
						}
					});
					jobs.push(cronJob);
				}
			}
			globalThis.__krssPluginJobs = jobs;
			process.once('sveltekit:shutdown', () => {
				for (const j of globalThis.__krssPluginJobs ?? []) j.stop();
			});
		}

		return loaded;
	})();

	return globalThis.__krssPluginsLoadPromise;
}

async function getPluginStateRow(pluginId: string, scope: PluginScope, userId: number | null) {
	const cond =
		scope === 'system'
			? and(eq(pluginStates.pluginId, pluginId), eq(pluginStates.scope, 'system'))
			: and(
					eq(pluginStates.pluginId, pluginId),
					eq(pluginStates.scope, 'user'),
					eq(pluginStates.userId, userId!)
				);
	const rows = await db.select().from(pluginStates).where(cond).limit(1);
	return rows[0] ?? null;
}

async function getActivePluginsForUser(
	userId: number
): Promise<Array<{ plugin: KrssPlugin; ctx: PluginContext }>> {
	const loaded = await loadPlugins();
	if (loaded.size === 0) return [];

	const rows = await db
		.select()
		.from(pluginStates)
		.where(
			and(
				eq(pluginStates.enabled, true),
				sql`(${pluginStates.scope} = 'system' OR (${pluginStates.scope} = 'user' AND ${pluginStates.userId} = ${userId}))`
			)
		);

	const active: Array<{ plugin: KrssPlugin; ctx: PluginContext }> = [];
	for (const row of rows) {
		const entry = loaded.get(row.pluginId);
		if (!entry) continue;
		if (entry.plugin.scope !== row.scope) continue;
		const config = { ...buildDefaultConfig(entry.plugin.configFields), ...row.config };
		const ctx = createPluginContext(
			entry.plugin.id,
			row.scope === 'user' ? userId : null,
			config
		);
		active.push({ plugin: entry.plugin, ctx });
	}
	return active;
}

export async function listPluginsByScope(
	scope: PluginScope,
	userId: number | null
): Promise<PluginSummary[]> {
	const loaded = await loadPlugins();
	const stateRows =
		scope === 'system'
			? await db.select().from(pluginStates).where(eq(pluginStates.scope, 'system'))
			: await db
					.select()
					.from(pluginStates)
					.where(and(eq(pluginStates.scope, 'user'), eq(pluginStates.userId, userId!)));

	const stateMap = new Map(stateRows.map((r) => [r.pluginId, r]));
	const summaries: PluginSummary[] = [];

	for (const { manifest, plugin } of loaded.values()) {
		if (plugin.scope !== scope) continue;
		const row = stateMap.get(plugin.id);
		const { config, configuredSecrets } = maskConfigForClient(
			plugin.configFields,
			row?.config ?? {}
		);

		summaries.push({
			id: plugin.id,
			name: plugin.name || manifest.name,
			version: plugin.version || manifest.version,
			description: plugin.description ?? manifest.description ?? '',
			author: plugin.author ?? manifest.author ?? '',
			scope: plugin.scope,
			enabled: row?.enabled ?? false,
			configFields: plugin.configFields ?? [],
			config,
			configuredSecrets,
			entryActions: (plugin.entryActions ?? []).map((a) => ({
				id: a.id,
				label: a.label,
				icon: a.icon
			}))
		});
	}

	return summaries;
}

export async function savePluginState(
	pluginId: string,
	scope: PluginScope,
	userId: number | null,
	input: { enabled?: boolean; config?: Record<string, unknown> }
): Promise<PluginSummary | null> {
	const loaded = await loadPlugins();
	const entry = loaded.get(pluginId);
	if (!entry || entry.plugin.scope !== scope) return null;

	const existing = await getPluginStateRow(pluginId, scope, userId);
	const nextEnabled = input.enabled ?? existing?.enabled ?? false;
	const nextConfig = input.config
		? sanitizeConfigForSave(entry.plugin.configFields, input.config, existing?.config ?? {})
		: (existing?.config ?? buildDefaultConfig(entry.plugin.configFields));

	if (existing) {
		await db
			.update(pluginStates)
			.set({ enabled: nextEnabled, config: nextConfig, updatedAt: new Date() })
			.where(eq(pluginStates.id, existing.id));
	} else {
		await db.insert(pluginStates).values({
			pluginId,
			scope,
			userId: scope === 'user' ? userId : null,
			enabled: nextEnabled,
			config: nextConfig
		});
	}

	const list = await listPluginsByScope(scope, userId);
	return list.find((p) => p.id === pluginId) ?? null;
}

export async function listActiveEntryActionsForUser(userId: number): Promise<ActiveEntryAction[]> {
	const active = await getActivePluginsForUser(userId);
	const actions: ActiveEntryAction[] = [];
	for (const { plugin } of active) {
		for (const action of plugin.entryActions ?? []) {
			actions.push({
				pluginId: plugin.id,
				pluginName: plugin.name,
				actionId: action.id,
				label: action.label,
				icon: action.icon ?? 'zap'
			});
		}
	}
	return actions;
}

export async function executePluginEntryAction(
	userId: number,
	pluginId: string,
	actionId: string,
	entryIdStr: string
): Promise<PluginEntryActionResult> {
	const active = await getActivePluginsForUser(userId);
	const match = active.find((a) => a.plugin.id === pluginId);
	if (!match) {
		throw new Error('Plugin is not enabled');
	}
	const action = (match.plugin.entryActions ?? []).find((a) => a.id === actionId);
	if (!action) {
		throw new Error('Action not found');
	}
	if (!/^\d+$/.test(entryIdStr)) {
		throw new Error('Invalid entry ID');
	}

	const rows = await db
		.select({ entry: entries, feedName: feeds.name })
		.from(entries)
		.innerJoin(feeds, eq(entries.feedId, feeds.id))
		.where(and(eq(entries.id, BigInt(entryIdStr)), eq(entries.userId, userId)))
		.limit(1);

	const row = rows[0];
	if (!row) {
		throw new Error('Entry not found');
	}

	const record: PluginEntryRecord = {
		id: row.entry.id.toString(),
		feedId: row.entry.feedId,
		feedName: row.feedName,
		guid: row.entry.guid,
		title: row.entry.title,
		link: row.entry.link,
		contentHtml: row.entry.contentHtml,
		contentText: row.entry.contentText,
		summary: row.entry.summary,
		authors: row.entry.authors,
		publishedAt: row.entry.publishedAt.toISOString(),
		isRead: row.entry.isRead,
		isFavorite: row.entry.isFavorite,
		articleTags: row.entry.articleTags
	};

	return withTimeout(
		action.run(record, match.ctx),
		20_000,
		`${pluginId}:action:${actionId}`
	);
}

export async function dispatchPluginRoute(
	pluginId: string,
	subPath: string,
	request: Request,
	url: URL,
	userId: number | null
): Promise<Response> {
	const loaded = await loadPlugins();
	const entry = loaded.get(pluginId);
	if (!entry) return new Response('Plugin not found', { status: 404 });

	const state = await getPluginStateRow(
		pluginId,
		entry.plugin.scope,
		entry.plugin.scope === 'user' ? userId : null
	);
	if (!state?.enabled) return new Response('Plugin disabled', { status: 404 });

	const cleanSub = subPath.replace(/^\/+|\/+$/g, '');
	const handler = entry.plugin.routes?.[cleanSub] ?? entry.plugin.routes?.['*'];
	if (!handler) return new Response('Route not found', { status: 404 });

	const config = { ...buildDefaultConfig(entry.plugin.configFields), ...state.config };
	const ctx = createPluginContext(pluginId, userId, config);

	try {
		return await withTimeout(
			handler({ ...ctx, request, url, subPath: cleanSub }),
			20_000,
			`${pluginId}:route:${cleanSub}`
		);
	} catch (err) {
		ctx.logger.error({ err, subPath: cleanSub }, 'Plugin route error');
		return new Response('Plugin error', { status: 500 });
	}
}

// --- Pipeline & Event Hook Runners ---

export async function runBeforeFetchHooks(
	userId: number,
	feed: PluginFeedInfo,
	req: { url: string; headers: Record<string, string> }
): Promise<{ url: string; headers: Record<string, string>; skip?: boolean }> {
	const active = await getActivePluginsForUser(userId);
	let current = { url: req.url, headers: { ...req.headers }, skip: false };

	for (const { plugin, ctx } of active) {
		const fn = plugin.hooks?.beforeFetch;
		if (!fn) continue;
		try {
			const res = await withTimeout(fn(feed, current, ctx), HOOK_TIMEOUT_MS, `${plugin.id}:beforeFetch`);
			if (res) {
				if (res.skip) return { ...current, skip: true };
				if (res.url) current.url = res.url;
				if (res.headers) current.headers = { ...current.headers, ...res.headers };
			}
		} catch (err) {
			ctx.logger.warn({ err, feedId: feed.id }, 'beforeFetch hook failed');
		}
	}
	return current;
}

export async function runAfterParseHooks(
	userId: number,
	feed: PluginFeedInfo,
	parsed: ParsedFeed
): Promise<ParsedFeed> {
	const active = await getActivePluginsForUser(userId);
	let current = parsed;

	for (const { plugin, ctx } of active) {
		const fn = plugin.hooks?.afterParse;
		if (!fn) continue;
		try {
			const res = await withTimeout(fn(feed, current, ctx), HOOK_TIMEOUT_MS, `${plugin.id}:afterParse`);
			if (res) current = res;
		} catch (err) {
			ctx.logger.warn({ err, feedId: feed.id }, 'afterParse hook failed');
		}
	}
	return current;
}

export async function runBeforeIngestHooks(
	userId: number,
	feed: PluginFeedInfo,
	candidate: PluginEntryCandidate
): Promise<PluginEntryCandidate | null> {
	const active = await getActivePluginsForUser(userId);
	let current: PluginEntryCandidate = candidate;

	for (const { plugin, ctx } of active) {
		const fn = plugin.hooks?.beforeIngest;
		if (!fn) continue;
		try {
			const res = await withTimeout(fn(current, feed, ctx), HOOK_TIMEOUT_MS, `${plugin.id}:beforeIngest`);
			if (res === null) return null;
			if (res) current = res;
		} catch (err) {
			ctx.logger.warn({ err, feedId: feed.id, guid: candidate.guid }, 'beforeIngest hook failed');
		}
	}
	return current;
}

export async function emitEntryCreatedHooks(
	userId: number,
	feed: PluginFeedInfo,
	entry: PluginEntryRecord
): Promise<void> {
	const active = await getActivePluginsForUser(userId);
	for (const { plugin, ctx } of active) {
		const fn = plugin.hooks?.entryCreated;
		if (!fn) continue;
		void withTimeout(fn(entry, feed, ctx), HOOK_TIMEOUT_MS, `${plugin.id}:entryCreated`).catch(
			(err) => ctx.logger.warn({ err, entryId: entry.id }, 'entryCreated hook failed')
		);
	}
}

export async function emitEntriesReadChangedHooks(
	userId: number,
	entryIds: string[],
	isRead: boolean
): Promise<void> {
	const active = await getActivePluginsForUser(userId);
	for (const { plugin, ctx } of active) {
		const fn = plugin.hooks?.entriesReadChanged;
		if (!fn) continue;
		void withTimeout(
			fn(entryIds, isRead, ctx),
			HOOK_TIMEOUT_MS,
			`${plugin.id}:entriesReadChanged`
		).catch((err) => ctx.logger.warn({ err }, 'entriesReadChanged hook failed'));
	}
}

export async function emitEntriesFavoriteChangedHooks(
	userId: number,
	entryIds: string[],
	isFavorite: boolean
): Promise<void> {
	const active = await getActivePluginsForUser(userId);
	for (const { plugin, ctx } of active) {
		const fn = plugin.hooks?.entriesFavoriteChanged;
		if (!fn) continue;
		void withTimeout(
			fn(entryIds, isFavorite, ctx),
			HOOK_TIMEOUT_MS,
			`${plugin.id}:entriesFavoriteChanged`
		).catch((err) => ctx.logger.warn({ err }, 'entriesFavoriteChanged hook failed'));
	}
}

export async function emitFeedRefreshCompletedHooks(
	userId: number,
	feed: PluginFeedInfo,
	result: { status: string; newEntries: number; updatedEntries: number; error?: string }
): Promise<void> {
	const active = await getActivePluginsForUser(userId);
	for (const { plugin, ctx } of active) {
		const fn = plugin.hooks?.feedRefreshCompleted;
		if (!fn) continue;
		void withTimeout(
			fn(feed, result, ctx),
			HOOK_TIMEOUT_MS,
			`${plugin.id}:feedRefreshCompleted`
		).catch((err) => ctx.logger.warn({ err, feedId: feed.id }, 'feedRefreshCompleted hook failed'));
	}
}

export async function cleanupExpiredPluginKv(): Promise<void> {
	await db.delete(pluginKv).where(lt(pluginKv.expiresAt, new Date()));
}
