import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { beginPasskeyAuthentication } from '#lib/server/auth/passkeys';

export const POST: RequestHandler = async ({ request, url, cookies }) => {
	const body = (await request.json().catch(() => ({}))) as { username?: string };
	try {
		const options = await beginPasskeyAuthentication(body?.username, url, cookies);
		return json({ options });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Failed to start authentication' },
			{ status: 400 }
		);
	}
};
