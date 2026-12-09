import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getMessages } from '#lib/i18n';
import { createSession, setSessionCookie } from '#lib/server/auth/session';
import { countUsers, createUser, findUserByUsername, hasAnyUser } from '#lib/server/auth/users';
import { passwordSchema, usernameSchema } from '#lib/shared/config';

async function isRegistrationOpen(maxRegistrations: number): Promise<boolean> {
	if (maxRegistrations === 0) return true;
	const current = await countUsers();
	return current < maxRegistrations;
}

export const load: PageServerLoad = async ({ locals }) => {
	if (!(await hasAnyUser())) {
		redirect(303, '/setup');
	}
	if (locals.user) {
		redirect(303, '/');
	}
	const open = await isRegistrationOpen(locals.systemSettings.maxRegistrations);
	if (!open) {
		redirect(303, '/login');
	}
	return {};
};

export const actions: Actions = {
	default: async ({ request, locals, cookies, url }) => {
		const t = getMessages(locals.locale);
		if (!(await isRegistrationOpen(locals.systemSettings.maxRegistrations))) {
			return fail(403, { username: '', email: '', error: t.auth.registrationClosed });
		}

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
		if (await findUserByUsername(username)) {
			return fail(409, { username, email, error: t.auth.usernameTaken });
		}

		const user = await createUser({
			username,
			email: email || null,
			password,
			isAdmin: false,
			language: locals.locale
		});

		const session = await createSession(
			user.id,
			true,
			locals.systemSettings.limits.cookieDurationSeconds
		);
		setSessionCookie(cookies, session.token, session.expiresAt, true, url.protocol === 'https:');

		redirect(303, '/');
	}
};
