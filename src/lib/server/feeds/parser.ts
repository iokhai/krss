import { createHash } from 'node:crypto';
import { DOMParser } from '@xmldom/xmldom';
import * as cheerio from 'cheerio';
import { parseFeed as feedsmithParseFeed, parseJsonFeed } from 'feedsmith';
import { parseHTML } from 'linkedom';
import xpath from 'xpath';
import type { EntryEnclosure, FeedKind, ScraperConfig } from '#lib/shared/types';
import { decodeResponseBody } from './encoding';

export interface ParsedItem {
	guid: string;
	title: string;
	link: string;
	contentHtml: string;
	authors: string[];
	publishedAt: Date;
	tags: string[];
	thumbnailUrl: string | null;
	enclosures: EntryEnclosure[];
}

export interface ParsedFeed {
	title: string;
	website: string;
	description: string;
	hubUrl: string | null;
	selfUrl: string | null;
	items: ParsedItem[];
}

export interface DiscoveredFeed {
	url: string;
	title: string;
	kind: FeedKind;
}

function resolveMaybeUrl(raw: string | undefined | null, baseUrl: string): string {
	if (!raw) return '';
	const trimmed = raw.trim();
	if (!trimmed) return '';
	try {
		return new URL(trimmed, baseUrl).toString();
	} catch {
		return trimmed;
	}
}

function parseFlexibleDate(value: unknown): Date {
	if (value instanceof Date && !Number.isNaN(value.getTime())) {
		return value;
	}
	if (typeof value === 'number' && Number.isFinite(value)) {
		// Seconds vs milliseconds heuristic
		const ms = value < 1e12 ? value * 1000 : value;
		const d = new Date(ms);
		if (!Number.isNaN(d.getTime())) return d;
	}
	if (typeof value === 'string' && value.trim()) {
		const trimmed = value.trim();
		if (/^\d{10,13}$/.test(trimmed)) {
			const num = Number(trimmed);
			const d = new Date(trimmed.length === 10 ? num * 1000 : num);
			if (!Number.isNaN(d.getTime())) return d;
		}
		const ms = Date.parse(trimmed);
		if (!Number.isNaN(ms)) return new Date(ms);
	}
	return new Date();
}

function fallbackGuid(link: string, title: string, content: string): string {
	if (link) return link;
	return createHash('sha1').update(`${title}\0${content.slice(0, 512)}`).digest('hex');
}

function atomTextValue(v: unknown): string {
	if (typeof v === 'string') return v;
	if (v && typeof v === 'object' && 'value' in v && typeof (v as { value?: unknown }).value === 'string') {
		return (v as { value: string }).value;
	}
	return '';
}

function uniqueStrings(values: Array<string | undefined | null>): string[] {
	const set = new Set<string>();
	for (const v of values) {
		const cleaned = v?.trim();
		if (cleaned) set.add(cleaned);
	}
	return [...set];
}

