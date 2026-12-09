import type { SessionUser } from '#lib/server/auth/session';
import type { SystemSettingsRow } from '#lib/server/db/schema';
import type { Locale } from '#lib/shared/config';

declare global {
	namespace App {
		interface Locals {
			user: SessionUser | null;
			sessionToken: string | null;
			locale: Locale;
			systemSettings: SystemSettingsRow;
		}
	}
}

export {};
