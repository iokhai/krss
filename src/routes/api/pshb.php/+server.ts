import { createHmac, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from './$types';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { websubSubscriptions } from '#lib/server/db/schema';
import { refreshFeed } from '#lib/server/feeds/service';
import { getSystemSettings } from '#lib/server/settings/system';

export const GET: RequestHandler = async ({ url }) => {
	const sys = await getSystemSettings();
	if (!sys.pubsubhubbubEnabled) {
		return new Response('WebSub disabled', { status: 404 });
	}

	const mode = url.searchParams.get('hub.mode');
	const topic = url.searchParams.get('hub.topic') ?? '';
	const challenge = url.searchParams.get('hub.challenge') ?? '';
	const leaseSeconds = Number(url.searchParams.get('hub.lease_seconds') ?? 0);

	if (!challenge || !topic) {
		return new Response('Bad Request', { status: 400 });
	}

	const [sub] = await db
		.select()
		.from(websubSubscriptions)
		.where(eq(websubSubscriptions.topicUrl, topic))
		.limit(1);

	if (!sub) {
		return new Response('Subscription not found', { status: 404 });
	}

	if (mode === 'subscribe') {
		await db
			.update(websubSubscriptions)
			.set({
				verifiedAt: new Date(),
				leaseExpiresAt:
					leaseSeconds > 0 ? new Date(Date.now() + leaseSeconds * 1000) : sub.leaseExpiresAt
			})
			.where(eq(websubSubscriptions.id, sub.id));
		return new Response(challenge, { status: 200, headers: { 'content-type': 'text/plain' } });
	}

	if (mode === 'unsubscribe') {
		await db.delete(websubSubscriptions).where(eq(websubSubscriptions.id, sub.id));
		return new Response(challenge, { status: 200, headers: { 'content-type': 'text/plain' } });
	}

	return new Response('Unsupported hub.mode', { status: 400 });
};

export const POST: RequestHandler = async ({ request, url }) => {
	const sys = await getSystemSettings();
	if (!sys.pubsubhubbubEnabled) {
		return new Response('WebSub disabled', { status: 404 });
	}

	const feedIdParam = Number(url.searchParams.get('k') ?? 0);
	if (!Number.isInteger(feedIdParam) || feedIdParam <= 0) {
		return new Response('Missing subscription key', { status: 400 });
	}

	const [sub] = await db
		.select()
		.from(websubSubscriptions)
		.where(eq(websubSubscriptions.feedId, feedIdParam))
		.limit(1);

	if (!sub) {
		return new Response('Subscription not found', { status: 404 });
	}

	const rawBody = Buffer.from(await request.arrayBuffer());
	const sigHeader =
		request.headers.get('x-hub-signature-256') ?? request.headers.get('x-hub-signature') ?? '';

	if (sub.secret) {
		const [algo, providedHex] = sigHeader.split('=');
		if (!providedHex || (algo !== 'sha256' && algo !== 'sha1')) {
			return new Response('Invalid signature', { status: 403 });
		}
		const expectedHex = createHmac(algo, sub.secret).update(rawBody).digest('hex');
		const a = Buffer.from(providedHex, 'hex');
		const b = Buffer.from(expectedHex, 'hex');
		if (a.length !== b.length || !timingSafeEqual(a, b)) {
			return new Response('Signature mismatch', { status: 403 });
		}
	}

	await refreshFeed(sub.feedId);
	return new Response('OK', { status: 202 });
};
