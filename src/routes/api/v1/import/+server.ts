import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { importUserJson, importUserOpml } from '#lib/server/import-export';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });

	const contentType = request.headers.get('content-type') ?? '';
	let text = '';
	let format = '';

	if (contentType.includes('multipart/form-data')) {
		const form = await request.formData();
		const file = form.get('file');
		if (!(file instanceof File)) {
			return json({ error: 'File is required' }, { status: 400 });
		}
		text = await file.text();
		format = file.name.toLowerCase().endsWith('.json') ? 'json' : 'opml';
	} else {
		const body = await request.json().catch(() => null);
		text = typeof body?.content === 'string' ? body.content : '';
		format = body?.format === 'json' ? 'json' : 'opml';
	}

	if (!text.trim()) {
		return json({ error: 'Empty import content' }, { status: 400 });
	}

	try {
		if (format === 'json' || text.trimStart().startsWith('{')) {
			const res = await importUserJson(locals.user.id, text);
			return json({ ok: true, format: 'json', ...res });
		}
		const res = await importUserOpml(locals.user.id, text);
		return json({ ok: true, format: 'opml', ...res });
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : 'Import failed' },
			{ status: 400 }
		);
	}
};
