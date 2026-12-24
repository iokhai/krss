import { createHash } from 'node:crypto';
import { eq, lt } from 'drizzle-orm';
import { Agent, ProxyAgent, request } from 'undici';
import { db } from '#lib/server/db';
import { hostRateLimits } from '#lib/server/db/schema';
import type { SystemHttpOptions, SystemLimits } from '#lib/shared/config';
import type { FeedHttpConfig } from '#lib/shared/types';
import { assertSafeUrl } from './ssrf';

export interface FetchFeedOptions {
	url: string;
	etag?: string | null;
	lastModified?: string | null;
	httpAuth?: string | null;
	httpConfig?: FeedHttpConfig;
	systemHttp: SystemHttpOptions;
	limits: SystemLimits;
	internalHostAllowlist: string[];
	maxBytes?: number;
}

export type FetchFeedResult =
	| {
			status: 'not_modified';
			httpStatus: 304;
			finalUrl: string;
			etag: string | null;
			lastModified: string | null;
			suggestedTtlSeconds: number | null;
	  }
	| {
			status: 'rate_limited';
			retryUntil: Date;
	  }
	| {
			status: 'ok';
			httpStatus: number;
			finalUrl: string;
			contentType: string;
			body: Buffer;
			etag: string | null;
			lastModified: string | null;
			suggestedTtlSeconds: number | null;
	  };

const MAX_REDIRECTS = 5;
const DEFAULT_MAX_BYTES = 16 * 1024 * 1024; // 16 MiB

let sharedStrictAgent: Agent | null = null;
let sharedInsecureAgent: Agent | null = null;

function getDirectAgent(verifyTls: boolean): Agent {
	if (verifyTls) {
		sharedStrictAgent ??= new Agent({
			connections: 6,
			pipelining: 1,
			keepAliveTimeout: 5_000,
			keepAliveMaxTimeout: 10_000,
			connect: { rejectUnauthorized: true }
		});
		return sharedStrictAgent;
	}
	sharedInsecureAgent ??= new Agent({
		connections: 4,
		pipelining: 1,
		keepAliveTimeout: 5_000,
		keepAliveMaxTimeout: 10_000,
		connect: { rejectUnauthorized: false }
	});
	return sharedInsecureAgent;
}

function computeRateKey(url: URL, proxyUrl: string): string {
	const hostPart = `${url.hostname.toLowerCase()}:${url.port || (url.protocol === 'https:' ? '443' : '80')}`;
	const proxyPart = proxyUrl ? createHash('sha256').update(proxyUrl).digest('hex').slice(0, 12) : 'direct';
	return `${hostPart}|${proxyPart}`;
}

function parseRetryAfter(
	headerValue: string | undefined,
	defaultSeconds: number,
	maxSeconds: number
): Date {
	const now = Date.now();
	let delaySeconds = defaultSeconds;

	if (headerValue) {
		const trimmed = headerValue.trim();
		if (/^\d+$/.test(trimmed)) {
			delaySeconds = Number(trimmed);
		} else {
			const parsedDate = Date.parse(trimmed);
			if (!Number.isNaN(parsedDate)) {
				delaySeconds = Math.max(0, Math.ceil((parsedDate - now) / 1000));
			}
		}
	}

	const clamped = Math.max(60, Math.min(delaySeconds, maxSeconds));
	return new Date(now + clamped * 1000);
}

function parseSuggestedTtl(
	cacheControl: string | undefined,
	expires: string | undefined,
	minSeconds: number,
	maxSeconds: number
): number | null {
	let seconds: number | null = null;
	if (cacheControl) {
		const match = cacheControl.match(/max-age\s*=\s*(\d+)/i);
		if (match) {
			seconds = Number(match[1]);
		}
	}
	if (seconds === null && expires) {
		const expMs = Date.parse(expires);
		if (!Number.isNaN(expMs)) {
			seconds = Math.floor((expMs - Date.now()) / 1000);
		}
	}
	if (seconds === null) return null;
	return Math.max(minSeconds, Math.min(seconds, maxSeconds));
}

async function readBodyLimited(
	body: AsyncIterable<Uint8Array>,
	maxBytes: number
): Promise<Buffer> {
	const chunks: Uint8Array[] = [];
	let total = 0;
	for await (const chunk of body) {
		total += chunk.byteLength;
		if (total > maxBytes) {
			throw new Error(`Response body exceeded ${maxBytes} bytes`);
		}
		chunks.push(chunk);
	}
	return Buffer.concat(chunks, total);
}

