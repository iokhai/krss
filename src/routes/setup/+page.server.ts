import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getMessages } from '#lib/i18n';
import { createSession, setSessionCookie } from '#lib/server/auth/session';
import { createUser, hasAnyUser } from '#lib/server/auth/users';
import { updateSystemSettings } from '#lib/server/settings/system';
import { passwordSchema, usernameSchema } from '#lib/shared/config';

export const load: PageServerLoad = async () => {
	if (await hasAnyUser()) {
		redirect(303, '/login');
	}
	return {};
};

export const actions: Actions = {
	default: async ({ request, locals, cookies, url }) => {
		if (await hasAnyUser()) {
			redirect(303, '/login');
		}

		const t = getMessages(locals.locale);
		const form = await request.formData();
		const username = String(form.get('username') ?? '').trim();
		const email = String(form.get('email') ?? '').trim();
		const password = String(form.get('password') ?? '');
		const confirmPassword = String(form.get('confirmPassword') ?? '');

		if (!usernameSchema.safeParse(username).success) {
			return fail(400, { username, email, error: t.auth.invalidUsername });
		}
		if (!passwordSchema.safeParse(password).success) {
			return fail(400, { username, email, error: t.auth.passwordTooShort });
		}
		if (password !== confirmPassword) {
			return fail(400, { username, email, error: t.auth.passwordMismatch });
		}

		const admin = await createUser({
			username,
			email: email || null,
			password,
			isAdmin: true,
			language: locals.locale
		});

		await updateSystemSettings({ defaultLanguage: locals.locale });

		const session = await createSession(
			admin.id,
			true,
			locals.systemSettings.limits.cookieDurationSeconds
		);
		setSessionCookie(cookies, session.token, session.expiresAt, true, url.protocol === 'https:');

		redirect(303, '/');
	}
};