function parseStandardFeed(rawText: string, feedUrl: string, kind: FeedKind): ParsedFeed {
	if (kind === 'json_feed') {
		const jf = parseJsonFeed(rawText);
		const website = resolveMaybeUrl(jf.home_page_url, feedUrl) || feedUrl;
		const items: ParsedItem[] = (jf.items ?? []).map((item) => {
			const link = resolveMaybeUrl(item.url ?? item.external_url, website);
			const contentHtml = item.content_html ?? item.content_text ?? item.summary ?? '';
			const title = (item.title ?? '').trim() || link || 'Untitled';
			const authors = uniqueStrings([
				...(item.authors ?? []).map((a) => a.name),
				...((jf.authors ?? []).map((a) => a.name))
			]);
			const enclosures: EntryEnclosure[] = (item.attachments ?? [])
				.filter((a) => Boolean(a.url))
				.map((a) => ({
					url: resolveMaybeUrl(a.url, website),
					type: a.mime_type,
					length: a.size_in_bytes,
					title: a.title
				}));

			return {
				guid: item.id || fallbackGuid(link, title, contentHtml),
				title,
				link,
				contentHtml,
				authors,
				publishedAt: parseFlexibleDate(item.date_published ?? item.date_modified),
				tags: uniqueStrings(item.tags ?? []),
				thumbnailUrl: resolveMaybeUrl(item.image ?? item.banner_image, website) || null,
				enclosures
			};
		});

		return {
			title: (jf.title ?? '').trim() || feedUrl,
			website,
			description: (jf.description ?? '').trim(),
			hubUrl: jf.hubs?.[0]?.url ? resolveMaybeUrl(jf.hubs[0].url, feedUrl) : null,
			selfUrl: jf.feed_url ? resolveMaybeUrl(jf.feed_url, feedUrl) : feedUrl,
			items
		};
	}

	const parsed = feedsmithParseFeed(rawText);

	if (parsed.format === 'json') {
		return parseStandardFeed(rawText, feedUrl, 'json_feed');
	}

	if (parsed.format === 'atom') {
		const atom = parsed.feed;
		const altLink = atom.links?.find((l) => !l.rel || l.rel === 'alternate')?.href;
		const hubLink = atom.links?.find((l) => l.rel === 'hub')?.href;
		const selfLink = atom.links?.find((l) => l.rel === 'self')?.href;
		const website = resolveMaybeUrl(altLink, feedUrl) || feedUrl;

		const feedAuthors = (atom.authors ?? []).map((a) => a.name);
		const items: ParsedItem[] = (atom.entries ?? []).map((entry) => {
			const entryAlt = entry.links?.find((l) => !l.rel || l.rel === 'alternate')?.href;
			const link = resolveMaybeUrl(entryAlt ?? entry.links?.[0]?.href, website);
			const contentHtml = atomTextValue(entry.content) || atomTextValue(entry.summary);
			const title = atomTextValue(entry.title).trim() || link || 'Untitled';
			const authors = uniqueStrings([
				...(entry.authors ?? []).map((a) => a.name),
				...feedAuthors
			]);
			const tags = uniqueStrings((entry.categories ?? []).map((c) => c.label ?? c.term));
			const enclosures: EntryEnclosure[] = (entry.links ?? [])
				.filter((l) => l.rel === 'enclosure' && Boolean(l.href))
				.map((l) => ({
					url: resolveMaybeUrl(l.href, website),
					type: l.type,
					length: typeof l.length === 'number' ? l.length : undefined,
					title: l.title
				}));

			const mediaThumb = entry.media?.thumbnails?.[0]?.url ?? entry.media?.groups?.[0]?.thumbnails?.[0]?.url;

			return {
				guid: entry.id || fallbackGuid(link, title, contentHtml),
				title,
				link,
				contentHtml,
				authors,
				publishedAt: parseFlexibleDate(entry.published ?? entry.updated),
				tags,
				thumbnailUrl: resolveMaybeUrl(mediaThumb, website) || null,
				enclosures
			};
		});

		return {
			title: atomTextValue(atom.title).trim() || feedUrl,
			website,
			description: atomTextValue(atom.subtitle).trim(),
			hubUrl: hubLink ? resolveMaybeUrl(hubLink, feedUrl) : null,
			selfUrl: selfLink ? resolveMaybeUrl(selfLink, feedUrl) : feedUrl,
			items
		};
	}

	if (parsed.format === 'rdf') {
		const rdf = parsed.feed;
		const website = resolveMaybeUrl(rdf.link, feedUrl) || feedUrl;
		const items: ParsedItem[] = (rdf.items ?? []).map((item) => {
			const link = resolveMaybeUrl(item.link, website);
			const contentHtml = item.content?.encoded ?? item.description ?? '';
			const title = (item.title ?? '').trim() || link || 'Untitled';
			return {
				guid: fallbackGuid(link, title, contentHtml),
				title,
				link,
				contentHtml,
				authors: uniqueStrings(item.dc?.creators ?? []),
				publishedAt: parseFlexibleDate(item.dc?.dates?.[0]),
				tags: uniqueStrings(item.dc?.subjects ?? []),
				thumbnailUrl: null,
				enclosures: []
			};
		});

		return {
			title: (rdf.title ?? '').trim() || feedUrl,
			website,
			description: (rdf.description ?? '').trim(),
			hubUrl: null,
			selfUrl: feedUrl,
			items
		};
	}

	// RSS 0.9 / 1.0 / 2.0
	const rss = parsed.feed;
	const website = resolveMaybeUrl(rss.link, feedUrl) || feedUrl;
	const atomLinks = rss.atom?.links ?? [];
	const hubLink = atomLinks.find((l) => l.rel === 'hub')?.href;
	const selfLink = atomLinks.find((l) => l.rel === 'self')?.href;

	const items: ParsedItem[] = (rss.items ?? []).map((item) => {
		const link = resolveMaybeUrl(item.link, website);
		const contentHtml = item.content?.encoded ?? item.description ?? '';
		const title = (item.title ?? '').trim() || link || 'Untitled';
		const authors = uniqueStrings([
			...(item.authors ?? []).map((a) => (typeof a === 'string' ? a : a.name ?? a.email)),
			...(item.dc?.creators ?? []),
			item.itunes?.author
		]);
		const tags = uniqueStrings([
			...(item.categories ?? []).map((c) => c.name),
			...(item.dc?.subjects ?? [])
		]);
		const enclosures: EntryEnclosure[] = (item.enclosures ?? [])
			.filter((e) => Boolean(e.url))
			.map((e) => ({
				url: resolveMaybeUrl(e.url, website),
				type: e.type,
				length: e.length
			}));

		const mediaThumb =
			item.media?.thumbnails?.[0]?.url ??
			item.media?.contents?.find((c) => c.medium === 'image' && c.url)?.url ??
			item.itunes?.image;

		return {
			guid: item.guid?.value || fallbackGuid(link, title, contentHtml),
			title,
			link,
			contentHtml,
			authors,
			publishedAt: parseFlexibleDate(item.pubDate ?? item.dc?.dates?.[0]),
			tags,
			thumbnailUrl: resolveMaybeUrl(mediaThumb, website) || null,
			enclosures
		};
	});

	return {
		title: (rss.title ?? '').trim() || feedUrl,
		website,
		description: (rss.description ?? '').trim(),
		hubUrl: hubLink ? resolveMaybeUrl(hubLink, feedUrl) : null,
		selfUrl: selfLink ? resolveMaybeUrl(selfLink, feedUrl) : feedUrl,
		items
	};
}

