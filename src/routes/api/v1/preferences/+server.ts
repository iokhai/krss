import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isLocale, LOCALE_COOKIE_NAME } from '#lib/i18n';
import { updateUserProfile } from '#lib/server/auth/users';
import type { UserPreferences } from '#lib/shared/config';

const VALID_THEMES = new Set(['system', 'light', 'dark']);
const VALID_WIDTHS = new Set(['thin', 'medium', 'large', 'full']);
const VALID_SORTS = new Set(['id', 'date', 'title', 'link', 'feed', 'category', 'length', 'rand']);
const VALID_SORT_ORDERS = new Set(['DESC', 'ASC']);
const VALID_UNREAD_COUNTS = new Set(['all', 'important', 'none']);

export const PATCH: RequestHandler = async ({ locals, request, cookies, url }) => {
	if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') {
		return json({ error: 'Invalid preferences' }, { status: 400 });
	}

	const { language: rawLanguage, timezone: rawTimezone, email: rawEmail, ...prefPatch } = body as Record<
		string,
		unknown
	>;

	const current = locals.user.preferences;
	const nextPrefs: UserPreferences = {
		...current,
		paneWidths: {
			...current.paneWidths,
			...(typeof prefPatch.paneWidths === 'object' && prefPatch.paneWidths
				? (prefPatch.paneWidths as Partial<UserPreferences['paneWidths']>)
				: {})
		},
		archiving: {
			...current.archiving,
			...(typeof prefPatch.archiving === 'object' && prefPatch.archiving
				? (prefPatch.archiving as Partial<UserPreferences['archiving']>)
				: {})
		},
		markWhen: {
			...current.markWhen,
			...(typeof prefPatch.markWhen === 'object' && prefPatch.markWhen
				? (prefPatch.markWhen as Partial<UserPreferences['markWhen']>)
				: {})
		},
		shortcuts: {
			...current.shortcuts,
			...(typeof prefPatch.shortcuts === 'object' && prefPatch.shortcuts
				? (prefPatch.shortcuts as Record<string, string>)
				: {})
		}
	};

	if (typeof prefPatch.theme === 'string' && VALID_THEMES.has(prefPatch.theme)) {
		nextPrefs.theme = prefPatch.theme as UserPreferences['theme'];
	}
	if (typeof prefPatch.contentWidth === 'string' && VALID_WIDTHS.has(prefPatch.contentWidth)) {
		nextPrefs.contentWidth = prefPatch.contentWidth as UserPreferences['contentWidth'];
	}
	if (typeof prefPatch.sort === 'string' && VALID_SORTS.has(prefPatch.sort)) {
		nextPrefs.sort = prefPatch.sort as UserPreferences['sort'];
	}
	if (typeof prefPatch.sortOrder === 'string' && VALID_SORT_ORDERS.has(prefPatch.sortOrder)) {
		nextPrefs.sortOrder = prefPatch.sortOrder as UserPreferences['sortOrder'];
	}
	if (
		typeof prefPatch.showUnreadCount === 'string' &&
		VALID_UNREAD_COUNTS.has(prefPatch.showUnreadCount)
	) {
		nextPrefs.showUnreadCount = prefPatch.showUnreadCount as UserPreferences['showUnreadCount'];
	}
	if (typeof prefPatch.postsPerPage === 'number' && Number.isFinite(prefPatch.postsPerPage)) {
		nextPrefs.postsPerPage = Math.max(10, Math.min(200, Math.round(prefPatch.postsPerPage)));
	}
	if (typeof prefPatch.ttlDefault === 'number' && Number.isFinite(prefPatch.ttlDefault)) {
		nextPrefs.ttlDefault = Math.max(300, Math.min(604_800, Math.round(prefPatch.ttlDefault)));
	}
	if (typeof prefPatch.hideReadFeeds === 'boolean') nextPrefs.hideReadFeeds = prefPatch.hideReadFeeds;
	if (typeof prefPatch.showFavicons === 'boolean') nextPrefs.showFavicons = prefPatch.showFavicons;
	if (typeof prefPatch.showSummary === 'boolean') nextPrefs.showSummary = prefPatch.showSummary;
	if (typeof prefPatch.showThumbnails === 'boolean') nextPrefs.showThumbnails = prefPatch.showThumbnails;
	if (typeof prefPatch.markUpdatedArticleUnread === 'boolean') {
		nextPrefs.markUpdatedArticleUnread = prefPatch.markUpdatedArticleUnread;
	}

	nextPrefs.archiving.keepMax = Math.max(0, Math.round(Number(nextPrefs.archiving.keepMax) || 0));
	nextPrefs.archiving.keepMin = Math.max(0, Math.round(Number(nextPrefs.archiving.keepMin) || 0));
	if (typeof nextPrefs.archiving.keepPeriod !== 'string' || !nextPrefs.archiving.keepPeriod.trim()) {
		nextPrefs.archiving.keepPeriod = 'P3M';
	}

	const updateInput: Parameters<typeof updateUserProfile>[1] = { preferences: nextPrefs };

	if (typeof rawLanguage === 'string' && isLocale(rawLanguage)) {
		updateInput.language = rawLanguage;
		cookies.set(LOCALE_COOKIE_NAME, rawLanguage, {
			path: '/',
			httpOnly: false,
			sameSite: 'lax',
			secure: url.protocol === 'https:',
			maxAge: 365 * 24 * 60 * 60
		});
	}

	if (typeof rawTimezone === 'string' && rawTimezone.trim()) {
		updateInput.timezone = rawTimezone.trim();
	}

	if (rawEmail === null || typeof rawEmail === 'string') {
		const trimmed = typeof rawEmail === 'string' ? rawEmail.trim() : '';
		updateInput.email = trimmed || null;
	}

	const updated = await updateUserProfile(locals.user.id, updateInput);
	return json({
		ok: true,
		language: updated.language,
		timezone: updated.timezone,
		email: updated.email,
		preferences: updated.preferences
	});
};
