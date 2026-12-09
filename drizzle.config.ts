import { defineConfig } from 'drizzle-kit';

try {
	process.loadEnvFile();
} catch {
	// .env may not exist when DATABASE_URL is injected via environment variables
}

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

export default defineConfig({
	schema: './src/lib/server/db/schema.ts',
	out: './drizzle',
	dialect: 'postgresql',
	dbCredentials: { url: process.env.DATABASE_URL },
	verbose: true,
	strict: true
});
