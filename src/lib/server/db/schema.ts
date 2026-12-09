import { sql, type SQL } from 'drizzle-orm';
import {
	bigint,
	boolean,
	check,
	customType,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	primaryKey,
	smallint,
	text,
	timestamp,
	uniqueIndex
} from 'drizzle-orm/pg-core';
import {
	DEFAULT_SYSTEM_HTTP_OPTIONS,
	DEFAULT_SYSTEM_LIMITS,
	DEFAULT_USER_PREFERENCES,
	SUPPORTED_LOCALES,
	type SystemHttpOptions,
	type SystemLimits,
	type UserPreferences
} from '../../shared/config';
import {
	CATEGORY_KINDS,
	FEED_KINDS,
	FEED_VISIBILITIES,
	RULE_SCOPES,
	type CategoryConfig,
	type EntryEnclosure,
	type FeedHttpConfig,
	type FeedPolicyConfig,
	type FilterRuleActions,
	type ScraperConfig
} from '../../shared/types';

const citext = customType<{ data: string; driverData: string }>({
	dataType() {
		return 'citext';
	}
});

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
	dataType() {
		return 'bytea';
	}
});

const tsvector = customType<{ data: string; driverData: string }>({
	dataType() {
		return 'tsvector';
	}
});

export const userLanguageEnum = pgEnum('user_language', SUPPORTED_LOCALES);
export const feedKindEnum = pgEnum('feed_kind', FEED_KINDS);
export const feedVisibilityEnum = pgEnum('feed_visibility', FEED_VISIBILITIES);
export const categoryKindEnum = pgEnum('category_kind', CATEGORY_KINDS);
export const ruleScopeEnum = pgEnum('rule_scope', RULE_SCOPES);
export const pluginScopeEnum = pgEnum('plugin_scope', ['system', 'user']);