// --- Dot-notation helper (FreshRSS JSON_DOTNOTATION & HTML_XPATH_JSON_DOTNOTATION) ---

function getByDotPath(obj: unknown, dotPath: string | undefined): unknown {
	if (!dotPath || obj === null || obj === undefined) return undefined;
	const trimmed = dotPath.trim();
	if (!trimmed || trimmed === '.') return obj;

	const segments = trimmed.split('.').filter(Boolean);
	let current: unknown = obj;

	for (const seg of segments) {
		if (current === null || current === undefined) return undefined;
		if (Array.isArray(current)) {
			if (/^\d+$/.test(seg)) {
				current = current[Number(seg)];
			} else {
				current = current
					.map((el) => (el && typeof el === 'object' ? (el as Record<string, unknown>)[seg] : undefined))
					.filter((v) => v !== undefined);
			}
		} else if (typeof current === 'object') {
			current = (current as Record<string, unknown>)[seg];
		} else {
			return undefined;
		}
	}

	return current;
}

function asString(value: unknown): string {
	if (typeof value === 'string') return value.trim();
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	if (Array.isArray(value)) return value.map(asString).filter(Boolean).join(', ');
	return '';
}

function asStringArray(value: unknown): string[] {
	if (Array.isArray(value)) {
		return uniqueStrings(value.map(asString));
	}
	const single = asString(value);
	return single ? [single] : [];
}

function parseJsonDotNotation(data: unknown, feedUrl: string, config: ScraperConfig): ParsedFeed {
	const rawItems = config.item ? getByDotPath(data, config.item) : Array.isArray(data) ? data : [];
	const list = Array.isArray(rawItems) ? rawItems : [];
	const feedTitle = asString(getByDotPath(data, config.feedTitle)) || feedUrl;

	const items: ParsedItem[] = list.map((raw) => {
		const link = resolveMaybeUrl(asString(getByDotPath(raw, config.itemUri)), feedUrl);
		const title = asString(getByDotPath(raw, config.itemTitle)) || link || 'Untitled';
		const contentHtml = asString(getByDotPath(raw, config.itemContent));
		const uid = asString(getByDotPath(raw, config.itemUid));
		const authors = asStringArray(getByDotPath(raw, config.itemAuthor));
		const tags = asStringArray(getByDotPath(raw, config.itemCategories));
		const thumb = resolveMaybeUrl(asString(getByDotPath(raw, config.itemThumbnail)), feedUrl) || null;
		const publishedAt = parseFlexibleDate(getByDotPath(raw, config.itemTimestamp));

		return {
			guid: uid || fallbackGuid(link, title, contentHtml),
			title,
			link,
			contentHtml,
			authors,
			publishedAt,
			tags,
			thumbnailUrl: thumb,
			enclosures: []
		};
	});

	return {
		title: feedTitle,
		website: feedUrl,
		description: '',
		hubUrl: null,
		selfUrl: null,
		items
	};
}

