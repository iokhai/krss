import type { RequestHandler } from './$types';
import { subscribeUserEvents } from '#lib/server/events/bus';
import { getUserRefreshStatus } from '#lib/server/feeds/service';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) {
		return new Response('Unauthorized', { status: 401 });
	}

	const userId = locals.user.id;
	let unsubscribe: (() => void) | null = null;
	let keepalive: ReturnType<typeof setInterval> | null = null;

	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			const encoder = new TextEncoder();
			const send = (payload: unknown) => {
				try {
					controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
				} catch {
					// Stream already closed
				}
			};

			send({ type: 'connected', refresh: getUserRefreshStatus(userId) });

			unsubscribe = subscribeUserEvents(userId, (event) => {
				send(event);
			});

			keepalive = setInterval(() => {
				try {
					controller.enqueue(encoder.encode(': ping\n\n'));
				} catch {
					if (keepalive) clearInterval(keepalive);
				}
			}, 25_000);
		},
		cancel() {
			if (keepalive) clearInterval(keepalive);
			unsubscribe?.();
		}
	});

	return new Response(stream, {
		headers: {
			'content-type': 'text/event-stream; charset=utf-8',
			'cache-control': 'no-cache, no-transform',
			connection: 'keep-alive'
		}
	});
};