export async function fetchUrlSafely(options: FetchFeedOptions): Promise<FetchFeedResult> {
	const proxyUrl = options.httpConfig?.proxyUrl?.trim() || options.systemHttp.proxyUrl?.trim() || '';
	const verifyTls = options.httpConfig?.verifyTls ?? options.systemHttp.verifyTls ?? true;
	const timeoutMs = (options.httpConfig?.timeoutSeconds ?? options.limits.timeoutSeconds) * 1000;
	const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;

	let currentUrl = await assertSafeUrl(options.url, options.internalHostAllowlist);

	// Check host rate limit
	const rateKey = computeRateKey(currentUrl, proxyUrl);
	const [existingLimit] = await db
		.select()
		.from(hostRateLimits)
		.where(eq(hostRateLimits.rateKey, rateKey))
		.limit(1);

	if (existingLimit) {
		if (existingLimit.retryUntil.getTime() > Date.now()) {
			return { status: 'rate_limited', retryUntil: existingLimit.retryUntil };
		}
		await db.delete(hostRateLimits).where(eq(hostRateLimits.rateKey, rateKey));
	}

	const proxyDispatcher = proxyUrl
		? new ProxyAgent({
				uri: proxyUrl,
				requestTls: { rejectUnauthorized: verifyTls }
			})
		: null;
	const dispatcher = proxyDispatcher ?? getDirectAgent(verifyTls);

	const headers: Record<string, string> = {
		'user-agent': options.httpConfig?.userAgent?.trim() || options.systemHttp.userAgent,
		accept:
			'application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, text/html;q=0.9, */*;q=0.8',
		...(options.httpConfig?.headers ?? {})
	};

	if (options.etag) {
		headers['if-none-match'] = options.etag;
	}
	if (options.lastModified) {
		headers['if-modified-since'] = options.lastModified;
	}
	if (options.httpAuth && options.httpAuth.includes(':')) {
		headers['authorization'] = `Basic ${Buffer.from(options.httpAuth).toString('base64')}`;
	}

	const method = options.httpConfig?.method ?? 'GET';
	const requestBody = method === 'POST' ? options.httpConfig?.postBody : undefined;

	try {
		for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
			const res = await request(currentUrl.toString(), {
				method: hop === 0 ? method : 'GET',
				headers,
				body: hop === 0 ? requestBody : undefined,
				dispatcher,
				headersTimeout: timeoutMs,
				bodyTimeout: timeoutMs
			});

			const statusCode = res.statusCode;

			if (
				(statusCode === 301 ||
					statusCode === 302 ||
					statusCode === 303 ||
					statusCode === 307 ||
					statusCode === 308) &&
				res.headers.location
			) {
				await res.body.dump();
				const location = Array.isArray(res.headers.location)
					? res.headers.location[0]
					: res.headers.location;
				const nextUrl = new URL(location, currentUrl).toString();
				currentUrl = await assertSafeUrl(nextUrl, options.internalHostAllowlist);
				continue;
			}

			const headerStr = (name: string): string | undefined => {
				const v = res.headers[name];
				return Array.isArray(v) ? v[0] : v;
			};

			if (statusCode === 304) {
				await res.body.dump();
				return {
					status: 'not_modified',
					httpStatus: 304,
					finalUrl: currentUrl.toString(),
					etag: headerStr('etag') ?? options.etag ?? null,
					lastModified: headerStr('last-modified') ?? options.lastModified ?? null,
					suggestedTtlSeconds: parseSuggestedTtl(
						headerStr('cache-control'),
						headerStr('expires'),
						options.limits.cacheDurationMinSeconds,
						options.limits.cacheDurationMaxSeconds
					)
				};
			}

			// Only apply host-wide rate-limit cooldown on 429 or 503 with explicit Retry-After.
			// Multi-feed aggregators like RSSHub return bare 503 on single-route upstream errors,
			// which must only back off that individual feed rather than blocking the entire host.
			if (statusCode === 429 || (statusCode === 503 && Boolean(headerStr('retry-after')))) {
				await res.body.dump();
				const retryUntil = parseRetryAfter(
					headerStr('retry-after'),
					options.limits.retryAfterDefaultSeconds,
					options.limits.retryAfterMaxSeconds
				);
				await db
					.insert(hostRateLimits)
					.values({ rateKey, retryUntil })
					.onConflictDoUpdate({
						target: hostRateLimits.rateKey,
						set: { retryUntil }
					});
				return { status: 'rate_limited', retryUntil };
			}

			if (statusCode < 200 || statusCode >= 300) {
				await res.body.dump();
				throw new Error(`HTTP ${statusCode} fetching ${currentUrl.toString()}`);
			}

			const body = await readBodyLimited(res.body, maxBytes);
			return {
				status: 'ok',
				httpStatus: statusCode,
				finalUrl: currentUrl.toString(),
				contentType: headerStr('content-type') ?? '',
				body,
				etag: headerStr('etag') ?? null,
				lastModified: headerStr('last-modified') ?? null,
				suggestedTtlSeconds: parseSuggestedTtl(
					headerStr('cache-control'),
					headerStr('expires'),
					options.limits.cacheDurationMinSeconds,
					options.limits.cacheDurationMaxSeconds
				)
			};
		}

		throw new Error(`Too many redirects fetching ${options.url}`);
	} finally {
		if (proxyDispatcher) {
			await proxyDispatcher.close();
		}
	}
}

export async function cleanupExpiredRateLimits(): Promise<void> {
	await db.delete(hostRateLimits).where(lt(hostRateLimits.retryUntil, new Date()));
}
