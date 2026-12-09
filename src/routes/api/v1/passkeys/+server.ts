import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	deleteUserPasskey,
	encodePasskeyUserId,
	getWebAuthnConfig,
	listUserPasskeys,
	renameUserPasskey
} from '#lib/server/auth/passkeys';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const passkeys = await listUserPasskeys(locals.user.id);
	const { rpID } = getWebAuthnConfig(url, locals.systemSettings.title);
	return json({
		rpId: rpID,
		userId: encodePasskeyUserId(locals.user.id),
		passkeys
	});
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = (await request.json().catch(() => null)) as { id?: string; name?: string } | null;
	if (!body?.id || !body?.name?.trim()) {
		return json({ error: 'Invalid passkey rename request' }, { status: 400 });
	}
	const ok = await renameUserPasskey(locals.user.id, body.id, body.name);
	if (!ok) return json({ error: 'Passkey not found' }, { status: 404 });
	return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const id = url.searchParams.get('id');
	if (!id) return json({ error: 'Missing passkey id' }, { status: 400 });
	const ok = await deleteUserPasskey(locals.user.id, id);
	if (!ok) return json({ error: 'Passkey not found' }, { status: 404 });
	return json({ ok: true });
};
