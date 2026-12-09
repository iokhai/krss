import type { RequestHandler } from './$types';
import { handleGReaderRequest } from '#lib/server/api/greader';

export const GET: RequestHandler = ({ request, url }) =>
	handleGReaderRequest(request, url, '');

export const POST: RequestHandler = ({ request, url }) =>
	handleGReaderRequest(request, url, '');

export const OPTIONS: RequestHandler = ({ request, url }) =>
	handleGReaderRequest(request, url, '');
