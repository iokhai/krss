import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listPluginsByScope, savePluginState } from '#lib/server/plugins/manager';

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const scope = url.searchParams.get('scope') === 'system' ? 'system' : 'user';
	if (scope === 'system' && !locals.user.isAdmin) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}
	const plugins = await listPluginsByScope(scope, scope === 'user' ? locals.user.id : null);
	return json({ plugins });
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = await request.json().catch(() => null);
	if (!body || typeof body.pluginId !== 'string') {
		return json({ error: 'pluginId is required' }, { status: 400 });
	}

	const scope = body.scope === 'system' ? 'system' : 'user';
	if (scope === 'system' && !locals.user.isAdmin) {
		return json({ error: 'Forbidden' }, { status: 403 });
	}

	const updated = await savePluginState(
		body.pluginId,
		scope,
		scope === 'user' ? locals.user.id : null,
		{
			enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
			config: body.config && typeof body.config === 'object' ? body.config : undefined
		}
	);

	if (!updated) return json({ error: 'Plugin not found' }, { status: 404 });
	return json({ ok: true, plugin: updated });
};
