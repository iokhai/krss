#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { Command } from 'commander';
import { sql } from 'drizzle-orm';
import {
	createUser,
	deleteUser,
	findUserByUsername,
	listUsers,
	setUserApiPassword,
	updateUserAdminState,
	updateUserPassword
} from '#lib/server/auth/users';
import { db, sqlClient } from '#lib/server/db';
import { purgeUserArchive, refreshFeed, refreshUserFeeds } from '#lib/server/feeds/service';
import { exportUserJson, exportUserOpml, importUserJson, importUserOpml } from '#lib/server/import-export';
import { runScheduledFeedTick } from '#lib/server/scheduler';

const program = new Command();
program.name('krss').description('krss RSS aggregator CLI').version('0.1.0');

program
	.command('health')
	.description('Verify database connectivity')
	.action(async () => {
		const res = await db.execute<{ now: Date; version: string }>(
			sql`SELECT now() AS now, version() AS version`
		);
		const row = [...res][0];
		console.log(`OK ${row.version}`);
	});

const userCmd = program.command('user').description('Manage users');

userCmd
	.command('list')
	.description('List all users')
	.action(async () => {
		const rows = await listUsers();
		for (const u of rows) {
			console.log(
				`${u.id}\t${u.username}\tadmin=${u.isAdmin}\tenabled=${u.enabled}\tapi=${u.hasApiPassword}`
			);
		}
	});

userCmd
	.command('create <username>')
	.description('Create a new user')
	.requiredOption('-p, --password <password>', 'Login password')
	.option('-e, --email <email>', 'Email address')
	.option('--admin', 'Grant administrator privileges', false)
	.option('--api-password <password>', 'Set independent API password')
	.action(async (username: string, opts) => {
		const created = await createUser({
			username,
			email: opts.email ?? null,
			password: opts.password,
			isAdmin: Boolean(opts.admin)
		});
		if (opts.apiPassword) {
			await setUserApiPassword(created.id, created.username, opts.apiPassword);
		}
		console.log(`Created user ${created.username} (id=${created.id})`);
	});

userCmd
	.command('update <username>')
	.description('Update user credentials or flags')
	.option('-p, --password <password>', 'New login password')
	.option('--api-password <password>', 'New API password')
	.option('--enable', 'Enable account')
	.option('--disable', 'Disable account')
	.option('--admin', 'Promote to admin')
	.option('--no-admin', 'Demote from admin')
	.action(async (username: string, opts) => {
		const user = await findUserByUsername(username);
		if (!user) {
			console.error(`User not found: ${username}`);
			process.exitCode = 1;
			return;
		}
		if (opts.password) {
			await updateUserPassword(user.id, opts.password);
		}
		if (opts.apiPassword) {
			await setUserApiPassword(user.id, user.username, opts.apiPassword);
		}
		const patch: { enabled?: boolean; isAdmin?: boolean } = {};
		if (opts.enable) patch.enabled = true;
		if (opts.disable) patch.enabled = false;
		if (opts.admin === true) patch.isAdmin = true;
		if (opts.admin === false) patch.isAdmin = false;
		if (Object.keys(patch).length > 0) {
			const res = await updateUserAdminState(user.id, patch);
			if (!res.ok) {
				console.error(`Failed: ${res.reason}`);
				process.exitCode = 1;
				return;
			}
		}
		console.log(`Updated user ${user.username}`);
	});

userCmd
	.command('delete <username>')
	.description('Delete a user and all their data')
	.action(async (username: string) => {
		const user = await findUserByUsername(username);
		if (!user) {
			console.error(`User not found: ${username}`);
			process.exitCode = 1;
			return;
		}
		const res = await deleteUser(user.id);
		if (!res.ok) {
			console.error(`Failed: ${res.reason}`);
			process.exitCode = 1;
			return;
		}
		console.log(`Deleted user ${user.username}`);
	});

