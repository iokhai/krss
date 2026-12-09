import { invalidateAll } from '$app/navigation';
import type { Locale, UserPreferences } from '#lib/shared/config';

export interface PreferencesPatch {
	language?: Locale;
	timezone?: string;
	email?: string | null;
	theme?: UserPreferences['theme'];
	contentWidth?: UserPreferences['contentWidth'];
	postsPerPage?: number;
	ttlDefault?: number;
	sort?: UserPreferences['sort'];
	sortOrder?: UserPreferences['sortOrder'];
	showUnreadCount?: UserPreferences['showUnreadCount'];
	hideReadFeeds?: boolean;
	showFavicons?: boolean;
	showSummary?: boolean;
	showThumbnails?: boolean;
	markUpdatedArticleUnread?: boolean;
	archiving?: Partial<UserPreferences['archiving']>;
	markWhen?: Partial<UserPreferences['markWhen']>;
}

export function applyThemeImmediately(theme: UserPreferences['theme']) {
	const root = document.documentElement;
	const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
	const dark = theme === 'dark' || (theme === 'system' && prefersDark);
	root.classList.toggle('dark', dark);
	root.style.colorScheme = theme === 'system' ? 'light dark' : theme;
}

export async function patchPreferences(patch: PreferencesPatch): Promise<boolean> {
	if (patch.theme) {
		applyThemeImmediately(patch.theme);
	}
	const res = await fetch('/api/v1/preferences', {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(patch)
	});
	if (!res.ok) return false;
	await invalidateAll();
	return true;
}
