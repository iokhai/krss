import { and, asc, count, eq } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { categories, shareTargets, users, type UserRow } from '#lib/server/db/schema';
import type { Locale, UserPreferences } from '#lib/shared/config';
import { computeFeverKey, hashPassword, verifyPassword } from './password';
import { toSessionUser, type SessionUser } from './session';

export interface CreateUserInput {
	username: string;
	email?: string | null;
	password: string;
	isAdmin?: boolean;
	language?: Locale;
	timezone?: string;
}

export async function countUsers(): Promise<number> {
	const [row] = await db.select({ total: count() }).from(users);
	return row?.total ?? 0;
}

export async function hasAnyUser(): Promise<boolean> {
	const existing = await db.select({ id: users.id }).from(users).limit(1);
	return existing.length > 0;
}

export async function findUserByUsername(username: string): Promise<UserRow | null> {
	const rows = await db.select().from(users).where(eq(users.username, username)).limit(1);
	return rows[0] ?? null;
}

export async function findUserById(userId: number): Promise<UserRow | null> {
	const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
	return rows[0] ?? null;
}

export async function createUser(input: CreateUserInput): Promise<SessionUser> {
	const passwordHash = await hashPassword(input.password);
	const email = input.email?.trim() || null;

	const [created] = await db
		.insert(users)
		.values({
			username: input.username.trim(),
			email,
			passwordHash,
			isAdmin: input.isAdmin ?? false,
			enabled: true,
			language: input.language ?? 'en',
			timezone: input.timezone ?? 'UTC'
		})
		.returning();

	await db
		.insert(categories)
		.values({
			userId: created.id,
			name: 'Uncategorized',
			kind: 'normal',
			position: 0
		})
		.onConflictDoNothing();

	await db.insert(shareTargets).values([
		{ userId: created.id, type: 'clipboard', name: 'Copy link', position: 0 },
		{ userId: created.id, type: 'email', name: 'Email', position: 1 }
	]);

	return toSessionUser(created);
}

export async function authenticateFormUser(
	username: string,
	password: string
): Promise<SessionUser | null> {
	const row = await findUserByUsername(username.trim());
	const valid = await verifyPassword(password, row?.passwordHash ?? null);
	if (!row || !valid || !row.enabled) {
		return null;
	}
	return toSessionUser(row);
}

export async function updateUserPassword(userId: number, newPassword: string): Promise<void> {
	const passwordHash = await hashPassword(newPassword);
	await db
		.update(users)
		.set({
			passwordHash,
			updatedAt: new Date()
		})
		.where(eq(users.id, userId));
}

export async function setUserApiPassword(
	userId: number,
	username: string,
	apiPasswordPlain: string
): Promise<{ feverKey: string }> {
	const apiPasswordHash = await hashPassword(apiPasswordPlain);
	const feverKey = computeFeverKey(username, apiPasswordPlain);

	await db
		.update(users)
		.set({
			apiPasswordHash,
			feverKey,
			updatedAt: new Date()
		})
		.where(eq(users.id, userId));

	return { feverKey };
}

export async function clearUserApiPassword(userId: number): Promise<void> {
	await db
		.update(users)
		.set({
			apiPasswordHash: null,
			feverKey: null,
			updatedAt: new Date()
		})
		.where(eq(users.id, userId));
}

export async function verifyUserApiPassword(
	username: string,
	apiPasswordPlain: string
): Promise<SessionUser | null> {
	const row = await findUserByUsername(username.trim());
	const valid = await verifyPassword(apiPasswordPlain, row?.apiPasswordHash ?? null);
	if (!row || !valid || !row.enabled) {
		return null;
	}
	return toSessionUser(row);
}

export async function findUserByFeverKey(feverKey: string): Promise<SessionUser | null> {
	const normalized = feverKey.trim().toLowerCase();
	if (!/^[0-9a-f]{32}$/.test(normalized)) {
		return null;
	}

	const rows = await db
		.select()
		.from(users)
		.where(and(eq(users.feverKey, normalized), eq(users.enabled, true)))
		.limit(1);

	return rows[0] ? toSessionUser(rows[0]) : null;
}

export async function listUsers(): Promise<SessionUser[]> {
	const rows = await db.select().from(users).orderBy(asc(users.id));
	return rows.map(toSessionUser);
}

export async function updateUserProfile(
	userId: number,
	patch: {
		email?: string | null;
		language?: Locale;
		timezone?: string;
		preferences?: UserPreferences;
	}
): Promise<SessionUser> {
	const [updated] = await db
		.update(users)
		.set({
			...patch,
			updatedAt: new Date()
		})
		.where(eq(users.id, userId))
		.returning();

	return toSessionUser(updated);
}

async function countActiveAdmins(): Promise<number> {
	const [row] = await db
		.select({ total: count() })
		.from(users)
		.where(and(eq(users.isAdmin, true), eq(users.enabled, true)));

	return row?.total ?? 0;
}

export async function updateUserAdminState(
	userId: number,
	patch: { isAdmin?: boolean; enabled?: boolean }
): Promise<{ ok: true; user: SessionUser } | { ok: false; reason: 'not_found' | 'last_admin' }> {
	const target = await findUserById(userId);
	if (!target) {
		return { ok: false, reason: 'not_found' };
	}

	const willLoseAdmin =
		target.isAdmin &&
		target.enabled &&
		(patch.isAdmin === false || patch.enabled === false);

	if (willLoseAdmin && (await countActiveAdmins()) <= 1) {
		return { ok: false, reason: 'last_admin' };
	}

	const [updated] = await db
		.update(users)
		.set({
			...patch,
			updatedAt: new Date()
		})
		.where(eq(users.id, userId))
		.returning();

	return { ok: true, user: toSessionUser(updated) };
}

export async function deleteUser(
	userId: number
): Promise<{ ok: true } | { ok: false; reason: 'not_found' | 'last_admin' }> {
	const target = await findUserById(userId);
	if (!target) {
		return { ok: false, reason: 'not_found' };
	}

	if (target.isAdmin && target.enabled && (await countActiveAdmins()) <= 1) {
		return { ok: false, reason: 'last_admin' };
	}

	await db.delete(users).where(eq(users.id, userId));
	return { ok: true };
}
