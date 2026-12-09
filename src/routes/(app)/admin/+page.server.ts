import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user?.isAdmin) {
		error(403, 'Forbidden');
	}
	redirect(307, '/settings/admin/system');
};
