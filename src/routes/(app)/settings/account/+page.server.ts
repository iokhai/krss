import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getMessages } from '#lib/i18n';
import {
	encodePasskeyUserId,
	getWebAuthnConfig,
	listUserPasskeys
} from '#lib/server/auth/passkeys';
import { verifyPassword } from '#lib/server/auth/password';
import { findUserById, updateUserPassword, updateUserProfile } from '#lib/server/auth/users';
import { passwordSchema } from '#lib/shared/config';

export const load: PageServerLoad = async ({ locals, url, parent }) => {
	const { user } = await parent();
	const passkeys = await listUserPasskeys(user.id);
	const { rpID } = getWebAuthnConfig(url, locals.systemSettings.title);
	return {
		passkeys,
		passkeyRpId: rpID,
		passkeyUserId: encodePasskeyUserId(user.id)
	};
};

export const actions: Actions = {
	email: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
		const user = locals.user;
		const form = await request.formData();
		const email = String(form.get('email') ?? '').trim();
		await updateUserProfile(user.id, { email: email || null });
		return { section: 'email', saved: true };
	},

	password: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
		const user = locals.user;
		const t = getMessages(locals.locale);
		const form = await request.formData();
		const currentPassword = String(form.get('currentPassword') ?? '');
		const newPassword = String(form.get('newPassword') ?? '');
		const confirmPassword = String(form.get('confirmPassword') ?? '');

		const row = await findUserById(user.id);
		if (!row || !(await verifyPassword(currentPassword, row.passwordHash))) {
			return fail(400, { section: 'password', error: t.settings.wrongCurrentPassword });
		}
		if (!passwordSchema.safeParse(newPassword).success) {
			return fail(400, { section: 'password', error: t.auth.passwordTooShort });
		}
		if (newPassword !== confirmPassword) {
			return fail(400, { section: 'password', error: t.auth.passwordMismatch });
		}

		await updateUserPassword(user.id, newPassword);
		return { section: 'password', saved: true };
	}
};