export const systemSettings = pgTable(
	'system_settings',
	{
		id: smallint('id').primaryKey().default(1),
		title: text('title').notNull().default('krss'),
		baseUrl: text('base_url').notNull().default(''),
		defaultLanguage: userLanguageEnum('default_language').notNull().default('en'),
		apiEnabled: boolean('api_enabled').notNull().default(true),
		maxRegistrations: integer('max_registrations').notNull().default(1),
		pubsubhubbubEnabled: boolean('pubsubhubbub_enabled').notNull().default(false),
		limits: jsonb('limits').$type<SystemLimits>().notNull().default(DEFAULT_SYSTEM_LIMITS),
		httpOptions: jsonb('http_options')
			.$type<SystemHttpOptions>()
			.notNull()
			.default(DEFAULT_SYSTEM_HTTP_OPTIONS),
		internalHostAllowlist: text('internal_host_allowlist')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [check('system_settings_singleton', sql`${table.id} = 1`)]
);

export const users = pgTable(
	'users',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		username: citext('username').notNull().unique(),
		email: text('email'),
		passwordHash: text('password_hash').notNull(),
		apiPasswordHash: text('api_password_hash'),
		feverKey: text('fever_key'),
		isAdmin: boolean('is_admin').notNull().default(false),
		enabled: boolean('enabled').notNull().default(true),
		language: userLanguageEnum('language').notNull().default('en'),
		timezone: text('timezone').notNull().default('UTC'),
		preferences: jsonb('preferences')
			.$type<UserPreferences>()
			.notNull()
			.default(DEFAULT_USER_PREFERENCES),
		lastActiveAt: timestamp('last_active_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		uniqueIndex('users_fever_key_unique')
			.on(table.feverKey)
			.where(sql`${table.feverKey} IS NOT NULL`)
	]
);

export const sessions = pgTable(
	'sessions',
	{
		tokenHash: text('token_hash').primaryKey(),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		index('sessions_user_id_idx').on(table.userId),
		index('sessions_expires_at_idx').on(table.expiresAt)
	]
);

export const favicons = pgTable('favicons', {
	hash: text('hash').primaryKey(),
	mimeType: text('mime_type').notNull(),
	data: bytea('data').notNull(),
	sourceUrl: text('source_url'),
	etag: text('etag'),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const categories = pgTable(
	'categories',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		kind: categoryKindEnum('kind').notNull().default('normal'),
		opmlUrl: text('opml_url'),
		lastFetchedAt: timestamp('last_fetched_at', { withTimezone: true }),
		errorSince: timestamp('error_since', { withTimezone: true }),
		lastError: text('last_error'),
		config: jsonb('config').$type<CategoryConfig>().notNull().default({}),
		position: integer('position').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		uniqueIndex('categories_user_name_unique').on(table.userId, table.name),
		index('categories_user_id_idx').on(table.userId)
	]
);

export const feeds = pgTable(
	'feeds',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
		url: text('url').notNull(),
		kind: feedKindEnum('kind').notNull().default('rss'),
		visibility: feedVisibilityEnum('visibility').notNull().default('main_stream'),
		name: text('name').notNull(),
		website: text('website').notNull().default(''),
		description: text('description').notNull().default(''),
		faviconHash: text('favicon_hash').references(() => favicons.hash, { onDelete: 'set null' }),
		customFaviconHash: text('custom_favicon_hash').references(() => favicons.hash, {
			onDelete: 'set null'
		}),
		ttlSeconds: integer('ttl_seconds').notNull().default(0),
		muted: boolean('muted').notNull().default(false),
		pathEntries: text('path_entries'),
		httpAuth: text('http_auth'),
		scraperConfig: jsonb('scraper_config').$type<ScraperConfig>().notNull().default({}),
		httpConfig: jsonb('http_config').$type<FeedHttpConfig>().notNull().default({}),
		policyConfig: jsonb('policy_config').$type<FeedPolicyConfig>().notNull().default({}),
		etag: text('etag'),
		lastModifiedHeader: text('last_modified_header'),
		lastFetchedAt: timestamp('last_fetched_at', { withTimezone: true }),
		nextFetchAt: timestamp('next_fetch_at', { withTimezone: true }).notNull().defaultNow(),
		errorSince: timestamp('error_since', { withTimezone: true }),
		consecutiveErrors: integer('consecutive_errors').notNull().default(0),
		lastError: text('last_error'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		uniqueIndex('feeds_user_url_unique').on(table.userId, table.url),
		index('feeds_user_category_idx').on(table.userId, table.categoryId),
		index('feeds_user_visibility_idx').on(table.userId, table.visibility),
		index('feeds_due_fetch_idx')
			.on(table.nextFetchAt)
			.where(sql`NOT ${table.muted}`)
	]
);

export const entries = pgTable(
	'entries',
	{
		id: bigint('id', { mode: 'bigint' }).primaryKey(),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		feedId: integer('feed_id')
			.notNull()
			.references(() => feeds.id, { onDelete: 'cascade' }),
		guid: text('guid').notNull(),
		title: text('title').notNull(),
		authors: text('authors')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		contentHtml: text('content_html').notNull().default(''),
		contentText: text('content_text').notNull().default(''),
		summary: text('summary').notNull().default(''),
		link: text('link').notNull().default(''),
		thumbnailUrl: text('thumbnail_url'),
		publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
		lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
		contentModifiedAt: timestamp('content_modified_at', { withTimezone: true }),
		userModifiedAt: timestamp('user_modified_at', { withTimezone: true }),
		contentHash: text('content_hash').notNull(),
		isRead: boolean('is_read').notNull().default(false),
		isFavorite: boolean('is_favorite').notNull().default(false),
		articleTags: text('article_tags')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		enclosures: jsonb('enclosures').$type<EntryEnclosure[]>().notNull().default([]),
		searchVector: tsvector('search_vector').generatedAlwaysAs(
			(): SQL =>
				sql`setweight(to_tsvector('simple', coalesce(${entries.title}, '')), 'A') || setweight(to_tsvector('simple', coalesce(${entries.contentText}, '')), 'C')`
		),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		uniqueIndex('entries_feed_guid_unique').on(table.feedId, table.guid),
		index('entries_user_id_desc_idx').on(table.userId, sql`${table.id} DESC`),
		index('entries_user_feed_id_desc_idx').on(table.userId, table.feedId, sql`${table.id} DESC`),
		index('entries_user_unread_idx')
			.on(table.userId, sql`${table.id} DESC`)
			.where(sql`NOT ${table.isRead}`),
		index('entries_user_feed_unread_idx')
			.on(table.userId, table.feedId, sql`${table.id} DESC`)
			.where(sql`NOT ${table.isRead}`),
		index('entries_user_favorite_idx')
			.on(table.userId, sql`${table.id} DESC`)
			.where(sql`${table.isFavorite}`),
		index('entries_user_published_idx').on(table.userId, sql`${table.publishedAt} DESC`),
		index('entries_user_modified_idx').on(table.userId, table.userModifiedAt),
		index('entries_search_vector_gin').using('gin', table.searchVector),
		index('entries_article_tags_gin').using('gin', table.articleTags),
		index('entries_title_trgm_gin').using('gin', sql`${table.title} gin_trgm_ops`),
		index('entries_content_text_trgm_gin').using('gin', sql`${table.contentText} gin_trgm_ops`)
	]
);

export const labels = pgTable(
	'labels',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: citext('name').notNull(),
		color: text('color'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [uniqueIndex('labels_user_name_unique').on(table.userId, table.name)]
);

export const entryLabels = pgTable(
	'entry_labels',
	{
		labelId: integer('label_id')
			.notNull()
			.references(() => labels.id, { onDelete: 'cascade' }),
		entryId: bigint('entry_id', { mode: 'bigint' })
			.notNull()
			.references(() => entries.id, { onDelete: 'cascade' })
	},
	(table) => [
		primaryKey({ columns: [table.labelId, table.entryId] }),
		index('entry_labels_entry_id_idx').on(table.entryId)
	]
);

export const filterRules = pgTable(
	'filter_rules',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		scope: ruleScopeEnum('scope').notNull().default('global'),
		categoryId: integer('category_id').references(() => categories.id, { onDelete: 'cascade' }),
		feedId: integer('feed_id').references(() => feeds.id, { onDelete: 'cascade' }),
		searchQuery: text('search_query').notNull(),
		actions: jsonb('actions').$type<FilterRuleActions>().notNull().default({}),
		position: integer('position').notNull().default(0),
		enabled: boolean('enabled').notNull().default(true),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [index('filter_rules_user_scope_idx').on(table.userId, table.scope)]
);

export const savedQueries = pgTable(
	'saved_queries',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		imageUrl: text('image_url').notNull().default(''),
		scope: text('scope').notNull().default('a'),
		searchQuery: text('search_query').notNull().default(''),
		stateFilter: text('state_filter').notNull().default('all'),
		sortBy: text('sort_by').notNull().default('id'),
		sortOrder: text('sort_order').notNull().default('DESC'),
		shareToken: text('share_token').unique(),
		shareRss: boolean('share_rss').notNull().default(false),
		shareOpml: boolean('share_opml').notNull().default(false),
		includeUserLabels: boolean('include_user_labels').notNull().default(false),
		excludeArticleTags: boolean('exclude_article_tags').notNull().default(false),
		userLabelPrefix: text('user_label_prefix').notNull().default(''),
		position: integer('position').notNull().default(0),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [index('saved_queries_user_id_idx').on(table.userId)]
);

export const shareTargets = pgTable(
	'share_targets',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		type: text('type').notNull(),
		name: text('name').notNull(),
		customUrl: text('custom_url'),
		position: integer('position').notNull().default(0)
	},
	(table) => [index('share_targets_user_id_idx').on(table.userId)]
);

export const hostRateLimits = pgTable('host_rate_limits', {
	rateKey: text('rate_key').primaryKey(),
	retryUntil: timestamp('retry_until', { withTimezone: true }).notNull()
});

export const websubSubscriptions = pgTable(
	'websub_subscriptions',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		feedId: integer('feed_id')
			.notNull()
			.unique()
			.references(() => feeds.id, { onDelete: 'cascade' }),
		hubUrl: text('hub_url').notNull(),
		topicUrl: text('topic_url').notNull(),
		secret: text('secret').notNull(),
		leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
		verifiedAt: timestamp('verified_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [index('websub_topic_idx').on(table.topicUrl)]
);

export const pluginStates = pgTable(
	'plugin_states',
	{
		id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
		pluginId: text('plugin_id').notNull(),
		scope: pluginScopeEnum('scope').notNull(),
		userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
		enabled: boolean('enabled').notNull().default(false),
		config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		uniqueIndex('plugin_states_system_unique')
			.on(table.pluginId)
			.where(sql`${table.scope} = 'system'`),
		uniqueIndex('plugin_states_user_unique')
			.on(table.pluginId, table.userId)
			.where(sql`${table.scope} = 'user'`),
		index('plugin_states_user_idx').on(table.userId)
	]
);

export const pluginKv = pgTable(
	'plugin_kv',
	{
		pluginId: text('plugin_id').notNull(),
		userId: integer('user_id').notNull().default(0),
		key: text('key').notNull(),
		value: jsonb('value').notNull(),
		expiresAt: timestamp('expires_at', { withTimezone: true }),
		updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [
		primaryKey({ columns: [table.pluginId, table.userId, table.key] }),
		index('plugin_kv_expires_idx')
			.on(table.expiresAt)
			.where(sql`${table.expiresAt} IS NOT NULL`)
	]
);

export const passkeys = pgTable(
	'passkeys',
	{
		id: text('id').primaryKey(),
		userId: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		publicKey: bytea('public_key').notNull(),
		counter: bigint('counter', { mode: 'number' }).notNull().default(0),
		deviceType: text('device_type').notNull().default('singleDevice'),
		backedUp: boolean('backed_up').notNull().default(false),
		transports: text('transports')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => [index('passkeys_user_idx').on(table.userId)]
);

export const passkeyChallenges = pgTable(
	'passkey_challenges',
	{
		id: text('id').primaryKey(),
		challenge: text('challenge').notNull(),
		type: text('type').notNull(),
		userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull()
	},
	(table) => [index('passkey_challenges_expires_idx').on(table.expiresAt)]
);

export type SystemSettingsRow = typeof systemSettings.$inferSelect;
export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type FaviconRow = typeof favicons.$inferSelect;
export type CategoryRow = typeof categories.$inferSelect;
export type FeedRow = typeof feeds.$inferSelect;
export type EntryRow = typeof entries.$inferSelect;
export type LabelRow = typeof labels.$inferSelect;
export type FilterRuleRow = typeof filterRules.$inferSelect;
export type SavedQueryRow = typeof savedQueries.$inferSelect;
export type ShareTargetRow = typeof shareTargets.$inferSelect;
export type WebsubSubscriptionRow = typeof websubSubscriptions.$inferSelect;
export type PluginStateRow = typeof pluginStates.$inferSelect;
export type PluginKvRow = typeof pluginKv.$inferSelect;
export type PasskeyRow = typeof passkeys.$inferSelect;
