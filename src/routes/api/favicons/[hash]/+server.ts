import type { RequestHandler } from './$types';
import { getFaviconByHash } from '#lib/server/feeds/favicon';

export const GET: RequestHandler = async ({ params, request }) => {
	const hash = params.hash.replace(/\.[^.]+$/, '');
	const icon = await getFaviconByHash(hash);
	if (!icon) {
		return new Response('Not found', { status: 404 });
	}

	const ifNoneMatch = request.headers.get('if-none-match');
	if (icon.etag && ifNoneMatch === icon.etag) {
		return new Response(null, { status: 304 });
	}

	return new Response(new Uint8Array(icon.data), {
		status: 200,
		headers: {
			'content-type': icon.mimeType,
			'cache-control': 'public, max-age=604800, immutable',
			...(icon.etag ? { etag: icon.etag } : {}),
			'x-content-type-options': 'nosniff'
		}
	});
};
