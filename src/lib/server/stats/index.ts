import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db';

export interface UserStats {
	totals: {
		feeds: number;
		categories: number;
		entries: number;
		unreadEntries: number;
		readEntries: number;
		favoriteEntries: number;
		errorFeeds: number;
	};
	entriesPerDay: Array<{ day: string; count: number }>;
	entriesByHour: Array<{ hour: number; count: number }>;
	topFeeds: Array<{
		id: number;
		name: string;
		categoryName: string | null;
		totalEntries: number;
		unreadEntries: number;
		lastFetchedAt: string | null;
	}>;
	errorFeeds: Array<{
		id: number;
		name: string;
		url: string;
		lastError: string | null;
		errorSince: string | null;
	}>;
}

export async function getUserStats(userId: number, timezone = 'UTC'): Promise<UserStats> {
	const safeTz = /^[A-Za-z0-9_/+.-]+$/.test(timezone) ? timezone : 'UTC';

	const [totalsRows, perDayRows, byHourRows, topFeedsRows, errorFeedsRows] = await Promise.all([
		db.execute<{
			feeds: number;
			categories: number;
			entries: number;
			unread_entries: number;
			favorite_entries: number;
			error_feeds: number;
		}>(sql`
			SELECT
				(SELECT count(*)::int FROM feeds WHERE user_id = ${userId}) AS feeds,
				(SELECT count(*)::int FROM categories WHERE user_id = ${userId}) AS categories,
				(SELECT count(*)::int FROM entries WHERE user_id = ${userId}) AS entries,
				(SELECT count(*)::int FROM entries WHERE user_id = ${userId} AND NOT is_read) AS unread_entries,
				(SELECT count(*)::int FROM entries WHERE user_id = ${userId} AND is_favorite) AS favorite_entries,
				(SELECT count(*)::int FROM feeds WHERE user_id = ${userId} AND error_since IS NOT NULL AND NOT muted) AS error_feeds
		`),
		db.execute<{ day: string; count: number }>(sql`
			SELECT
				to_char(date_trunc('day', published_at AT TIME ZONE ${safeTz}), 'YYYY-MM-DD') AS day,
				count(*)::int AS count
			FROM entries
			WHERE user_id = ${userId}
			  AND published_at >= now() - interval '30 days'
			GROUP BY 1
			ORDER BY 1 ASC
		`),
		db.execute<{ hour: number; count: number }>(sql`
			SELECT
				extract(hour FROM published_at AT TIME ZONE ${safeTz})::int AS hour,
				count(*)::int AS count
			FROM entries
			WHERE user_id = ${userId}
			GROUP BY 1
			ORDER BY 1 ASC
		`),
		db.execute<{
			id: number;
			name: string;
			category_name: string | null;
			total_entries: number;
			unread_entries: number;
			last_fetched_at: Date | null;
		}>(sql`
			SELECT
				f.id,
				f.name,
				c.name AS category_name,
				count(e.id)::int AS total_entries,
				count(e.id) FILTER (WHERE NOT e.is_read)::int AS unread_entries,
				f.last_fetched_at
			FROM feeds f
			LEFT JOIN categories c ON c.id = f.category_id
			LEFT JOIN entries e ON e.feed_id = f.id
			WHERE f.user_id = ${userId}
			GROUP BY f.id, c.name
			ORDER BY total_entries DESC
			LIMIT 20
		`),
		db.execute<{
			id: number;
			name: string;
			url: string;
			last_error: string | null;
			error_since: Date | null;
		}>(sql`
			SELECT id, name, url, last_error, error_since
			FROM feeds
			WHERE user_id = ${userId} AND error_since IS NOT NULL AND NOT muted
			ORDER BY error_since ASC
		`)
	]);

	const t = [...totalsRows][0] ?? {
		feeds: 0,
		categories: 0,
		entries: 0,
		unread_entries: 0,
		favorite_entries: 0,
		error_feeds: 0
	};

	return {
		totals: {
			feeds: t.feeds,
			categories: t.categories,
			entries: t.entries,
			unreadEntries: t.unread_entries,
			readEntries: Math.max(0, t.entries - t.unread_entries),
			favoriteEntries: t.favorite_entries,
			errorFeeds: t.error_feeds
		},
		entriesPerDay: [...perDayRows],
		entriesByHour: [...byHourRows],
		topFeeds: [...topFeedsRows].map((r) => ({
			id: r.id,
			name: r.name,
			categoryName: r.category_name,
			totalEntries: r.total_entries,
			unreadEntries: r.unread_entries,
			lastFetchedAt: r.last_fetched_at ? new Date(r.last_fetched_at).toISOString() : null
		})),
		errorFeeds: [...errorFeedsRows].map((r) => ({
			id: r.id,
			name: r.name,
			url: r.url,
			lastError: r.last_error,
			errorSince: r.error_since ? new Date(r.error_since).toISOString() : null
		}))
	};
}
