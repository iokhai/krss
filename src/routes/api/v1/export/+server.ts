import type { RequestHandler } from './$types';
import { exportUserJson, exportUserOpml } from '#lib/server/import-export';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) {
		return new Response('Unauthorized', { status: 401 });
	}

	const format = url.searchParams.get('format') ?? 'opml';
	if (format === 'json') {
		const includeEntries = url.searchParams.get('entries') !== 'false';
		const data = await exportUserJson(locals.user.id, { includeEntries });
		return new Response(JSON.stringify(data, null, 2), {
			headers: {
				'content-type': 'application/json; charset=utf-8',
				'content-disposition': `attachment; filename="krss-${locals.user.username}.json"`
			}
		});
	}

	const opml = await exportUserOpml(locals.user.id, {
		title: `${locals.systemSettings.title} (${locals.user.username})`
	});
	return new Response(opml, {
		headers: {
			'content-type': 'application/xml; charset=utf-8',
			'content-disposition': `attachment; filename="krss-${locals.user.username}.opml"`
		}
	});
};
