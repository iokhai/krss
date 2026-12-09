import type { Cookies } from '@sveltejs/kit';
import { eq, lt } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { sessions, users, type UserRow } from '#lib/server/db/schema';
import { generateSessionToken, hashSessionToken } from './password';

export const SESSION_COOKIE_NAME = 'krss_session';

const DEFAULT_SHORT_SESSION_MS = 24 * 60 * 60 * 1000; // 1 day
const ACTIVITY_TOUCH_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

export type SessionUser = Pick<
	UserRow,
	| 'id'
	| 'username'
	| 'email'
	| 'isAdmin'
	| 'enabled'
	| 'language'
	| 'timezone'
	| 'preferences'
	| 'lastActiveAt'
	| 'createdAt'
> & {
	hasApiPassword: boolean;
};

export function toSessionUser(row: UserRow): SessionUser {
	return {
		id: row.id,
		username: row.username,
		email: row.email,
		isAdmin: row.isAdmin,
		enabled: row.enabled,
		language: row.language,
		timezone: row.timezone,
		preferences: row.preferences,
		lastActiveAt: row.lastActiveAt,
		createdAt: row.createdAt,
		hasApiPassword: row.apiPasswordHash !== null
	};
}

export async function createSession(
	userId: number,
	rememberMe: boolean,
	cookieDurationSeconds: number
): Promise<{ token: string; expiresAt: Date }> {
	const token = generateSessionToken();
	const tokenHash = hashSessionToken(token);
	const durationMs = rememberMe ? cookieDurationSeconds * 1000 : DEFAULT_SHORT_SESSION_MS;
	const expiresAt = new Date(Date.now() + durationMs);

	await db.insert(sessions).values({
		tokenHash,
		userId,
		expiresAt
	});

	await db
		.update(users)
		.set({ lastActiveAt: new Date() })
		.where(eq(users.id, userId));

	return { token, expiresAt };
}

export async function validateSessionToken(token: string): Promise<SessionUser | null> {
	const tokenHash = hashSessionToken(token);
	const rows = await db
		.select({
			session: sessions,
			user: users
		})
		.from(sessions)
		.innerJoin(users, eq(sessions.userId, users.id))
		.where(eq(sessions.tokenHash, tokenHash))
		.limit(1);

	const record = rows[0];
	if (!record) {
		return null;
	}

	const now = Date.now();
	if (record.session.expiresAt.getTime() <= now || !record.user.enabled) {
		await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
		return null;
	}

	const lastActiveMs = record.user.lastActiveAt?.getTime() ?? 0;
	if (now - lastActiveMs >= ACTIVITY_TOUCH_INTERVAL_MS) {
		await db
			.update(users)
			.set({ lastActiveAt: new Date(now) })
			.where(eq(users.id, record.user.id));
	}

	return toSessionUser(record.user);
}

export async function invalidateSession(token: string): Promise<void> {
	const tokenHash = hashSessionToken(token);
	await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function invalidateAllUserSessions(userId: number): Promise<void> {
	await db.delete(sessions).where(eq(sessions.userId, userId));
}

export async function cleanupExpiredSessions(): Promise<void> {
	await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
}

export function setSessionCookie(
	cookies: Cookies,
	token: string,
	expiresAt: Date,
	rememberMe: boolean,
	secure: boolean
): void {
	cookies.set(SESSION_COOKIE_NAME, token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure,
		expires: rememberMe ? expiresAt : undefined
	});
}

export function clearSessionCookie(cookies: Cookies, secure: boolean): void {
	cookies.delete(SESSION_COOKIE_NAME, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure
	});
}
