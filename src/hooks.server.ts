import type { Handle } from '@sveltejs/kit/hooks';
import { isLocale, LOCALE_COOKIE_NAME, resolveLocaleFromHeader } from '#lib/i18n';
import {
	clearSessionCookie,
	SESSION_COOKIE_NAME,
	validateSessionToken
} from '#lib/server/auth/session';
import { loadPlugins } from '#lib/server/plugins/manager';
import { startInProcessScheduler } from '#lib/server/scheduler';
import { getSystemSettings } from '#lib/server/settings/system';

startInProcessScheduler();
void loadPlugins();

const PROTOCOL_API_PREFIXES = ['/api/greader.php', '/api/fever.php', '/api/pshb.php'];

function isProtocolApiPath(pathname: string): boolean {
	return PROTOCOL_API_PREFIXES.some(
		(prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
	);
}

export const handle: Handle = async ({ event, resolve }) => {
	// Enforce same-origin CSRF protection for all cookie-authenticated mutating requests
	if (
		!isProtocolApiPath(event.url.pathname) &&
		(event.request.method === 'POST' ||
			event.request.method === 'PUT' ||
			event.request.method === 'PATCH' ||
			event.request.method === 'DELETE')
	) {
		const origin = event.request.headers.get('origin');
		if (origin && origin !== event.url.origin) {
			return new Response('Cross-site request forbidden', { status: 403 });
		}
	}

	const settings = await getSystemSettings();
	event.locals.systemSettings = settings;

	const token = event.cookies.get(SESSION_COOKIE_NAME) ?? null;
	event.locals.sessionToken = token;
	event.locals.user = null;

	if (token) {
		const user = await validateSessionToken(token);
		if (user) {
			event.locals.user = user;
		} else {
			clearSessionCookie(event.cookies, event.url.protocol === 'https:');
			event.locals.sessionToken = null;
		}
	}

	const cookieLocale = event.cookies.get(LOCALE_COOKIE_NAME);
	if (event.locals.user) {
		event.locals.locale = event.locals.user.language;
	} else if (isLocale(cookieLocale)) {
		event.locals.locale = cookieLocale;
	} else {
		event.locals.locale = resolveLocaleFromHeader(
			event.request.headers.get('accept-language'),
			settings.defaultLanguage
		);
	}

	const response = await resolve(event, {
		transformPageChunk: ({ html }) =>
			html.replace('<html lang="en">', `<html lang="${event.locals.locale}">`)
	});

	// Apply baseline modern web security headers (per modern-web-guides security.md)
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set(
		'Permissions-Policy',
		'camera=(), geolocation=(), microphone=(), focus-without-user-activation=()'
	);

	if (!isProtocolApiPath(event.url.pathname)) {
		response.headers.set('X-Frame-Options', 'DENY');
		response.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
		if (!response.headers.has('Content-Security-Policy')) {
			response.headers.set(
				'Content-Security-Policy',
				"frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"
			);
		}
		if (
			!event.url.pathname.startsWith('/api/favicons/') &&
			event.url.pathname !== '/api/query.php'
		) {
			response.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
		}
	}

	return response;
};
