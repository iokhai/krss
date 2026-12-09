import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { favicons } from '#lib/server/db/schema';
import type { SystemHttpOptions, SystemLimits } from '#lib/shared/config';
import { fetchUrlSafely } from './fetcher';

const ALLOWED_IMAGE_MIMES = new Set([
	'image/x-icon',
	'image/vnd.microsoft.icon',
	'image/png',
	'image/jpeg',
	'image/gif',
	'image/webp',
	'image/svg+xml'
]);

function normalizeImageMime(contentType: string, data: Buffer): string | null {
	const base = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
	if (ALLOWED_IMAGE_MIMES.has(base)) return base;

	// Sniff common magic bytes
	if (data.length >= 4 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
		return 'image/png';
	}
	if (data.length >= 4 && data[0] === 0x00 && data[1] === 0x00 && data[2] === 0x01 && data[3] === 0x00) {
		return 'image/x-icon';
	}
	if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
		return 'image/jpeg';
	}
	if (data.length >= 4 && data.subarray(0, 4).toString('ascii') === 'GIF8') {
		return 'image/gif';
	}
	if (data.length >= 12 && data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP') {
		return 'image/webp';
	}
	const head = data.subarray(0, 256).toString('utf8').trimStart();
	if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
		return 'image/svg+xml';
	}
	return null;
}

export async function storeFaviconBuffer(
	data: Buffer,
	contentType: string,
	sourceUrl: string | null,
	maxBytes: number
): Promise<string | null> {
	if (data.length === 0 || data.length > maxBytes) {
		return null;
	}
	const mimeType = normalizeImageMime(contentType, data);
	if (!mimeType) {
		return null;
	}

	const hash = createHash('sha256').update(data).digest('hex').slice(0, 32);
	await db
		.insert(favicons)
		.values({
			hash,
			mimeType,
			data,
			sourceUrl,
			etag: `"${hash}"`,
			updatedAt: new Date()
		})
		.onConflictDoNothing();

	return hash;
}

export async function fetchAndStoreSiteFavicon(
	websiteUrl: string,
	options: {
		systemHttp: SystemHttpOptions;
		limits: SystemLimits;
		internalHostAllowlist: string[];
	}
): Promise<string | null> {
	let siteOrigin: string;
	try {
		siteOrigin = new URL(websiteUrl).origin;
	} catch {
		return null;
	}

	const candidates: string[] = [];

	// Try to inspect homepage HTML for <link rel="icon">
	try {
		const page = await fetchUrlSafely({
			url: websiteUrl,
			systemHttp: options.systemHttp,
			limits: { ...options.limits, timeoutSeconds: Math.min(options.limits.timeoutSeconds, 8) },
			internalHostAllowlist: options.internalHostAllowlist,
			maxBytes: 512 * 1024
		});
		if (page.status === 'ok' && page.contentType.toLowerCase().includes('html')) {
			const $ = cheerio.load(page.body.toString('utf8'));
			$('link[rel]').each((_, el) => {
				const rel = ($(el).attr('rel') ?? '').toLowerCase();
				if (rel.includes('icon')) {
					const href = $(el).attr('href');
					if (href) {
						try {
							candidates.push(new URL(href, page.finalUrl).toString());
						} catch {
							// Ignore invalid icon href
						}
					}
				}
			});
		}
	} catch {
		// Fall back to /favicon.ico
	}

	candidates.push(`${siteOrigin}/favicon.ico`);

	for (const candidateUrl of [...new Set(candidates)].slice(0, 3)) {
		try {
			const res = await fetchUrlSafely({
				url: candidateUrl,
				systemHttp: options.systemHttp,
				limits: { ...options.limits, timeoutSeconds: Math.min(options.limits.timeoutSeconds, 8) },
				internalHostAllowlist: options.internalHostAllowlist,
				maxBytes: options.limits.maxFaviconBytes
			});
			if (res.status === 'ok') {
				const hash = await storeFaviconBuffer(
					res.body,
					res.contentType,
					candidateUrl,
					options.limits.maxFaviconBytes
				);
				if (hash) return hash;
			}
		} catch {
			// Try next candidate
		}
	}

	return null;
}

export async function getFaviconByHash(hash: string) {
	const rows = await db.select().from(favicons).where(eq(favicons.hash, hash)).limit(1);
	return rows[0] ?? null;
}
