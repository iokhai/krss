import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { systemSettings, type SystemSettingsRow } from '#lib/server/db/schema';
import type { Locale, SystemHttpOptions, SystemLimits } from '#lib/shared/config';

export async function getSystemSettings(): Promise<SystemSettingsRow> {
	const existing = await db
		.select()
		.from(systemSettings)
		.where(eq(systemSettings.id, 1))
		.limit(1);

	if (existing[0]) {
		return existing[0];
	}

	await db.insert(systemSettings).values({ id: 1 }).onConflictDoNothing();

	const [created] = await db
		.select()
		.from(systemSettings)
		.where(eq(systemSettings.id, 1))
		.limit(1);

	return created;
}

export interface SystemSettingsPatch {
	title?: string;
	baseUrl?: string;
	defaultLanguage?: Locale;
	apiEnabled?: boolean;
	maxRegistrations?: number;
	pubsubhubbubEnabled?: boolean;
	limits?: SystemLimits;
	httpOptions?: SystemHttpOptions;
	internalHostAllowlist?: string[];
}

export async function updateSystemSettings(patch: SystemSettingsPatch): Promise<SystemSettingsRow> {
	await getSystemSettings();

	const [updated] = await db
		.update(systemSettings)
		.set({
			...patch,
			updatedAt: new Date()
		})
		.where(eq(systemSettings.id, 1))
		.returning();

	return updated;
}
