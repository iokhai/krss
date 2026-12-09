import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';

/**
 * @param {string} url
 * @param {import('../../src/lib/server/plugins/types.ts').PluginContext} ctx
 */
async function extractReadableHtml(url, ctx) {
	const res = await ctx.fetch(url, {
		headers: {
			accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8'
		},
		timeoutSeconds: 15
	});

	if (!res.contentType.toLowerCase().includes('html') && !res.text().trimStart().startsWith('<')) {
		return null;
	}

	const { document } = parseHTML(res.text());
	// Ensure base URI resolves relative links inside Readability
	const base = document.createElement('base');
	base.setAttribute('href', res.finalUrl);
	document.head?.appendChild(base);

	const reader = new Readability(/** @type {any} */ (document));
	const parsed = reader.parse();
	if (!parsed?.content) return null;

	return {
		title: parsed.title || '',
		contentHtml: parsed.content,
		textLength: parsed.length ?? parsed.textContent?.length ?? 0
	};
}

/**
 * @param {string} feedUrl
 * @param {string} filterCsv
 */
function matchesFeedFilter(feedUrl, filterCsv) {
	const patterns = filterCsv
		.split(',')
		.map((s) => s.trim().toLowerCase())
		.filter(Boolean);
	if (patterns.length === 0) return true;
	const target = feedUrl.toLowerCase();
	return patterns.some((p) => target.includes(p));
}

/** @type {import('../../src/lib/server/plugins/types.ts').KrssPlugin} */
const plugin = {
	id: 'readability',
	name: 'Readability Full-Text',
	version: '1.0.0',
	description: 'Extract full article content using Mozilla Readability on demand or during feed refresh.',
	author: 'krss',
	scope: 'user',
	configFields: [
		{
			key: 'autoFetch',
			type: 'boolean',
			label: { en: 'Auto-extract short articles on ingest', 'zh-CN': '抓取入库时自动提取短文全文' },
			default: false
		},
		{
			key: 'minCharsThreshold',
			type: 'number',
			label: { en: 'Auto-extract when text shorter than (chars)', 'zh-CN': '正文少于该字数时自动提取' },
			default: 600,
			min: 0,
			max: 50000
		},
		{
			key: 'feedUrlFilter',
			type: 'text',
			label: { en: 'Feed URL filter (comma-separated, blank = all)', 'zh-CN': '仅对包含关键词的源生效（逗号分隔，留空为全部）' },
			placeholder: 'example.com, news.ycombinator.com',
			default: ''
		}
	],
	hooks: {
		async beforeIngest(entry, feed, ctx) {
			if (!ctx.config.autoFetch || !entry.link) return;
			const threshold = Number(ctx.config.minCharsThreshold ?? 600);
			if (entry.contentText.length >= threshold) return;
			if (!matchesFeedFilter(feed.url, String(ctx.config.feedUrlFilter ?? ''))) return;

			const extracted = await extractReadableHtml(entry.link, ctx);
			if (!extracted || extracted.textLength <= entry.contentText.length) return;

			return {
				...entry,
				contentHtml: extracted.contentHtml
			};
		}
	},
	entryActions: [
		{
			id: 'extract',
			label: { en: 'Fetch full text', 'zh-CN': '提取全文' },
			icon: 'file-text',
			async run(entry, ctx) {
				if (!entry.link) {
					return { toast: 'No article URL' };
				}
				const extracted = await extractReadableHtml(entry.link, ctx);
				if (!extracted) {
					return { toast: 'Unable to extract article content' };
				}
				const saved = await ctx.entries.updateContent(entry.id, extracted.contentHtml);
				if (!saved) {
					return { toast: 'Failed to save content' };
				}
				return {
					replaceContentHtml: saved.html,
					toast: 'Full text extracted'
				};
			}
		}
	]
};

export default plugin;
