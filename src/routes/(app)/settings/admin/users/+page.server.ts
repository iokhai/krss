import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getMessages } from '#lib/i18n';
import {
	createUser,
	deleteUser,
	findUserByUsername,
	listUsers,
	updateUserAdminState
} from '#lib/server/auth/users';
import { passwordSchema, usernameSchema } from '#lib/shared/config';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user?.isAdmin) error(403, 'Forbidden');
	const users = await listUsers();
	return { users };
};

export const actions: Actions = {
	createUser: async ({ request, locals }) => {
		if (!locals.user?.isAdmin) error(403, 'Forbidden');

		const t = getMessages(locals.locale);
		const form = await request.formData();
		const username = String(form.get('username') ?? '').trim();
		const email = String(form.get('email') ?? '').trim();
		const password = String(form.get('password') ?? '');
		const isAdmin = form.get('isAdmin') === 'on';

		if (!usernameSchema.safeParse(username).success) {
			return fail(400, { section: 'createUser', error: t.auth.invalidUsername });
		}
		if (!passwordSchema.safeParse(password).success) {
			return fail(400, { section: 'createUser', error: t.auth.passwordTooShort });
		}
		if (await findUserByUsername(username)) {
			return fail(409, { section: 'createUser', error: t.auth.usernameTaken });
		}

		await createUser({
			username,
			email: email || null,
			password,
			isAdmin,
			language: locals.systemSettings.defaultLanguage
		});

		return { section: 'createUser', created: true };
	},

	toggleAdmin: async ({ request, locals }) => {
		if (!locals.user?.isAdmin) error(403, 'Forbidden');

		const t = getMessages(locals.locale);
		const form = await request.formData();
		const userId = Number(form.get('userId'));
		const nextAdmin = form.get('nextValue') === 'true';

		const result = await updateUserAdminState(userId, { isAdmin: nextAdmin });
		if (!result.ok) {
			return fail(400, { section: 'users', error: t.admin.cannotRemoveLastAdmin });
		}
		return { section: 'users', updated: true };
	},

	toggleEnabled: async ({ request, locals }) => {
		if (!locals.user?.isAdmin) error(403, 'Forbidden');

		const t = getMessages(locals.locale);
		const form = await request.formData();
		const userId = Number(form.get('userId'));
		const nextEnabled = form.get('nextValue') === 'true';

		const result = await updateUserAdminState(userId, { enabled: nextEnabled });
		if (!result.ok) {
			return fail(400, { section: 'users', error: t.admin.cannotRemoveLastAdmin });
		}
		return { section: 'users', updated: true };
	},

	deleteUser: async ({ request, locals }) => {
		if (!locals.user?.isAdmin) error(403, 'Forbidden');

		const t = getMessages(locals.locale);
		const form = await request.formData();
		const userId = Number(form.get('userId'));

		const result = await deleteUser(userId);
		if (!result.ok) {
			return fail(400, { section: 'users', error: t.admin.cannotRemoveLastAdmin });
		}
		return { section: 'users', deleted: true };
	}
};
