import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { isLocale } from '#lib/i18n';
import { updateSystemSettings } from '#lib/server/settings/system';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user?.isAdmin) error(403, 'Forbidden');
	return { system: locals.systemSettings };
};

export const actions: Actions = {
	updateSystem: async ({ request, locals }) => {
		if (!locals.user?.isAdmin) error(403, 'Forbidden');

		const form = await request.formData();
		const title = String(form.get('title') ?? '').trim() || 'krss';
		const baseUrl = String(form.get('baseUrl') ?? '').trim();
		const rawDefaultLanguage = String(
			form.get('defaultLanguage') ?? locals.systemSettings.defaultLanguage
		);
		const defaultLanguage = isLocale(rawDefaultLanguage)
			? rawDefaultLanguage
			: locals.systemSettings.defaultLanguage;
		const apiEnabled = form.get('apiEnabled') === 'on';
		const maxRegistrationsRaw = Number(form.get('maxRegistrations') ?? 1);
		const maxRegistrations =
			Number.isInteger(maxRegistrationsRaw) && maxRegistrationsRaw >= 0 ? maxRegistrationsRaw : 1;

		const proxyUrl = String(form.get('proxyUrl') ?? '').trim();
		const verifyTls = form.get('verifyTls') === 'on';
		const userAgent =
			String(form.get('userAgent') ?? '').trim() || locals.systemSettings.httpOptions.userAgent;
		const allowlistRaw = String(form.get('internalHostAllowlist') ?? '');
		const internalHostAllowlist = allowlistRaw
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);

		await updateSystemSettings({
			title,
			baseUrl,
			defaultLanguage,
			apiEnabled,
			maxRegistrations,
			httpOptions: {
				proxyUrl,
				verifyTls,
				userAgent
			},
			internalHostAllowlist
		});

		return { section: 'system', saved: true };
	}
};
