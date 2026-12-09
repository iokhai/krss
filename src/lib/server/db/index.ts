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

export const sqlClient = postgres(connectionString, {
	max: 10,
	idle_timeout: 20,
	connect_timeout: 10
});

process.once('sveltekit:shutdown', () => {
	void sqlClient.end({ timeout: 5 });
});

export const db = drizzle(sqlClient, { schema });
