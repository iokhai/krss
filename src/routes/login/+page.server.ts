import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getMessages } from '#lib/i18n';
import { createSession, setSessionCookie } from '#lib/server/auth/session';
import { authenticateFormUser, countUsers, hasAnyUser } from '#lib/server/auth/users';

export const load: PageServerLoad = async ({ locals }) => {
	if (!(await hasAnyUser())) {
		redirect(303, '/setup');
	}
	if (locals.user) {
		redirect(303, '/');
	}

	const maxRegistrations = locals.systemSettings.maxRegistrations;
	const currentUsers = await countUsers();
	const canRegister = maxRegistrations === 0 || currentUsers < maxRegistrations;

	return { canRegister };
};

export const actions: Actions = {
	default: async ({ request, locals, cookies, url }) => {
		const t = getMessages(locals.locale);
		const form = await request.formData();
		const username = String(form.get('username') ?? '').trim();
		const password = String(form.get('password') ?? '');
		const rememberMe = form.get('rememberMe') === 'on';

		if (!username || !password) {
			return fail(400, { username, error: t.auth.invalidCredentials });
		}

		const user = await authenticateFormUser(username, password);
		if (!user) {
			return fail(403, { username, error: t.auth.invalidCredentials });
		}

		const session = await createSession(
			user.id,
			rememberMe,
			locals.systemSettings.limits.cookieDurationSeconds
		);
		setSessionCookie(
			cookies,
			session.token,
			session.expiresAt,
			rememberMe,
			url.protocol === 'https:'
		);

		redirect(303, '/');
	}
};
