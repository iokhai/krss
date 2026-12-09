import type { RequestHandler } from './$types';
import { and, eq } from 'drizzle-orm';
import { generateAtomFeed, generateJsonFeed, generateRssFeed } from 'feedsmith';
import { findUserByUsername } from '#lib/server/auth/users';
import { db } from '#lib/server/db';
import { savedQueries } from '#lib/server/db/schema';
import { listEntries } from '#lib/server/entries/service';
import { exportUserOpml } from '#lib/server/import-export';
import { getSystemSettings } from '#lib/server/settings/system';

const ALLOWED_FORMATS = new Set(['atom', 'greader', 'html', 'json', 'opml', 'rss']);

function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

export const GET: RequestHandler = async ({ url }) => {
	const sys = await getSystemSettings();
	if (!sys.apiEnabled) {
		return new Response('Service Unavailable', { status: 503 });
	}

	const token = url.searchParams.get('t') ?? '';
	const format = url.searchParams.get('f') ?? 'rss';
	const username = url.searchParams.get('user') ?? '';

	if (!/^[A-Za-z0-9_-]+$/.test(token)) {
		return new Response('Invalid token', { status: 422 });
	}
	if (!ALLOWED_FORMATS.has(format)) {
		return new Response('Invalid format', { status: 422 });
	}

	const user = await findUserByUsername(username);
	if (!user || !user.enabled) {
		return new Response('User not found', { status: 404 });
	}

	const [sq] = await db
		.select()
		.from(savedQueries)
		.where(and(eq(savedQueries.userId, user.id), eq(savedQueries.shareToken, token)))
		.limit(1);

	if (!sq) {
		return new Response('Query not found', { status: 404 });
	}

	if ((format === 'rss' || format === 'atom' || format === 'html') && !sq.shareRss) {
		return new Response('Sharing disabled for this format', { status: 403 });
	}
	if ((format === 'opml' || format === 'json' || format === 'greader') && !sq.shareOpml && !sq.shareRss) {
		return new Response('Sharing disabled for this format', { status: 403 });
	}

	if (format === 'opml') {
		const categoryId = sq.scope.startsWith('c:') ? Number(sq.scope.slice(2)) : undefined;
		const opml = await exportUserOpml(user.id, { title: sq.name, categoryId });
		return new Response(opml, {
			headers: { 'content-type': 'application/xml; charset=utf-8' }
		});
	}

	const { items } = await listEntries(user.id, {
		scope: `q:${sq.id}`,
		limit: 100
	});

	const origin = sys.baseUrl.replace(/\/+$/, '') || url.origin;
	const selfHref = url.toString();

	if (format === 'rss') {
		const xml = generateRssFeed({
			title: sq.name,
			link: origin,
			description: sq.description || sq.name,
			items: items.map((item) => ({
				title: item.title,
				link: item.link,
				guid: { value: item.guid, isPermaLink: /^https?:\/\//i.test(item.guid) },
				description: item.contentHtml || item.summary,
				pubDate: new Date(item.publishedAt),
				authors: item.authors.map((name) => ({ name })),
				categories: sq.excludeArticleTags ? [] : item.articleTags.map((t) => ({ name: t }))
			}))
		});
		return new Response(xml, {
			headers: { 'content-type': 'application/rss+xml; charset=utf-8' }
		});
	}

	if (format === 'atom') {
		const xml = generateAtomFeed({
			id: selfHref,
			title: { value: sq.name },
			subtitle: sq.description ? { value: sq.description } : undefined,
			updated: items[0] ? new Date(items[0].publishedAt) : new Date(),
			links: [
				{ href: selfHref, rel: 'self' },
				{ href: origin, rel: 'alternate' }
			],
			entries: items.map((item) => ({
				id: item.guid,
				title: { value: item.title },
				updated: new Date(item.publishedAt),
				published: new Date(item.publishedAt),
				links: item.link ? [{ href: item.link, rel: 'alternate' }] : [],
				authors: item.authors.map((name) => ({ name })),
				content: { value: item.contentHtml || item.summary, type: 'html' },
				categories: sq.excludeArticleTags ? [] : item.articleTags.map((term) => ({ term }))
			}))
		});
		return new Response(xml, {
			headers: { 'content-type': 'application/atom+xml; charset=utf-8' }
		});
	}

	if (format === 'json') {
		const jf = generateJsonFeed({
			title: sq.name,
			home_page_url: origin,
			feed_url: selfHref,
			description: sq.description || undefined,
			items: items.map((item) => ({
				id: item.id,
				url: item.link || undefined,
				title: item.title,
				content_html: item.contentHtml,
				summary: item.summary,
				date_published: new Date(item.publishedAt),
				authors: item.authors.map((name) => ({ name })),
				tags: sq.excludeArticleTags ? [] : item.articleTags,
				image: item.thumbnailUrl ?? undefined
			}))
		});
		return new Response(JSON.stringify(jf), {
			headers: { 'content-type': 'application/feed+json; charset=utf-8' }
		});
	}

	if (format === 'greader') {
		const payload = {
			id: `user/-/query/${sq.id}`,
			title: sq.name,
			updated: items[0] ? Math.floor(Date.parse(items[0].publishedAt) / 1000) : Math.floor(Date.now() / 1000),
			items: items.map((item) => ({
				id: `tag:google.com,2005:reader/item/${BigInt(item.id).toString(16).padStart(16, '0')}`,
				timestampUsec: item.id,
				published: Math.floor(Date.parse(item.publishedAt) / 1000),
				title: item.title,
				canonical: item.link ? [{ href: item.link }] : [],
				alternate: item.link ? [{ href: item.link, type: 'text/html' }] : [],
				author: item.authors.join(', '),
				summary: { content: item.contentHtml },
				origin: { streamId: `feed/${item.feedId}`, title: item.feedName }
			}))
		};
		return new Response(JSON.stringify(payload), {
			headers: { 'content-type': 'application/json; charset=utf-8' }
		});
	}

	// HTML format
	const listHtml = items
		.map(
			(item) =>
				`<article style="margin-bottom:2rem;border-bottom:1px solid #e5e5e5;padding-bottom:1.5rem"><h2><a href="${escapeHtml(item.link)}">${escapeHtml(item.title)}</a></h2><div style="color:#666;font-size:0.875rem;margin-bottom:0.75rem">${escapeHtml(item.feedName)} · ${escapeHtml(item.publishedAt)}</div><div>${item.contentHtml}</div></article>`
		)
		.join('');

	const docHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(sq.name)}</title><style>body{max-width:740px;margin:2rem auto;padding:0 1rem;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;line-height:1.6;color:#111}img{max-width:100%;height:auto}a{color:#0969da}</style></head><body><h1>${escapeHtml(sq.name)}</h1>${listHtml}</body></html>`;
	return new Response(docHtml, {
		headers: {
			'content-type': 'text/html; charset=utf-8',
			'x-content-type-options': 'nosniff'
		}
	});
};
