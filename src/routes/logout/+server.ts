import type { RequestHandler } from './$types';
import { clearSessionCookie, invalidateSession } from '#lib/server/auth/session';

export const POST: RequestHandler = async ({ locals, cookies, url }) => {
	if (locals.sessionToken) {
		await invalidateSession(locals.sessionToken);
	}
	clearSessionCookie(cookies, url.protocol === 'https:');

	return new Response(null, {
		status: 303,
		headers: {
			location: '/login',
			'clear-site-data': '"cookies", "storage", "cache"'
		}
	});
};
