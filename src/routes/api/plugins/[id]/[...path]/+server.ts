import type { RequestHandler } from './$types';
import { dispatchPluginRoute } from '#lib/server/plugins/manager';

export const GET: RequestHandler = ({ locals, params, request, url }) =>
	dispatchPluginRoute(params.id, params.path, request, url, locals.user?.id ?? null);

export const POST: RequestHandler = ({ locals, params, request, url }) =>
	dispatchPluginRoute(params.id, params.path, request, url, locals.user?.id ?? null);
