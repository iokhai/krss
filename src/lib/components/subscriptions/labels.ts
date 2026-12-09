import type { TranslationDictionary } from '#lib/i18n/en';
import type { FeedKind, FeedVisibility } from '#lib/shared/types';

export function formatCategoryName(name: string, t: TranslationDictionary): string {
	return name === 'Uncategorized' ? t.subscriptions.uncategorized : name;
}

export function getFeedKindLabel(kind: FeedKind, t: TranslationDictionary): string {
	switch (kind) {
		case 'rss':
			return t.subscriptions.kindRss;
		case 'rss_forced':
			return t.subscriptions.kindRssForced;
		case 'json_feed':
			return t.subscriptions.kindJsonFeed;
		case 'html_xpath':
			return t.subscriptions.kindHtmlXpath;
		case 'xml_xpath':
			return t.subscriptions.kindXmlXpath;
		case 'json_xpath':
			return t.subscriptions.kindJsonXpath;
		case 'json_dotnotation':
			return t.subscriptions.kindJsonDot;
		case 'html_xpath_json_dotnotation':
			return t.subscriptions.kindHtmlJson;
	}
}

export function getFeedVisibilityLabel(vis: FeedVisibility, t: TranslationDictionary): string {
	switch (vis) {
		case 'important':
			return t.subscriptions.visImportant;
		case 'main_stream':
			return t.subscriptions.visMain;
		case 'category':
			return t.subscriptions.visCategory;
		case 'feed':
			return t.subscriptions.visFeed;
		case 'hidden':
			return t.subscriptions.visHidden;
	}
}
