import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getMessages } from '#lib/i18n';
import { clearUserApiPassword, setUserApiPassword } from '#lib/server/auth/users';
import { apiPasswordSchema } from '#lib/shared/config';

export const load: PageServerLoad = async ({ locals, url }) => {
	const origin = locals.systemSettings.baseUrl.replace(/\/+$/, '') || url.origin;
	return {
		greaderUrl: `${origin}/api/greader.php`,
		feverUrl: `${origin}/api/fever.php`
	};
};

export const actions: Actions = {
	setApiPassword: async ({ request, locals }) => {
		if (!locals.user) redirect(303, '/login');
		const user = locals.user;
		const t = getMessages(locals.locale);
		const form = await request.formData();
		const apiPassword = String(form.get('apiPassword') ?? '');

		if (!apiPasswordSchema.safeParse(apiPassword).success) {
			return fail(400, { section: 'api', error: t.auth.passwordTooShort });
		}

		await setUserApiPassword(user.id, user.username, apiPassword);
		return { section: 'api', saved: true };
	},

	clearApiPassword: async ({ locals }) => {
		if (!locals.user) redirect(303, '/login');
		const user = locals.user;
		await clearUserApiPassword(user.id);
		return { section: 'api', cleared: true };
	}
};
