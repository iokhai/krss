import { z } from 'zod';

export const SUPPORTED_LOCALES = ['en', 'zh-CN'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const USERNAME_REGEX = /^([0-9a-zA-Z_][0-9a-zA-Z_.@-]{1,38}|[0-9a-zA-Z])$/;

export const usernameSchema = z
	.string()
	.trim()
	.regex(USERNAME_REGEX, 'Invalid username format')
	.refine((value) => value !== '_', 'Reserved username');

export const passwordSchema = z.string().min(7, 'Password must be at least 7 characters').max(128);

export const apiPasswordSchema = z
	.string()
	.min(7, 'API password must be at least 7 characters')
	.max(128);

export interface SystemLimits {
	cookieDurationSeconds: number;
	cacheDurationSeconds: number;
	cacheDurationMinSeconds: number;
	cacheDurationMaxSeconds: number;
	retryAfterDefaultSeconds: number;
	retryAfterMaxSeconds: number;
	timeoutSeconds: number;
	parallelRefresh: number;
	maxFeeds: number;
	maxCategories: number;
	maxFaviconBytes: number;
	maxSearchLength: number;
	maxSearchParenthesesDepth: number;
}

export const DEFAULT_SYSTEM_LIMITS: SystemLimits = {
	cookieDurationSeconds: 7_776_000, // 90 days (FreshRSS default)
	cacheDurationSeconds: 800,
	cacheDurationMinSeconds: 60,
	cacheDurationMaxSeconds: 86_400,
	retryAfterDefaultSeconds: 1_500,
	retryAfterMaxSeconds: 172_800,
	timeoutSeconds: 20,
	parallelRefresh: 10,
	maxFeeds: 131_072,
	maxCategories: 16_384,
	maxFaviconBytes: 1_048_576,
	maxSearchLength: 16_384,
	maxSearchParenthesesDepth: 32
};

export interface SystemHttpOptions {
	proxyUrl: string;
	verifyTls: boolean;
	userAgent: string;
}

export const DEFAULT_SYSTEM_HTTP_OPTIONS: SystemHttpOptions = {
	proxyUrl: '',
	verifyTls: true,
	userAgent: 'krss/0.1 (+https://github.com/krss)'
};

export interface UserArchivingConfig {
	keepPeriod: string; // ISO-8601 duration, e.g. 'P3M'
	keepMax: number;
	keepMin: number;
	keepFavorites: boolean;
	keepLabels: boolean;
	keepUnreads: boolean;
}

export interface UserMarkWhenConfig {
	article: boolean;
	gone: boolean;
	maxNUnread: number | false;
	reception: boolean;
	sameTitleInFeed: boolean;
	scroll: boolean;
	focus: boolean;
	site: boolean;
}

export interface UserPreferences {
	theme: 'system' | 'light' | 'dark';
	contentWidth: 'thin' | 'medium' | 'large' | 'full';
	postsPerPage: number;
	ttlDefault: number;
	dynamicOpmlTtlDefault: number;
	sort: 'id' | 'date' | 'title' | 'link' | 'feed' | 'category' | 'length' | 'rand';
	sortOrder: 'DESC' | 'ASC';
	showUnreadCount: 'all' | 'important' | 'none';
	hideReadFeeds: boolean;
	showFavicons: boolean;
	showSummary: boolean;
	showThumbnails: boolean;
	markUpdatedArticleUnread: boolean;
	paneWidths: {
		sidebar: number;
		list: number;
	};
	archiving: UserArchivingConfig;
	markWhen: UserMarkWhenConfig;
	shortcuts: Record<string, string>;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
	theme: 'system',
	contentWidth: 'medium',
	postsPerPage: 50,
	ttlDefault: 3600,
	dynamicOpmlTtlDefault: 43_200,
	sort: 'id',
	sortOrder: 'DESC',
	showUnreadCount: 'all',
	hideReadFeeds: false,
	showFavicons: true,
	showSummary: true,
	showThumbnails: true,
	markUpdatedArticleUnread: false,
	paneWidths: {
		sidebar: 248,
		list: 340
	},
	archiving: {
		keepPeriod: 'P3M',
		keepMax: 200,
		keepMin: 50,
		keepFavorites: true,
		keepLabels: true,
		keepUnreads: false
	},
	markWhen: {
		article: true,
		gone: false,
		maxNUnread: false,
		reception: false,
		sameTitleInFeed: false,
		scroll: false,
		focus: false,
		site: true
	},
	shortcuts: {
		actualize: 'q',
		mark_read: 'r',
		mark_favorite: 'f',
		go_website: 'space',
		next_entry: 'j',
		next_unread_entry: 'h',
		prev_entry: 'k',
		skip_next_entry: 'n',
		skip_prev_entry: 'p',
		first_entry: 'home',
		last_entry: 'end',
		mylabels: 'l',
		auto_share: 's',
		focus_search: 'a',
		toggle_aside: 't',
		close_menus: 'escape'
	}
};
