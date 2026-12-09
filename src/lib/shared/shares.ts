export interface SharePreset {
	type: string;
	label: string;
	urlTemplate: string;
	needsCustomUrl: boolean;
	isClipboard?: boolean;
}

export const SHARE_PRESETS: SharePreset[] = [
	{
		type: 'clipboard',
		label: 'Copy link',
		urlTemplate: '~LINK~',
		needsCustomUrl: false,
		isClipboard: true
	},
	{
		type: 'email',
		label: 'Email',
		urlTemplate: 'mailto:?subject=~TITLE~&body=~LINK~',
		needsCustomUrl: false
	},
	{
		type: 'bluesky',
		label: 'Bluesky',
		urlTemplate: 'https://bsky.app/intent/compose?text=~TITLE~%20~LINK~',
		needsCustomUrl: false
	},
	{
		type: 'mastodon',
		label: 'Mastodon',
		urlTemplate: '~URL~/share?text=~TITLE~%20~LINK~',
		needsCustomUrl: true
	},
	{
		type: 'twitter',
		label: 'X / Twitter',
		urlTemplate: 'https://x.com/intent/tweet?text=~TITLE~&url=~LINK~',
		needsCustomUrl: false
	},
	{
		type: 'reddit',
		label: 'Reddit',
		urlTemplate: 'https://www.reddit.com/submit?url=~LINK~&title=~TITLE~',
		needsCustomUrl: false
	},
	{
		type: 'hackernews',
		label: 'Hacker News',
		urlTemplate: 'https://news.ycombinator.com/submitlink?u=~LINK~&t=~TITLE~',
		needsCustomUrl: false
	},
	{
		type: 'telegram',
		label: 'Telegram',
		urlTemplate: 'https://t.me/share/url?url=~LINK~&text=~TITLE~',
		needsCustomUrl: false
	},
	{
		type: 'wallabag',
		label: 'Wallabag',
		urlTemplate: '~URL~/bookmarklet?url=~LINK~',
		needsCustomUrl: true
	},
	{
		type: 'raindrop',
		label: 'Raindrop.io',
		urlTemplate: 'https://app.raindrop.io/add?link=~LINK~&title=~TITLE~',
		needsCustomUrl: false
	},
	{
		type: 'archiveORG',
		label: 'Wayback Machine',
		urlTemplate: 'https://web.archive.org/save/~LINK~',
		needsCustomUrl: false
	},
	{
		type: 'archivePH',
		label: 'archive.today',
		urlTemplate: 'https://archive.ph/submit/?url=~LINK~',
		needsCustomUrl: false
	},
	{
		type: 'custom',
		label: 'Custom URL',
		urlTemplate: '~URL~',
		needsCustomUrl: true
	}
];

export function buildShareUrl(
	type: string,
	customUrl: string | null,
	article: { link: string; title: string; id: string }
): string {
	const preset = SHARE_PRESETS.find((p) => p.type === type);
	const template =
		type === 'custom' && customUrl
			? customUrl
			: (preset?.urlTemplate ?? '~LINK~');

	if (preset?.isClipboard) {
		return article.link;
	}

	const base = (customUrl ?? '').replace(/\/+$/, '');
	return template
		.replaceAll('~URL~', base)
		.replaceAll('~LINK~', encodeURIComponent(article.link))
		.replaceAll('~TITLE~', encodeURIComponent(article.title))
		.replaceAll('~ID~', encodeURIComponent(article.id));
}