// --- XML/HTML/JSON XPath helpers ---

function jsonToXml(value: unknown, tagName = 'root'): string {
	const safeTag = tagName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'item';
	if (value === null || value === undefined) return `<${safeTag}/>`;
	if (Array.isArray(value)) {
		return value.map((v) => jsonToXml(v, safeTag)).join('');
	}
	if (typeof value === 'object') {
		const inner = Object.entries(value as Record<string, unknown>)
			.map(([k, v]) => jsonToXml(v, k))
			.join('');
		return `<${safeTag}>${inner}</${safeTag}>`;
	}
	const escaped = String(value)
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;');
	return `<${safeTag}>${escaped}</${safeTag}>`;
}

function evalXPathString(expr: string | undefined, node: Node): string {
	if (!expr?.trim()) return '';
	try {
		const res = xpath.select(expr, node);
		if (typeof res === 'string') return res.trim();
		if (typeof res === 'number' || typeof res === 'boolean') return String(res);
		if (Array.isArray(res) && res.length > 0) {
			return res
				.map((n) => (typeof n === 'object' && n !== null && 'textContent' in n ? String(n.textContent ?? '') : String(n)))
				.join(' ')
				.trim();
		}
		return '';
	} catch {
		return '';
	}
}

function evalXPathHtml(expr: string | undefined, node: Node): string {
	if (!expr?.trim()) return '';
	try {
		const res = xpath.select(expr, node);
		if (typeof res === 'string') return res;
		if (Array.isArray(res)) {
			return res.map((n) => String(n)).join('\n');
		}
		return '';
	} catch {
		return '';
	}
}

function evalXPathNodes(expr: string | undefined, node: Node): Node[] {
	if (!expr?.trim()) return [];
	try {
		const res = xpath.select(expr, node);
		if (Array.isArray(res)) {
			return res.filter((n): n is Node => typeof n === 'object' && n !== null);
		}
		return [];
	} catch {
		return [];
	}
}

function htmlToXmlDocument(html: string): Document {
	// linkedom parses real-world HTML5 cleanly; we serialize to well-formed XML via cheerio's xmlMode
	const $ = cheerio.load(html);
	const serialized = $.xml();
	const parser = new DOMParser({
		onError: () => {
			// Tolerate minor HTML quirks
		}
	});
	return parser.parseFromString(serialized, 'text/xml') as unknown as Document;
}

function parseXPathFeed(doc: Document, feedUrl: string, config: ScraperConfig): ParsedFeed {
	const feedTitle = evalXPathString(config.feedTitle, doc) || evalXPathString('//title', doc) || feedUrl;
	const itemNodes = evalXPathNodes(config.item, doc);

	const items: ParsedItem[] = itemNodes.map((node) => {
		const link = resolveMaybeUrl(evalXPathString(config.itemUri, node), feedUrl);
		const title = evalXPathString(config.itemTitle, node) || link || 'Untitled';
		const contentHtml = evalXPathHtml(config.itemContent, node);
		const uid = evalXPathString(config.itemUid, node);
		const author = evalXPathString(config.itemAuthor, node);
		const timestamp = evalXPathString(config.itemTimestamp, node);
		const thumb = resolveMaybeUrl(evalXPathString(config.itemThumbnail, node), feedUrl) || null;
		const tagNodes = evalXPathNodes(config.itemCategories, node);
		const tags = uniqueStrings(tagNodes.map((n) => n.textContent));

		return {
			guid: uid || fallbackGuid(link, title, contentHtml),
			title,
			link,
			contentHtml,
			authors: author ? [author] : [],
			publishedAt: parseFlexibleDate(timestamp),
			tags,
			thumbnailUrl: thumb,
			enclosures: []
		};
	});

	return {
		title: feedTitle,
		website: feedUrl,
		description: '',
		hubUrl: null,
		selfUrl: null,
		items
	};
}

