import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';

function scryptAsync(
	password: string,
	salt: string,
	keylen: number,
	options: { N: number; r: number; p: number }
): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		scryptCallback(password, salt, keylen, options, (err, derivedKey) => {
			if (err) reject(err);
			else resolve(derivedKey);
		});
	});
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

// Precomputed dummy hash used when a username is not found so login latency stays constant.
const DUMMY_PASSWORD_HASH =
	'scrypt$16384$8$1$00000000000000000000000000000000$' + '00'.repeat(KEY_LENGTH);

export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(SALT_BYTES).toString('hex');
	const derived = await scryptAsync(password, salt, KEY_LENGTH, {
		N: SCRYPT_N,
		r: SCRYPT_R,
		p: SCRYPT_P
	});

	return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string | null): Promise<boolean> {
	const candidate = storedHash ?? DUMMY_PASSWORD_HASH;
	const parts = candidate.split('$');
	if (parts.length !== 6 || parts[0] !== 'scrypt') {
		return false;
	}

	const cost = Number(parts[1]);
	const blockSize = Number(parts[2]);
	const parallelization = Number(parts[3]);
	const salt = parts[4];
	const expectedHex = parts[5];

	if (!Number.isInteger(cost) || !Number.isInteger(blockSize) || !Number.isInteger(parallelization)) {
		return false;
	}

	const expected = Buffer.from(expectedHex, 'hex');
	const derived = await scryptAsync(password, salt, expected.length, {
		N: cost,
		r: blockSize,
		p: parallelization
	});

	if (derived.length !== expected.length) {
		return false;
	}

	const matches = timingSafeEqual(derived, expected);
	return storedHash !== null && matches;
}

export function computeFeverKey(username: string, apiPasswordPlain: string): string {
	return createHash('md5').update(`${username}:${apiPasswordPlain}`).digest('hex').toLowerCase();
}

export function hashSessionToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

export function generateSessionToken(): string {
	return randomBytes(32).toString('base64url');
}
