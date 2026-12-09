import { randomBytes } from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
	type AuthenticatorTransport,
	type RegistrationResponseJSON,
	type AuthenticationResponseJSON
} from '@simplewebauthn/server';
import { and, desc, eq, lt } from 'drizzle-orm';
import { db } from '#lib/server/db';
import { passkeyChallenges, passkeys, users } from '#lib/server/db/schema';
import { createSession, setSessionCookie, type SessionUser } from './session';
import { findUserByUsername } from './users';

export const PASSKEY_CHALLENGE_COOKIE = 'krss_passkey_challenge';
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface PasskeySummary {
	id: string;
	name: string;
	deviceType: string;
	backedUp: boolean;
	transports: string[];
	lastUsedAt: string | null;
	createdAt: string;
}

export function getWebAuthnConfig(url: URL, rpName: string) {
	return {
		rpID: url.hostname,
		rpName: rpName || 'krss',
		expectedOrigin: url.origin
	};
}

export function encodePasskeyUserId(userId: number): string {
	return Buffer.from(String(userId), 'utf8').toString('base64url');
}

async function storeChallenge(
	cookies: Cookies,
	url: URL,
	challenge: string,
	type: 'registration' | 'authentication',
	userId: number | null
): Promise<void> {
	const id = randomBytes(24).toString('base64url');
	const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);

	await db.insert(passkeyChallenges).values({
		id,
		challenge,
		type,
		userId,
		expiresAt
	});

	cookies.set(PASSKEY_CHALLENGE_COOKIE, id, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: url.protocol === 'https:',
		maxAge: Math.floor(CHALLENGE_TTL_MS / 1000)
	});
}

async function consumeChallenge(
	cookies: Cookies,
	url: URL,
	expectedType: 'registration' | 'authentication',
	expectedUserId: number | null
): Promise<string | null> {
	const id = cookies.get(PASSKEY_CHALLENGE_COOKIE);
	cookies.delete(PASSKEY_CHALLENGE_COOKIE, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: url.protocol === 'https:'
	});

	if (!id) return null;

	const [row] = await db
		.delete(passkeyChallenges)
		.where(eq(passkeyChallenges.id, id))
		.returning();

	if (!row) return null;
	if (row.type !== expectedType) return null;
	if (row.expiresAt.getTime() <= Date.now()) return null;
	if (expectedUserId !== null && row.userId !== expectedUserId) return null;

	return row.challenge;
}

export async function listUserPasskeys(userId: number): Promise<PasskeySummary[]> {
	const rows = await db
		.select()
		.from(passkeys)
		.where(eq(passkeys.userId, userId))
		.orderBy(desc(passkeys.createdAt));

	return rows.map((r) => ({
		id: r.id,
		name: r.name,
		deviceType: r.deviceType,
		backedUp: r.backedUp,
		transports: r.transports,
		lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
		createdAt: r.createdAt.toISOString()
	}));
}

export async function beginPasskeyRegistration(
	user: SessionUser,
	url: URL,
	rpName: string,
	cookies: Cookies
) {
	const { rpID, rpName: effectiveRpName } = getWebAuthnConfig(url, rpName);
	const existing = await db
		.select({ id: passkeys.id, transports: passkeys.transports })
		.from(passkeys)
		.where(eq(passkeys.userId, user.id));

	const options = await generateRegistrationOptions({
		rpName: effectiveRpName,
		rpID,
		userName: user.username,
		userDisplayName: user.username,
		userID: new TextEncoder().encode(String(user.id)),
		attestationType: 'none',
		excludeCredentials: existing.map((cred) => ({
			id: cred.id,
			transports: cred.transports as AuthenticatorTransport[]
		})),
		authenticatorSelection: {
			residentKey: 'preferred',
			userVerification: 'preferred'
		}
	});

	await storeChallenge(cookies, url, options.challenge, 'registration', user.id);
	return options;
}

export async function finishPasskeyRegistration(
	user: SessionUser,
	response: RegistrationResponseJSON,
	rawName: string | undefined,
	url: URL,
	rpName: string,
	cookies: Cookies
): Promise<PasskeySummary> {
	const expectedChallenge = await consumeChallenge(cookies, url, 'registration', user.id);
	if (!expectedChallenge) {
		throw new Error('Passkey challenge expired or missing');
	}

	const { rpID, expectedOrigin } = getWebAuthnConfig(url, rpName);
	const verification = await verifyRegistrationResponse({
		response,
		expectedChallenge,
		expectedOrigin,
		expectedRPID: rpID,
		requireUserVerification: false
	});

	if (!verification.verified || !verification.registrationInfo) {
		throw new Error('Passkey registration verification failed');
	}

	const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
	const transports = response.response.transports ?? [];

	const existingCount = (await listUserPasskeys(user.id)).length;
	const name = rawName?.trim() || `Passkey ${existingCount + 1}`;

	const [created] = await db
		.insert(passkeys)
		.values({
			id: credential.id,
			userId: user.id,
			name,
			publicKey: Buffer.from(credential.publicKey),
			counter: credential.counter,
			deviceType: credentialDeviceType,
			backedUp: credentialBackedUp,
			transports
		})
		.returning();

	return {
		id: created.id,
		name: created.name,
		deviceType: created.deviceType,
		backedUp: created.backedUp,
		transports: created.transports,
		lastUsedAt: null,
		createdAt: created.createdAt.toISOString()
	};
}

