import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { finishPasskeyAuthentication } from '#lib/server/auth/passkeys';

export const POST: RequestHandler = async ({ locals, request, url, cookies }) => {
	const body = (await request.json().catch(() => null)) as {
		response?: AuthenticationResponseJSON;
		rememberMe?: boolean;
	} | null;
	if (!body?.response) {
		return json({ error: 'Missing authentication response' }, { status: 400 });
	}

	try {
		const result = await finishPasskeyAuthentication(
			body.response,
			body.rememberMe !== false,
			locals.systemSettings.limits.cookieDurationSeconds,
			url,
			cookies
		);
		return json({ ok: true, username: result.username });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Passkey sign-in failed' },
			{ status: 401 }
		);
	}
};
