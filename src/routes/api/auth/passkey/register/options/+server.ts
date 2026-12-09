import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { beginPasskeyRegistration } from '#lib/server/auth/passkeys';

export const POST: RequestHandler = async ({ locals, url, cookies }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	try {
		const options = await beginPasskeyRegistration(
			locals.user,
			url,
			locals.systemSettings.title,
			cookies
		);
		return json({ options });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Failed to start registration' },
			{ status: 400 }
		);
	}
};