export function parseFeedDocument(
	rawBody: Buffer,
	feedUrl: string,
	kind: FeedKind,
	scraperConfig: ScraperConfig = {},
	contentType?: string | null
): ParsedFeed {
	const text = decodeResponseBody(rawBody, contentType);

	switch (kind) {
		case 'rss':
		case 'rss_forced':
		case 'json_feed':
			return parseStandardFeed(text, feedUrl, kind);

		case 'html_xpath': {
			const doc = htmlToXmlDocument(text);
			return parseXPathFeed(doc, feedUrl, scraperConfig);
		}

		case 'xml_xpath': {
			const parser = new DOMParser({
				onError: () => {}
			});
			const doc = parser.parseFromString(text, 'text/xml') as unknown as Document;
			return parseXPathFeed(doc, feedUrl, scraperConfig);
		}

		case 'json_xpath': {
			const parsedJson = JSON.parse(text);
			const xml = jsonToXml(parsedJson, 'root');
			const parser = new DOMParser({ onError: () => {} });
			const doc = parser.parseFromString(xml, 'text/xml') as unknown as Document;
			return parseXPathFeed(doc, feedUrl, scraperConfig);
		}

		case 'json_dotnotation': {
			const parsedJson = JSON.parse(text);
			return parseJsonDotNotation(parsedJson, feedUrl, scraperConfig);
		}

		case 'html_xpath_json_dotnotation': {
			const doc = htmlToXmlDocument(text);
			const jsonExpr = scraperConfig.jsonFromHtmlXpath || '//script[@type="application/json"]';
			const jsonText = evalXPathString(jsonExpr, doc);
			if (!jsonText) {
				throw new Error(`No embedded JSON matched XPath: ${jsonExpr}`);
			}
			const parsedJson = JSON.parse(jsonText);
			return parseJsonDotNotation(parsedJson, feedUrl, scraperConfig);
		}
	}
}

export function discoverFeedsFromHtml(html: string, baseUrl: string): DiscoveredFeed[] {
	const $ = cheerio.load(html);
	const found: DiscoveredFeed[] = [];
	const seen = new Set<string>();

	$('link[rel]').each((_, el) => {
		const rel = ($(el).attr('rel') ?? '').toLowerCase();
		if (!rel.split(/\s+/).includes('alternate')) return;

		const type = ($(el).attr('type') ?? '').toLowerCase();
		const href = $(el).attr('href');
		if (!href) return;

		let kind: FeedKind | null = null;
		if (type.includes('rss') || type.includes('atom') || type.includes('xml')) {
			kind = 'rss';
		} else if (type.includes('feed+json') || type.includes('json')) {
			kind = 'json_feed';
		}

		if (!kind) return;
		const resolved = resolveMaybeUrl(href, baseUrl);
		if (!resolved || seen.has(resolved)) return;
		seen.add(resolved);

		found.push({
			url: resolved,
			title: ($(el).attr('title') ?? '').trim() || resolved,
			kind
		});
	});

	return found;
}

/**
 * Extracts article content from a fetched HTML page using either CSS selectors
 * (via cheerio) or XPath expressions (expressions starting with `/` or `(`).
 */
export function extractFullText(html: string, selector: string): string | null {
	const trimmed = selector.trim();
	if (!trimmed) return null;

	// XPath heuristic: starts with /, ./, (, or descendant::
	if (trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('(')) {
		const doc = htmlToXmlDocument(html);
		const extracted = evalXPathHtml(trimmed, doc);
		return extracted.trim() || null;
	}

	// CSS selector via cheerio (and linkedom fallback check)
	const $ = cheerio.load(html);
	const nodes = $(trimmed);
	if (nodes.length === 0) {
		const { document } = parseHTML(html);
		const fallback = document.querySelector(trimmed);
		return fallback?.innerHTML?.trim() || null;
	}

	const chunks: string[] = [];
	nodes.each((_, el) => {
		const inner = $.html(el);
		if (inner) chunks.push(inner);
	});
	return chunks.join('\n').trim() || null;
}