program
	.command('refresh')
	.description('Refresh feeds (all due feeds, a specific user, or a single feed)')
	.option('-u, --user <username>', 'Refresh all feeds for a user')
	.option('-f, --feed <id>', 'Refresh a single feed by ID')
	.option('--due', 'Refresh only feeds currently due according to TTL', false)
	.action(async (opts) => {
		if (opts.feed) {
			const res = await refreshFeed(Number(opts.feed));
			console.log(JSON.stringify(res));
			return;
		}
		if (opts.user) {
			const user = await findUserByUsername(opts.user);
			if (!user) {
				console.error(`User not found: ${opts.user}`);
				process.exitCode = 1;
				return;
			}
			const results = await refreshUserFeeds(user.id);
			const totalNew = results.reduce((s, r) => s + r.newEntries, 0);
			const errors = results.filter((r) => r.status === 'error').length;
			console.log(`Refreshed ${results.length} feeds for ${user.username}: +${totalNew} entries, ${errors} errors`);
			return;
		}
		if (opts.due) {
			const count = await runScheduledFeedTick();
			console.log(`Processed ${count} due feeds`);
			return;
		}
		const allUsers = await listUsers();
		for (const u of allUsers) {
			if (!u.enabled) continue;
			const results = await refreshUserFeeds(u.id);
			const totalNew = results.reduce((s, r) => s + r.newEntries, 0);
			console.log(`${u.username}: ${results.length} feeds, +${totalNew} entries`);
		}
	});

program
	.command('purge')
	.description('Run archiving retention cleanup')
	.option('-u, --user <username>', 'Purge archive for a specific user')
	.action(async (opts) => {
		if (opts.user) {
			const user = await findUserByUsername(opts.user);
			if (!user) {
				console.error(`User not found: ${opts.user}`);
				process.exitCode = 1;
				return;
			}
			const deleted = await purgeUserArchive(user.id);
			console.log(`Purged ${deleted} archived entries for ${user.username}`);
			return;
		}
		const allUsers = await listUsers();
		let total = 0;
		for (const u of allUsers) {
			total += await purgeUserArchive(u.id);
		}
		console.log(`Purged ${total} archived entries across ${allUsers.length} users`);
	});

program
	.command('import <username> <file>')
	.description('Import OPML or JSON file for a user')
	.action(async (username: string, filePath: string) => {
		const user = await findUserByUsername(username);
		if (!user) {
			console.error(`User not found: ${username}`);
			process.exitCode = 1;
			return;
		}
		const content = await readFile(filePath, 'utf8');
		if (filePath.toLowerCase().endsWith('.json') || content.trimStart().startsWith('{')) {
			const res = await importUserJson(user.id, content);
			console.log(JSON.stringify({ format: 'json', ...res }));
		} else {
			const res = await importUserOpml(user.id, content);
			console.log(JSON.stringify({ format: 'opml', ...res }));
		}
	});

program
	.command('export <username>')
	.description('Export user data as OPML or JSON')
	.option('-f, --format <format>', 'opml or json', 'opml')
	.option('-o, --output <file>', 'Write to file instead of stdout')
	.option('--no-entries', 'Exclude entries when exporting JSON')
	.action(async (username: string, opts) => {
		const user = await findUserByUsername(username);
		if (!user) {
			console.error(`User not found: ${username}`);
			process.exitCode = 1;
			return;
		}
		const output =
			opts.format === 'json'
				? JSON.stringify(await exportUserJson(user.id, { includeEntries: opts.entries }), null, 2)
				: await exportUserOpml(user.id, { title: `krss (${user.username})` });

		if (opts.output) {
			await writeFile(opts.output, output, 'utf8');
			console.log(`Exported to ${opts.output}`);
		} else {
			process.stdout.write(output);
		}
	});

try {
	await program.parseAsync(process.argv);
} finally {
	await sqlClient.end({ timeout: 5 });
}
