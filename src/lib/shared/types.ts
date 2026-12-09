export const FEED_KINDS = [
	'rss',
	'rss_forced',
	'html_xpath',
	'xml_xpath',
	'json_xpath',
	'json_feed',
	'json_dotnotation',
	'html_xpath_json_dotnotation'
] as const;
export type FeedKind = (typeof FEED_KINDS)[number];

export const FEED_VISIBILITIES = [
	'important',
	'main_stream',
	'category',
	'feed',
	'hidden'
] as const;
export type FeedVisibility = (typeof FEED_VISIBILITIES)[number];

export const CATEGORY_KINDS = ['normal', 'dynamic_opml'] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

export const RULE_SCOPES = ['global', 'category', 'feed'] as const;
export type RuleScope = (typeof RULE_SCOPES)[number];

export const FEED_VISIBILITY_PRIORITY: Record<FeedVisibility, number> = {
	important: 20,
	main_stream: 10,
	category: 0,
	feed: -5,
	hidden: -10
};

export function priorityToVisibility(priority: number): FeedVisibility {
	if (priority >= 20) return 'important';
	if (priority >= 10) return 'main_stream';
	if (priority >= 0) return 'category';
	if (priority >= -5) return 'feed';
	return 'hidden';
}

export const FEED_KIND_CODE: Record<FeedKind, number> = {
	rss: 0,
	rss_forced: 2,
	html_xpath: 10,
	xml_xpath: 15,
	json_xpath: 20,
	json_feed: 25,
	json_dotnotation: 30,
	html_xpath_json_dotnotation: 35
};

export function codeToFeedKind(code: number): FeedKind {
	for (const [kind, num] of Object.entries(FEED_KIND_CODE)) {
		if (num === code) return kind as FeedKind;
	}
	return 'rss';
}

export interface ScraperConfig {
	/** XPath / dot-notation path to feed title */
	feedTitle?: string;
	/** XPath / dot-notation path to list of items */
	item?: string;
	/** XPath / dot-notation path to item title */
	itemTitle?: string;
	/** XPath / dot-notation path to item content */
	itemContent?: string;
	/** XPath / dot-notation path to item URL */
	itemUri?: string;
	/** XPath / dot-notation path to item author */
	itemAuthor?: string;
	/** XPath / dot-notation path to item date */
	itemTimestamp?: string;
	/** XPath / dot-notation path to item unique ID */
	itemUid?: string;
	/** XPath / dot-notation path to item thumbnail */
	itemThumbnail?: string;
	/** XPath / dot-notation path to item categories/tags */
	itemCategories?: string;
	/** XPath to extract embedded JSON string inside HTML (for html_xpath_json_dotnotation) */
	jsonFromHtmlXpath?: string;
	/** Optional CSS selector / XPath for article full-text extraction (in addition to feed.pathEntries) */
	pathEntriesFilter?: string;
}

export interface FeedHttpConfig {
	proxyUrl?: string;
	userAgent?: string;
	headers?: Record<string, string>;
	verifyTls?: boolean;
	timeoutSeconds?: number;
	method?: 'GET' | 'POST';
	postBody?: string;
}

export interface FeedPolicyConfig {
	markUpdatedArticleUnread?: boolean;
	clearContent?: boolean;
	markWhen?: Partial<{
		gone: boolean;
		maxNUnread: number | false;
		reception: boolean;
		sameTitleInFeed: boolean;
	}>;
	archiving?: Partial<{
		keepPeriod: string;
		keepMax: number;
		keepMin: number;
		keepFavorites: boolean;
		keepLabels: boolean;
		keepUnreads: boolean;
	}>;
}

export interface CategoryConfig {
	archiving?: FeedPolicyConfig['archiving'];
}

export interface EntryEnclosure {
	url: string;
	type?: string;
	length?: number;
	title?: string;
}

export interface FilterRuleActions {
	markRead?: boolean;
	markFavorite?: boolean;
	labelIds?: number[];
}
