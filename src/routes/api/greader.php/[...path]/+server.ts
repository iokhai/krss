import type { RequestHandler } from './$types';
import { handleGReaderRequest } from '#lib/server/api/greader';

export const GET: RequestHandler = ({ request, url, params }) =>
	handleGReaderRequest(request, url, params.path);

export const POST: RequestHandler = ({ request, url, params }) =>
	handleGReaderRequest(request, url, params.path);

export const OPTIONS: RequestHandler = ({ request, url, params }) =>
	handleGReaderRequest(request, url, params.path);
