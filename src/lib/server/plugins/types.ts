import type { Logger } from 'pino';
import type { ParsedFeed } from '#lib/server/feeds/parser';
import type {
	PluginConfigField,
	PluginEntryActionDescriptor,
	PluginEntryActionResult,
	PluginScope
} from '#lib/shared/plugins';
import type { EntryEnclosure } from '#lib/shared/types';

export interface PluginKvStore {
	get<T = unknown>(key: string): Promise<T | null>;
	set(key: string, value: unknown, ttlSeconds?: number): Promise<void>;
	delete(key: string): Promise<void>;
}

export interface PluginFetchOptions {
	method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
	headers?: Record<string, string>;
	body?: string;
	timeoutSeconds?: number;
}

export interface PluginFetchResponse {
	status: number;
	finalUrl: string;
	contentType: string;
	body: Buffer;
	text(): string;
	json<T = unknown>(): T;
}

export interface PluginFeedInfo {
	id: number;
	userId: number;
	categoryId: number | null;
	name: string;
	url: string;
	website: string;
	kind: string;
}

export interface PluginEntryCandidate {
	guid: string;
	title: string;
	link: string;
	contentHtml: string;
	contentText: string;
	authors: string[];
	publishedAt: Date;
	tags: string[];
	thumbnailUrl: string | null;
	enclosures: EntryEnclosure[];
	isRead: boolean;
	isFavorite: boolean;
}

export interface PluginEntryRecord {
	id: string;
	feedId: number;
	feedName: string;
	guid: string;
	title: string;
	link: string;
	contentHtml: string;
	contentText: string;
	summary: string;
	authors: string[];
	publishedAt: string;
	isRead: boolean;
	isFavorite: boolean;
	articleTags: string[];
}

export interface PluginContext {
	pluginId: string;
	userId: number | null;
	config: Record<string, unknown>;
	kv: PluginKvStore;
	logger: Logger;
	fetch(url: string, options?: PluginFetchOptions): Promise<PluginFetchResponse>;
	entries: {
		updateContent(entryId: string, rawHtml: string): Promise<{ html: string; text: string; summary: string } | null>;
		markRead(entryIds: string[], isRead: boolean): Promise<number>;
		markFavorite(entryIds: string[], isFavorite: boolean): Promise<number>;
	};
}

export interface PluginEntryActionHandler {
	id: string;
	label: PluginEntryActionDescriptor['label'];
	icon?: PluginEntryActionDescriptor['icon'];
	run(entry: PluginEntryRecord, ctx: PluginContext): Promise<PluginEntryActionResult>;
}

export interface PluginRouteContext extends PluginContext {
	request: Request;
	url: URL;
	subPath: string;
}

export interface PluginJobDefinition {
	name: string;
	cron: string;
	run(ctx: PluginContext): Promise<void>;
}

export interface KrssPlugin {
	id: string;
	name: string;
	version: string;
	description?: string;
	author?: string;
	scope: PluginScope;
	configFields?: PluginConfigField[];
	hooks?: {
		beforeFetch?: (
			feed: PluginFeedInfo,
			req: { url: string; headers: Record<string, string> },
			ctx: PluginContext
		) => Promise<{ url?: string; headers?: Record<string, string>; skip?: boolean } | void>;
		afterParse?: (
			feed: PluginFeedInfo,
			parsed: ParsedFeed,
			ctx: PluginContext
		) => Promise<ParsedFeed | void>;
		beforeIngest?: (
			entry: PluginEntryCandidate,
			feed: PluginFeedInfo,
			ctx: PluginContext
		) => Promise<PluginEntryCandidate | null | void>;
		beforeRender?: (
			entry: PluginEntryRecord,
			ctx: PluginContext
		) => Promise<{ contentHtml?: string } | void>;
		entryCreated?: (
			entry: PluginEntryRecord,
			feed: PluginFeedInfo,
			ctx: PluginContext
		) => Promise<void>;
		entriesReadChanged?: (
			entryIds: string[],
			isRead: boolean,
			ctx: PluginContext
		) => Promise<void>;
		entriesFavoriteChanged?: (
			entryIds: string[],
			isFavorite: boolean,
			ctx: PluginContext
		) => Promise<void>;
		feedRefreshCompleted?: (
			feed: PluginFeedInfo,
			result: { status: string; newEntries: number; updatedEntries: number; error?: string },
			ctx: PluginContext
		) => Promise<void>;
	};
	entryActions?: PluginEntryActionHandler[];
	routes?: Record<string, (ctx: PluginRouteContext) => Promise<Response>>;
	jobs?: PluginJobDefinition[];
}

export function definePlugin(plugin: KrssPlugin): KrssPlugin {
	return plugin;
}
