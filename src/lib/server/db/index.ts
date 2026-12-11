import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

if (!process.env.DATABASE_URL) {
	try {
		process.loadEnvFile();
	} catch {
		// .env may not exist when DATABASE_URL is provided directly via environment
	}
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
	throw new Error('DATABASE_URL is not set');
}

const poolMax = Math.max(2, Number(process.env.PG_POOL_MAX ?? 5) || 5);

export const sqlClient = postgres(connectionString, {
	max: poolMax,
	idle_timeout: 15,
	max_lifetime: 1800,
	connect_timeout: 10
});

process.once('sveltekit:shutdown', () => {
	void sqlClient.end({ timeout: 5 });
});

export const db = drizzle(sqlClient, { schema });
