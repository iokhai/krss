import { Cron } from 'croner';
import pLimit from 'p-limit';
import { cleanupExpiredPasskeyChallenges } from '#lib/server/auth/passkeys';
import { cleanupExpiredSessions } from '#lib/server/auth/session';
import { cleanupExpiredRateLimits } from '#lib/server/feeds/fetcher';
import { claimDueFeeds, refreshFeed } from '#lib/server/feeds/service';
import { publishUserEvent } from '#lib/server/events/bus';
import { logger } from '#lib/server/logger';
import { cleanupExpiredPluginKv } from '#lib/server/plugins/manager';
import { getSystemSettings } from '#lib/server/settings/system';

declare global {
	var __krssSchedulerStarted: boolean | undefined;
	var __krssFeedCron: Cron | undefined;
	var __krssMaintenanceCron: Cron | undefined;
	var __krssFeedTickFn: (() => Promise<number>) | undefined;
	var __krssMaintenanceFn: (() => Promise<void>) | undefined;
}

let runningTick = false;

export async function runScheduledFeedTick(): Promise<number> {
	if (runningTick) return 0;
	runningTick = true;

	try {
		const sys = await getSystemSettings();
		const parallel = Math.max(1, sys.limits.parallelRefresh);
		const dueIds = await claimDueFeeds(parallel * 2);
		if (dueIds.length === 0) return 0;

		const limit = pLimit(parallel);
		const results = await Promise.all(
			dueIds.map((id) => limit(() => refreshFeed(id, { emitEntriesChanged: false })))
		);

		const newEntriesByUser = new Map<number, number>();
		for (const res of results) {
			if (res.userId && res.newEntries > 0) {
				newEntriesByUser.set(res.userId, (newEntriesByUser.get(res.userId) ?? 0) + res.newEntries);
			}
		}
		for (const [userId, newEntries] of newEntriesByUser) {
			publishUserEvent(userId, { type: 'entries_changed', newEntries });
		}

		return dueIds.length;
	} catch (err) {
		logger.error({ err }, 'Scheduled feed refresh tick failed');
		return 0;
	} finally {
		runningTick = false;
	}
}

async function runMaintenance(): Promise<void> {
	await Promise.all([
		cleanupExpiredSessions(),
		cleanupExpiredPasskeyChallenges(),
		cleanupExpiredRateLimits(),
		cleanupExpiredPluginKv()
	]);
}

export function startInProcessScheduler(): void {
	if (process.env.KRSS_DISABLE_SCHEDULER === 'true') {
		return;
	}

	// Always point cron callbacks at the latest module version (HMR-safe in dev)
	globalThis.__krssFeedTickFn = runScheduledFeedTick;
	globalThis.__krssMaintenanceFn = runMaintenance;

	if (globalThis.__krssSchedulerStarted) {
		return;
	}
	globalThis.__krssSchedulerStarted = true;

	// Poll for due feeds every minute
	globalThis.__krssFeedCron = new Cron('* * * * *', () => {
		void globalThis.__krssFeedTickFn?.();
	});

	// Cleanup expired sessions, challenges, host rate limits, and plugin KV entries every hour
	globalThis.__krssMaintenanceCron = new Cron('15 * * * *', () => {
		void globalThis.__krssMaintenanceFn?.().catch((err) => {
			logger.error({ err }, 'Scheduled maintenance failed');
		});
	});

	process.once('sveltekit:shutdown', () => {
		globalThis.__krssFeedCron?.stop();
		globalThis.__krssMaintenanceCron?.stop();
		globalThis.__krssSchedulerStarted = false;
	});

	logger.info('In-process feed scheduler started');
}
