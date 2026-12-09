import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { finishPasskeyRegistration } from '#lib/server/auth/passkeys';

export const POST: RequestHandler = async ({ locals, request, url, cookies }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = (await request.json().catch(() => null)) as {
		response?: RegistrationResponseJSON;
		name?: string;
	} | null;
	if (!body?.response) {
		return json({ error: 'Missing registration response' }, { status: 400 });
	}

	try {
		const passkey = await finishPasskeyRegistration(
			locals.user,
			body.response,
			body.name,
			url,
			locals.systemSettings.title,
			cookies
		);
		return json({ ok: true, passkey });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Passkey registration failed' },
			{ status: 400 }
		);
	}
};