export async function beginPasskeyAuthentication(
	username: string | undefined,
	url: URL,
	cookies: Cookies
) {
	const { rpID } = getWebAuthnConfig(url, 'krss');
	let allowCredentials: Array<{ id: string; transports?: AuthenticatorTransport[] }> = [];

	const trimmedUser = username?.trim();
	if (trimmedUser) {
		const user = await findUserByUsername(trimmedUser);
		if (user && user.enabled) {
			const creds = await db
				.select({ id: passkeys.id, transports: passkeys.transports })
				.from(passkeys)
				.where(eq(passkeys.userId, user.id));
			allowCredentials = creds.map((c) => ({
				id: c.id,
				transports: c.transports as AuthenticatorTransport[]
			}));
		}
	}

	const options = await generateAuthenticationOptions({
		rpID,
		userVerification: 'preferred',
		...(allowCredentials.length > 0 ? { allowCredentials } : {})
	});

	await storeChallenge(cookies, url, options.challenge, 'authentication', null);
	return options;
}

export async function finishPasskeyAuthentication(
	response: AuthenticationResponseJSON,
	rememberMe: boolean,
	cookieDurationSeconds: number,
	url: URL,
	cookies: Cookies
): Promise<{ username: string }> {
	const expectedChallenge = await consumeChallenge(cookies, url, 'authentication', null);
	if (!expectedChallenge) {
		throw new Error('Passkey challenge expired or missing');
	}

	const rows = await db
		.select({ passkey: passkeys, user: users })
		.from(passkeys)
		.innerJoin(users, eq(passkeys.userId, users.id))
		.where(eq(passkeys.id, response.id))
		.limit(1);

	const record = rows[0];
	if (!record || !record.user.enabled) {
		const { rpID } = getWebAuthnConfig(url, 'krss');
		const err = new Error('Passkey not recognized') as Error & {
			unknownCredential?: { rpId: string; credentialId: string };
		};
		err.unknownCredential = { rpId: rpID, credentialId: response.id };
		throw err;
	}

	const { rpID, expectedOrigin } = getWebAuthnConfig(url, 'krss');
	const verification = await verifyAuthenticationResponse({
		response,
		expectedChallenge,
		expectedOrigin,
		expectedRPID: rpID,
		credential: {
			id: record.passkey.id,
			publicKey: new Uint8Array(record.passkey.publicKey),
			counter: record.passkey.counter,
			transports: record.passkey.transports as AuthenticatorTransport[]
		},
		requireUserVerification: false
	});

	if (!verification.verified) {
		throw new Error('Passkey verification failed');
	}

	await db
		.update(passkeys)
		.set({
			counter: verification.authenticationInfo.newCounter,
			backedUp: verification.authenticationInfo.credentialBackedUp,
			lastUsedAt: new Date()
		})
		.where(eq(passkeys.id, record.passkey.id));

	const session = await createSession(record.user.id, rememberMe, cookieDurationSeconds);
	setSessionCookie(
		cookies,
		session.token,
		session.expiresAt,
		rememberMe,
		url.protocol === 'https:'
	);

	return { username: record.user.username };
}

export async function renameUserPasskey(
	userId: number,
	passkeyId: string,
	name: string
): Promise<boolean> {
	const trimmed = name.trim();
	if (!trimmed) return false;
	const updated = await db
		.update(passkeys)
		.set({ name: trimmed })
		.where(and(eq(passkeys.id, passkeyId), eq(passkeys.userId, userId)))
		.returning({ id: passkeys.id });
	return updated.length > 0;
}

export async function deleteUserPasskey(userId: number, passkeyId: string): Promise<boolean> {
	const deleted = await db
		.delete(passkeys)
		.where(and(eq(passkeys.id, passkeyId), eq(passkeys.userId, userId)))
		.returning({ id: passkeys.id });
	return deleted.length > 0;
}

export async function cleanupExpiredPasskeyChallenges(): Promise<void> {
	await db.delete(passkeyChallenges).where(lt(passkeyChallenges.expiresAt, new Date()));
}
