import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { hasAnyUser } from '#lib/server/auth/users';

export const load: LayoutServerLoad = async ({ locals }) => {
	if (!locals.user) {
		if (!(await hasAnyUser())) {
			redirect(303, '/setup');
		}
		redirect(303, '/login');
	}

	return {
		user: locals.user,
		apiEnabled: locals.systemSettings.apiEnabled,
		baseUrl: locals.systemSettings.baseUrl
	};
};
