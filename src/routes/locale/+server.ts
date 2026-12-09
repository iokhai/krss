import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isLocale, LOCALE_COOKIE_NAME } from '#lib/i18n';
import { updateUserProfile } from '#lib/server/auth/users';

export const POST: RequestHandler = async ({ request, cookies, locals, url }) => {
	const body = await request.json().catch(() => null);
	const locale = typeof body?.locale === 'string' ? body.locale : null;

	if (!isLocale(locale)) {
		return json({ error: 'Unsupported locale' }, { status: 400 });
	}

	cookies.set(LOCALE_COOKIE_NAME, locale, {
		path: '/',
		httpOnly: false,
		sameSite: 'lax',
		secure: url.protocol === 'https:',
		maxAge: 365 * 24 * 60 * 60
	});

	if (locals.user) {
		await updateUserProfile(locals.user.id, { language: locale });
	}

	return json({ ok: true, locale });
};
